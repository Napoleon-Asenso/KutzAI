import "server-only";
import {
  MediaStatus,
  ProjectStatus,
  SourceType,
  type MediaKind,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
import { getR2Storage } from "@/lib/storage/r2-storage";
import {
  isSupportedUploadMimeType,
  mediaKindForUploadMimeType,
  sanitizeFileName,
} from "@/lib/storage/upload-policy";

/** Upload URLs are short-lived; a stalled browser must request a new one. */
export const PRESIGN_EXPIRY_SECONDS = 15 * 60;

/**
 * Signed downloads default to 15 minutes per PRD 7.6.
 */
export const DOWNLOAD_EXPIRY_SECONDS = 15 * 60;

/** Raw source media must be gone within 24 hours even if no job runs. */
export const RAW_MEDIA_PURGE_HOURS = 24;

const R2_STORAGE_PROVIDER = "r2";

export interface UploadSessionAssetDto {
  id: string;
  workspaceId: string;
  projectId: string | null;
  kind: string;
  status: string;
  storageProvider: string;
  mimeType: string;
  sizeBytes: string | null;
  durationMs: number | null;
  createdAt: string;
}

export interface UploadSessionProjectDto {
  id: string;
  title: string;
  sourceType: string;
  status: string;
  sourceUrl: string | null;
  sourcePlatform: string | null;
  durationMs: number | null;
  createdAt: string;
}

export type UploadSessionErrorCode =
  | "UNSUPPORTED_FILE_TYPE"
  | "FILE_TOO_LARGE"
  | "PROJECT_NOT_FOUND"
  | "STORAGE_NOT_CONFIGURED"
  | "R2_STORAGE_ERROR"
  | "UPLOAD_SESSION_FAILED"
  | "UPLOAD_NOT_FOUND"
  | "UPLOAD_NOT_READY"
  | "UPLOAD_ALREADY_COMPLETED"
  | "UPLOAD_VERIFICATION_FAILED"
  | "FILE_TOO_LARGE"
  | "SOURCE_TOO_LONG"
  | "UPLOAD_COMPLETE_FAILED";

export type UploadSessionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: UploadSessionErrorCode; correlationId: string };

export interface CreatedUploadSession {
  assetId: string;
  uid: string;
  uploadURL: string;
  expiresAt: string;
}

export interface CompleteUploadResult {
  asset: UploadSessionAssetDto;
  project: UploadSessionProjectDto | null;
  sourceUrl: string | null;
  uid: string;
}

interface CreateUploadSessionInput {
  workspaceId: string;
  userId: string;
  projectId?: string;
  fileName: string;
  title?: string;
  mimeType: string;
  sizeBytes: number;
}

interface RetryUploadSessionInput {
  workspaceId: string;
  userId: string;
  assetId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

interface CompleteUploadInput {
  workspaceId: string;
  userId: string;
  assetId?: string;
  uid?: string;
}

interface UploadSessionDeps {
  r2: ReturnType<typeof getR2Storage>;
}

async function resolveR2(
  deps?: Partial<UploadSessionDeps>
) {
  if (deps?.r2) {
    return deps.r2;
  }

  try {
    return getR2Storage();
  } catch (error) {
    if (error instanceof Error && error.message.includes("not configured")) {
      return null;
    }
    throw error;
  }
}

function buildR2Key(
  workspaceId: string,
  fileName: string
): string {
  const extension = fileName.includes(".")
    ? `.${fileName.split(".").pop()?.toLowerCase() ?? "mp4"}`
    : ".mp4";
  const safeName = sanitizeFileName(fileName).replace(/\.[^.]+$/, "");
  const cuid = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `media/${workspaceId}/${safeName}-${cuid}${extension}`;
}

async function markUploadFailed(
  asset: { id: string; workspaceId: string; projectId: string | null },
  errorCode: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.mediaAsset.updateMany({
      where: {
        id: asset.id,
        workspaceId: asset.workspaceId,
        status: MediaStatus.PENDING,
      },
      data: { status: MediaStatus.FAILED },
    });
    if (asset.projectId) {
      await tx.project.updateMany({
        where: { id: asset.projectId, workspaceId: asset.workspaceId },
        data: { status: ProjectStatus.FAILED, errorCode },
      });
    }
  });
}

