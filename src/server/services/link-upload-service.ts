import "server-only";
import {
  JobStatus,
  JobType,
  MediaKind,
  MediaStatus,
  ProjectStatus,
  SourceType,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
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

const R2_STORAGE_PROVIDER = "r2";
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

/**
 * Create a link upload by validating the URL, creating a project + asset row,
 * and enqueuing an INGEST_URL job for the background worker to fetch the media
 * into Cloudflare R2. Media bytes never pass through Next.js or PostgreSQL.
 */
export async function createLinkUpload(
  input: CreateLinkUploadInput,
  deps?: { resolveHost?: HostAddressResolver }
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
  const sourceType =
    link.kind === "audio" ? SourceType.AUDIO : SourceType.VIDEO;
  const mediaKind =
    link.kind === "audio" ? MediaKind.SOURCE_AUDIO : MediaKind.SOURCE_VIDEO;
  const now = new Date();
  const purgeAfter = new Date(
    now.getTime() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
  );

  const idempotencyKey = `ingest-url:${input.workspaceId}:${Buffer.from(link.url).toString("base64")}`;

  try {
    const created = await prisma.$transaction(async (tx) => {
      // Check for an existing idempotent job for this URL + workspace.
      const existingJob = await tx.job.findFirst({
        where: { idempotencyKey },
        select: { id: true, status: true, projectId: true },
      });

      if (existingJob) {
        const existingAsset = await tx.mediaAsset.findFirst({
          where: { projectId: existingJob.projectId!, workspaceId: input.workspaceId },
          select: {
            id: true, workspaceId: true, projectId: true, kind: true,
            status: true, storageProvider: true, mimeType: true,
            sizeBytes: true, durationMs: true, createdAt: true,
          },
        });
        const existingProject = await tx.project.findFirst({
          where: { id: existingJob.projectId!, workspaceId: input.workspaceId },
          select: {
            id: true, title: true, sourceType: true, status: true,
            sourceUrl: true, sourcePlatform: true, durationMs: true,
            createdAt: true,
          },
        });
        if (existingAsset && existingProject) {
          return {
            asset: mapAssetDto(existingAsset),
            project: mapProjectDto(existingProject),
            jobId: existingJob.id,
          };
        }
      }

      const project = await tx.project.create({
        data: {
          workspaceId: input.workspaceId,
          createdById: input.userId,
          title,
          sourceType,
          status: ProjectStatus.INGESTING,
          sourceUrl: link.url,
          sourcePlatform: R2_STORAGE_PROVIDER,
          durationMs: null,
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
          storageProvider: R2_STORAGE_PROVIDER,
          storageKey: `pending:${project.id}`,
          mimeType: link.mimeType,
          sizeBytes: null,
          durationMs: null,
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

      const job = await tx.job.create({
        data: {
          workspaceId: input.workspaceId,
          projectId: project.id,
          type: JobType.INGEST_URL,
          status: JobStatus.QUEUED,
          idempotencyKey,
          input: {
            url: link.url,
            assetId: asset.id,
            projectId: project.id,
            mimeType: link.mimeType,
            kind: link.kind,
          },
        },
        select: { id: true },
      });

      return {
        asset: mapAssetDto(asset),
        project: mapProjectDto(project),
        jobId: job.id,
      };
    });

    logEvent("info", "Link upload ingest job created", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.link",
      assetId: created.asset.id,
      projectId: created.project.id,
      jobId: created.jobId,
      kind: link.kind,
      mimeType: link.mimeType,
      sourceHost: link.hostname,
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
    logEvent("error", "Link upload ingest job creation failed", {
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
}
