import "server-only";
import {
  MediaKind,
  MediaStatus,
  ProjectStatus,
  SourceType,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  CloudflareStreamApiError,
  CloudflareStreamConfigError,
  getCloudflareStream,
  type CloudflareStream,
} from "@/lib/providers/cloudflare-stream";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
import { sanitizeFileName } from "@/lib/storage/upload-policy";
import {
  parseMediaLink,
  validateLinkHostResolution,
  type HostAddressResolver,
  type LinkMediaType,
} from "@/lib/uploads/media-link";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import type {
  UploadSessionAssetDto,
  UploadSessionProjectDto,
} from "./upload-session-service";

const CLOUDFLARE_STREAM_PROVIDER = "cloudflare-stream";
const RAW_MEDIA_PURGE_HOURS = 24;
const MAX_TITLE_LENGTH = 200;

export type LinkUploadErrorCode =
  | "INVALID_LINK_URL"
  | "UNSAFE_LINK_URL"
  | "LINK_HOST_UNRESOLVED"
  | "UNSUPPORTED_LINK_PAGE"
  | "UNSUPPORTED_LINK_TYPE"
  | "PROJECT_LIMIT_REACHED"
  | "STORAGE_NOT_CONFIGURED"
  | "LINK_UPLOAD_REJECTED"
  | "LINK_UPLOAD_UNAVAILABLE"
  | "LINK_UPLOAD_FAILED";

export type LinkUploadResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: LinkUploadErrorCode;
      correlationId: string;
      platform?: string;
    };

export interface CreateLinkUploadInput {
  workspaceId: string;
  userId: string;
  url: string;
  title?: string;
  mediaType?: LinkMediaType;
}

export interface CreatedLinkUpload {
  asset: UploadSessionAssetDto;
  project: UploadSessionProjectDto;
  sourceUrl: string;
}

interface LinkUploadDeps {
  stream: CloudflareStream;
  resolveHost?: HostAddressResolver;
}

interface AssetRow {
  id: string;
  workspaceId: string;
  projectId: string | null;
  kind: string;
  status: string;
  storageProvider: string;
  mimeType: string;
  sizeBytes: bigint | null;
  durationMs: number | null;
  createdAt: Date;
}

interface ProjectRow {
  id: string;
  title: string;
  sourceType: string;
  status: string;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  durationMs: number | null;
  createdAt: Date;
}

async function resolveStream(
  deps?: Partial<LinkUploadDeps>
): Promise<CloudflareStream | null> {
  if (deps?.stream) {
    return deps.stream;
  }

  try {
    return getCloudflareStream();
  } catch (error) {
    if (error instanceof CloudflareStreamConfigError) {
      return null;
    }
    throw error;
  }
}