/**
 * Create an R2 presigned PUT URL and a pending asset row.
 * The browser uploads the file straight to R2, so no audio/video bytes
 * pass through the Next.js server or the database.
 */
export async function createUploadSession(
  input: CreateUploadSessionInput,
  deps?: Partial<UploadSessionDeps>
): Promise<UploadSessionResult<CreatedUploadSession>> {
  const correlationId = createCorrelationId();

  if (!isSupportedUploadMimeType(input.mimeType)) {
    return { ok: false, code: "UNSUPPORTED_FILE_TYPE", correlationId };
  }

  const r2 = await resolveR2(deps);
  if (!r2) {
    logEvent("error", "Cloudflare R2 is not configured", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.presign",
      errorCode: "STORAGE_NOT_CONFIGURED",
    });
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  const planUploadLimit = BigInt(plan.maxUploadBytes);
  if (BigInt(input.sizeBytes) > planUploadLimit) {
    return { ok: false, code: "FILE_TOO_LARGE", correlationId };
  }

  // Resolve the project inside the caller's workspace before writing anything
  // so a bad project id cannot leave an orphaned asset behind.
  if (input.projectId) {
    const project = await prisma.project.findFirst({
      where: { id: input.projectId, workspaceId: input.workspaceId },
      select: { id: true },
    });

    if (!project) {
      return { ok: false, code: "PROJECT_NOT_FOUND", correlationId };
    }
  }

  const kind: MediaKind = mediaKindForUploadMimeType(input.mimeType);
  const purgeAfter = new Date(
    Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
  );
  const r2Key = buildR2Key(input.workspaceId, input.fileName);

  let presigned;
  try {
    presigned = await r2.getPresignedPutUrl(
      r2Key,
      input.mimeType,
      PRESIGN_EXPIRY_SECONDS
    );
  } catch (error) {
    logEvent("error", "R2 presigned PUT URL generation failed", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.presign",
      errorCode: "R2_STORAGE_ERROR",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "R2_STORAGE_ERROR", correlationId };
  }

  const asset = await prisma.mediaAsset.create({
    data: {
      workspaceId: input.workspaceId,
      projectId: input.projectId ?? null,
      kind,
      status: MediaStatus.PENDING,
      storageProvider: R2_STORAGE_PROVIDER,
      storageKey: r2Key,
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.sizeBytes),
      purgeAfter,
    },
    select: { id: true },
  });

  logEvent("info", "R2 presigned upload created", {
    correlationId,
    workspaceId: input.workspaceId,
    userId: input.userId,
    action: "uploads.presign",
    assetId: asset.id,
    r2Key,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
  });

  return {
    ok: true,
    data: {
      assetId: asset.id,
      uid: r2Key,
      uploadURL: presigned.uploadUrl,
      expiresAt: presigned.expiresAt,
    },
  };
}

/**
 * Retry a pending or failed upload by issuing a fresh presigned PUT URL for
 * the asset's existing storage key and resetting the asset to PENDING.
 */