function mapAssetDto(row: AssetRow): UploadSessionAssetDto {
  return {
    ...row,
    sizeBytes: row.sizeBytes ? row.sizeBytes.toString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function mapProjectDto(row: ProjectRow): UploadSessionProjectDto {
  return {
    ...row,
    createdAt: row.createdAt.toISOString(),
  };
}

function providerFailureCode(
  error: CloudflareStreamApiError
): LinkUploadErrorCode {
  if (error.status === 401 || error.status === 403) {
    return "STORAGE_NOT_CONFIGURED";
  }
  if (
    error.status === 0 ||
    error.status === 408 ||
    error.status === 429 ||
    error.status >= 500
  ) {
    return "LINK_UPLOAD_UNAVAILABLE";
  }
  if (error.status >= 400 && error.status < 500) {
    return "LINK_UPLOAD_REJECTED";
  }
  return "LINK_UPLOAD_FAILED";
}

/**
 * Ask Cloudflare Stream to fetch a media URL and persist only the lightweight
 * project/asset metadata (provider uid, source URL, title, owner, status).
 * The media bytes are never fetched by Next.js or written to PostgreSQL.
 */
export async function createLinkUpload(
  input: CreateLinkUploadInput,
  deps?: Partial<LinkUploadDeps>
): Promise<LinkUploadResult<CreatedLinkUpload>> {
  const correlationId = createCorrelationId();

  const parsedLink = parseMediaLink(input.url, input.mediaType);
  if (!parsedLink.ok) {
    logEvent("warn", "Link upload validation rejected", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.link",
      errorCode: parsedLink.code,
      platform: parsedLink.platform ?? null,
    });
    return {
      ok: false,
      code: parsedLink.code,
      correlationId,
      ...(parsedLink.platform ? { platform: parsedLink.platform } : {}),
    };
  }

  const link = parsedLink.link;

  const resolution = await validateLinkHostResolution(
    link.hostname,
    deps?.resolveHost
  );
  if (!resolution.ok) {
    const code: LinkUploadErrorCode =
      resolution.reason === "blocked"
        ? "UNSAFE_LINK_URL"
        : "LINK_HOST_UNRESOLVED";
    logEvent("warn", "Link upload host validation rejected", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.link",
      errorCode: code,
      sourceHost: link.hostname,
      reason: resolution.reason,
    });
    return { ok: false, code, correlationId };
  }

  const stream = await resolveStream(deps);
  if (!stream) {
    logEvent("error", "Cloudflare Stream is not configured", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.link",
      errorCode: "STORAGE_NOT_CONFIGURED",
    });
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  if (plan.maxActiveProjects !== null) {
    const activeProjects = await prisma.project.count({
      where: {
        workspaceId: input.workspaceId,
        deletedAt: null,
        status: { not: ProjectStatus.ARCHIVED },
      },
    });
    if (activeProjects >= plan.maxActiveProjects) {
      logEvent("warn", "Link upload blocked by active project limit", {
        correlationId,
        workspaceId: input.workspaceId,
        action: "uploads.link",
        errorCode: "PROJECT_LIMIT_REACHED",
        activeProjects,
        maxActiveProjects: plan.maxActiveProjects,
      });
      return { ok: false, code: "PROJECT_LIMIT_REACHED", correlationId };
    }
  }

  const title = (
    input.title?.trim() ||
    link.suggestedTitle ||
    "Linked media"
  ).slice(0, MAX_TITLE_LENGTH);
  const fileName = sanitizeFileName(link.fileName || title);

  let copied;
  try {
    copied = await stream.copyVideoFromUrl({
      url: link.url,
      meta: {
        name: fileName,
        title,
        mimeType: link.mimeType,
        workspaceId: input.workspaceId,
        uploadedById: input.userId,
      },
      creator: input.userId,
      requireSignedURLs: true,
    });
  } catch (error) {
    if (error instanceof CloudflareStreamConfigError) {
      return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
    }
    if (error instanceof CloudflareStreamApiError) {
      const code = providerFailureCode(error);
      logEvent(
        code === "LINK_UPLOAD_UNAVAILABLE" ? "warn" : "error",
        "Cloudflare Stream link copy failed",
        {
          correlationId,
          workspaceId: input.workspaceId,
          userId: input.userId,
          action: "uploads.link",
          errorCode: code,
          providerStatus: error.status,
          providerErrorCode: error.errorCode,
          sourceHost: link.hostname,
        }
      );
      return { ok: false, code, correlationId };
    }

    logEvent("error", "Link upload failed before Cloudflare Stream copy", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.link",
      errorCode: "LINK_UPLOAD_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
      sourceHost: link.hostname,
    });
    return { ok: false, code: "LINK_UPLOAD_FAILED", correlationId };
  }

  if (copied.statusState === "error") {
    await stream.deleteVideo(copied.uid).catch((deleteError: unknown) => {
      logEvent("error", "Could not clean up rejected Cloudflare Stream video", {
        correlationId,
        workspaceId: input.workspaceId,
        userId: input.userId,
        action: "uploads.link",
        uid: copied.uid,
        errorName:
          deleteError instanceof Error ? deleteError.name : "UnknownError",
      });
    });
    logEvent("warn", "Cloudflare Stream rejected the linked media", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.link",
      uid: copied.uid,
      errorCode: copied.errorReasonCode ?? "STREAM_PROCESSING_ERROR",
      sourceHost: link.hostname,
    });
    return { ok: false, code: "LINK_UPLOAD_REJECTED", correlationId };
  }

  const sourceType =
    link.kind === "audio" ? SourceType.AUDIO : SourceType.VIDEO;
  const mediaKind =
    link.kind === "audio" ? MediaKind.SOURCE_AUDIO : MediaKind.SOURCE_VIDEO;
  const initialDurationMs =
    copied.durationSeconds !== null
      ? Math.round(copied.durationSeconds * 1000)
      : null;
  const now = new Date();
  const purgeAfter = new Date(
    now.getTime() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
  );

  try {
    const created = await prisma.$transaction(async (tx) => {
      const project = await tx.project.create({
        data: {
          workspaceId: input.workspaceId,
          createdById: input.userId,
          title,
          sourceType,
          status: ProjectStatus.INGESTING,
          sourceUrl: link.url,
          sourcePlatform: CLOUDFLARE_STREAM_PROVIDER,
          durationMs: initialDurationMs,
          processingStartedAt: now,
        },
        select: {
          id: true,
          title: true,
          sourceType: true,
          status: true,
          sourceUrl: true,
          sourcePlatform: true,
          durationMs: true,
          createdAt: true,
        },
      });

      const asset = await tx.mediaAsset.create({
        data: {
          workspaceId: input.workspaceId,
          projectId: project.id,
          kind: mediaKind,
          status: MediaStatus.PENDING,
          storageProvider: CLOUDFLARE_STREAM_PROVIDER,
          storageKey: copied.uid,
          mimeType: link.mimeType,
          sizeBytes:
            copied.sizeBytes !== null ? BigInt(copied.sizeBytes) : null,
          durationMs: initialDurationMs,
          purgeAfter,
        },
        select: {
          id: true,
          workspaceId: true,
          projectId: true,
          kind: true,
          status: true,
          storageProvider: true,
          mimeType: true,
          sizeBytes: true,
          durationMs: true,
          createdAt: true,
        },
      });

      return {
        asset: mapAssetDto(asset),
        project: mapProjectDto(project),
      };
    });

    logEvent("info", "Cloudflare Stream link upload created", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.link",
      assetId: created.asset.id,
      projectId: created.project.id,
      uid: copied.uid,
      kind: link.kind,
      mimeType: link.mimeType,
      sourceHost: link.hostname,
      cloudflareStatus: copied.statusState,
    });

    return {
      ok: true,
      data: {
        asset: created.asset,
        project: created.project,
        sourceUrl: link.url,
      },
    };
  } catch (error) {
    logEvent("error", "Cloudflare Stream link metadata save failed", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.link",
      errorCode: "LINK_UPLOAD_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
      uid: copied.uid,
      sourceHost: link.hostname,
    });

    await stream.deleteVideo(copied.uid).catch((deleteError: unknown) => {
      logEvent("error", "Could not clean up linked Cloudflare Stream video", {
        correlationId,
        workspaceId: input.workspaceId,
        action: "uploads.link",
        assetId: "unpersisted",
        uid: copied.uid,
        errorName:
          deleteError instanceof Error ? deleteError.name : "UnknownError",
      });
    });

    return { ok: false, code: "LINK_UPLOAD_FAILED", correlationId };
  }
}