export async function createRetryUploadSession(
  input: RetryUploadSessionInput,
  deps?: Partial<UploadSessionDeps>
): Promise<UploadSessionResult<CreatedUploadSession>> {
  const correlationId = createCorrelationId();

  if (!isSupportedUploadMimeType(input.mimeType)) {
    return { ok: false, code: "UNSUPPORTED_FILE_TYPE", correlationId };
  }

  const r2 = await resolveR2(deps);
  if (!r2) {
    logEvent("error", "Cloudflare R2 is not configured", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.retry",
      errorCode: "STORAGE_NOT_CONFIGURED",
    });
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  if (BigInt(input.sizeBytes) > BigInt(plan.maxUploadBytes)) {
    return { ok: false, code: "FILE_TOO_LARGE", correlationId };
  }

  const asset = await prisma.mediaAsset.findFirst({
    where: {
      id: input.assetId,
      workspaceId: input.workspaceId,
      storageProvider: R2_STORAGE_PROVIDER,
    },
    select: {
      id: true,
      status: true,
      kind: true,
      storageKey: true,
    },
  });

  if (!asset) {
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  if (asset.status !== MediaStatus.PENDING && asset.status !== MediaStatus.FAILED) {
    return { ok: false, code: "UPLOAD_ALREADY_COMPLETED", correlationId };
  }

  const kind = mediaKindForUploadMimeType(input.mimeType);
  if (kind !== asset.kind) {
    return { ok: false, code: "UNSUPPORTED_FILE_TYPE", correlationId };
  }

  let presigned;
  try {
    presigned = await r2.getPresignedPutUrl(
      asset.storageKey,
      input.mimeType,
      PRESIGN_EXPIRY_SECONDS
    );
  } catch (error) {
    logEvent("error", "R2 retry presigned PUT URL generation failed", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.retry",
      errorCode: "R2_STORAGE_ERROR",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "R2_STORAGE_ERROR", correlationId };
  }

  const purgeAfter = new Date(
    Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
  );

  const updated = await prisma.mediaAsset.updateMany({
    where: {
      id: asset.id,
      workspaceId: input.workspaceId,
      status: { in: [MediaStatus.PENDING, MediaStatus.FAILED] },
    },
    data: {
      status: MediaStatus.PENDING,
      mimeType: input.mimeType,
      sizeBytes: BigInt(input.sizeBytes),
      purgeAfter,
    },
  });

  if (updated.count === 0) {
    return { ok: false, code: "UPLOAD_ALREADY_COMPLETED", correlationId };
  }

  logEvent("info", "R2 retry presigned upload created", {
    correlationId,
    workspaceId: input.workspaceId,
    userId: input.userId,
    action: "uploads.retry",
    assetId: asset.id,
    r2Key: asset.storageKey,
    mimeType: input.mimeType,
    sizeBytes: input.sizeBytes,
  });

  return {
    ok: true,
    data: {
      assetId: asset.id,
      uid: asset.storageKey,
      uploadURL: presigned.uploadUrl,
      expiresAt: presigned.expiresAt,
    },
  };
}

/**
 * Verify the R2 object exists via HeadObject and persist the lightweight
 * asset/project rows. No binary media is ever written to PostgreSQL.
 */
export async function completeUpload(
  input: CompleteUploadInput,
  deps?: Partial<UploadSessionDeps>
): Promise<UploadSessionResult<CompleteUploadResult>> {
  const correlationId = createCorrelationId();

  if (!input.assetId && !input.uid) {
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  const r2 = await resolveR2(deps);
  if (!r2) {
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  // workspaceId in the filter makes cross-workspace ids fail closed.
  const asset = await prisma.mediaAsset.findFirst({
    where: {
      workspaceId: input.workspaceId,
      storageProvider: R2_STORAGE_PROVIDER,
      ...(input.assetId ? { id: input.assetId } : {}),
      ...(input.uid ? { storageKey: input.uid } : {}),
    },
    select: {
      id: true,
      workspaceId: true,
      projectId: true,
      kind: true,
      status: true,
      storageKey: true,
      mimeType: true,
      sizeBytes: true,
      durationMs: true,
    },
  });

  if (!asset) {
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  if (asset.status === MediaStatus.READY) {
    const [assetDto, projectDto] = await Promise.all([
      toAssetDto(asset.id, input.workspaceId),
      asset.projectId
        ? toProjectDto(asset.projectId, input.workspaceId)
        : Promise.resolve(null),
    ]);
    return {
      ok: true,
      data: {
        asset: assetDto,
        project: projectDto,
        sourceUrl: projectDto?.sourceUrl ?? null,
        uid: asset.storageKey,
      },
    };
  }

  if (asset.status !== MediaStatus.PENDING) {
    return { ok: false, code: "UPLOAD_ALREADY_COMPLETED", correlationId };
  }

  // Link uploads create an asset with r2Key "pending:<projectId>" and the
  // background worker replaces it with the real R2 key once the media has
  // been downloaded and uploaded. If the key still starts with "pending:",
  // the worker hasn't finished yet — return NOT_READY so the client keeps
  // polling instead of failing on a nonexistent object.
  if (asset.storageKey.startsWith("pending:")) {
    logEvent("info", "Link upload ingest still in progress, worker has not uploaded the object yet", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      r2Key: asset.storageKey,
    });
    return { ok: false, code: "UPLOAD_NOT_READY", correlationId };
  }

  // Verify the object exists in R2 via HeadObject.
  let head;
  try {
    head = await r2.headObject(asset.storageKey);
  } catch (error) {
    logEvent("warn", "R2 object not found during upload completion", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      r2Key: asset.storageKey,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  const planUploadLimit = BigInt(plan.maxUploadBytes);
  const actualSize = BigInt(head.contentLength);

  if (actualSize > planUploadLimit) {
    await markUploadFailed(asset, "FILE_TOO_LARGE");

    logEvent("warn", "Upload rejected after R2 size verification", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      r2Key: asset.storageKey,
      declaredSize: asset.sizeBytes?.toString() ?? null,
      actualSize: actualSize.toString(),
      maxUploadBytes: plan.maxUploadBytes,
    });

    return { ok: false, code: "FILE_TOO_LARGE", correlationId };
  }

  const title = (asset.mimeType.startsWith("audio/") ? "Untitled audio" : "Untitled video").slice(0, 200);
  const sourceType =
    asset.kind === "SOURCE_AUDIO" ? SourceType.AUDIO : SourceType.VIDEO;

  try {
    const completed = await prisma.$transaction(async (tx) => {
      const claimed = await tx.mediaAsset.updateMany({
        where: {
          id: asset.id,
          workspaceId: input.workspaceId,
          status: MediaStatus.PENDING,
        },
        data: {
          status: MediaStatus.READY,
          sizeBytes: actualSize,
          durationMs: null,
          checksum: null,
        },
      });

      if (claimed.count === 0) {
        const existing = await tx.mediaAsset.findFirstOrThrow({
          where: { id: asset.id, workspaceId: input.workspaceId },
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
        const existingProject = existing.projectId
          ? await tx.project.findFirst({
              where: { id: existing.projectId, workspaceId: input.workspaceId },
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
            })
          : null;
        return {
          asset: mapAssetDto(existing),
          project: existingProject
            ? mapProjectDto(existingProject)
            : null,
        };
      }

      let projectRow = null;
      if (asset.projectId) {
        const currentProject = await tx.project.findFirst({
          where: { id: asset.projectId, workspaceId: input.workspaceId },
          select: { sourceUrl: true },
        });
        await tx.project.updateMany({
          where: { id: asset.projectId, workspaceId: input.workspaceId },
          data: {
            status: ProjectStatus.READY,
            sourceUrl: currentProject?.sourceUrl ?? null,
            sourcePlatform: R2_STORAGE_PROVIDER,
            durationMs: null,
            processingCompletedAt: new Date(),
            errorCode: null,
            errorMessage: null,
          },
        });
        projectRow = await tx.project.findFirst({
          where: { id: asset.projectId, workspaceId: input.workspaceId },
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
      } else {
        projectRow = await tx.project.create({
          data: {
            workspaceId: input.workspaceId,
            createdById: input.userId,
            title,
            sourceType,
            status: ProjectStatus.READY,
            sourceUrl: null,
            sourcePlatform: R2_STORAGE_PROVIDER,
            durationMs: null,
            processingCompletedAt: new Date(),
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
        await tx.mediaAsset.update({
          where: { id: asset.id },
          data: { projectId: projectRow.id },
        });
      }

      const assetRow = await tx.mediaAsset.findFirstOrThrow({
        where: { id: asset.id, workspaceId: input.workspaceId },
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
        asset: mapAssetDto(assetRow),
        project: projectRow ? mapProjectDto(projectRow) : null,
      };
    });

    logEvent("info", "R2 upload completed", {
      correlationId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      action: "uploads.complete",
      assetId: completed.asset.id,
      r2Key: asset.storageKey,
      sizeBytes: actualSize.toString(),
    });

    return {
      ok: true,
      data: {
        asset: completed.asset,
        project: completed.project,
        sourceUrl: completed.project?.sourceUrl ?? null,
        uid: asset.storageKey,
      },
    };
  } catch (error) {
    logEvent("error", "R2 metadata save failed", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      r2Key: asset.storageKey,
      errorCode: "UPLOAD_COMPLETE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "UPLOAD_COMPLETE_FAILED", correlationId };
  }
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

async function toAssetDto(
  assetId: string,
  workspaceId: string
): Promise<UploadSessionAssetDto> {
  const row = await prisma.mediaAsset.findFirstOrThrow({
    where: { id: assetId, workspaceId },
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
  return mapAssetDto(row);
}

async function toProjectDto(
  projectId: string,
  workspaceId: string
): Promise<UploadSessionProjectDto | null> {
  const row = await prisma.project.findFirst({
    where: { id: projectId, workspaceId },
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
  return row ? mapProjectDto(row) : null;
}
