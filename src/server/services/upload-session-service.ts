import "server-only";
import { randomUUID } from "node:crypto";
import { MediaStatus, type MediaKind } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
import {
  getObjectStorage,
  ObjectStorageConfigError,
  type ObjectStorage,
} from "@/lib/providers/object-storage";
import {
  buildStorageKey,
  isAudioMimeType,
  mediaKindForMimeType,
} from "@/lib/storage/upload-policy";

/** Upload URLs are short-lived; a stalled browser must request a new one. */
export const PRESIGN_EXPIRY_SECONDS = 15 * 60;

/**
 * Signed downloads default to 15 minutes per PRD 7.6.
 */
export const DOWNLOAD_EXPIRY_SECONDS = 15 * 60;

/** Raw source media must be gone within 24 hours even if no job runs. */
export const RAW_MEDIA_PURGE_HOURS = 24;

export interface UploadSessionAssetDto {
  id: string;
  workspaceId: string;
  projectId: string | null;
  kind: string;
  status: string;
  storageProvider: string;
  mimeType: string;
  sizeBytes: string | null;
  createdAt: string;
}

export type UploadSessionErrorCode =
  | "UNSUPPORTED_FILE_TYPE"
  | "FILE_TOO_LARGE"
  | "PROJECT_NOT_FOUND"
  | "STORAGE_NOT_CONFIGURED"
  | "UPLOAD_SESSION_FAILED"
  | "UPLOAD_NOT_FOUND"
  | "UPLOAD_ALREADY_COMPLETED"
  | "UPLOAD_VERIFICATION_FAILED";

export type UploadSessionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: UploadSessionErrorCode; correlationId: string };

export interface CreatedUploadSession {
  assetId: string;
  uploadUrl: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresAt: string;
}

export interface CompleteUploadResult {
  asset: UploadSessionAssetDto;
  sourceUrl: string | null;
}

interface CreateUploadSessionInput {
  workspaceId: string;
  projectId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

interface UploadSessionDeps {
  storage: ObjectStorage;
}

async function resolveStorage(
  deps?: Partial<UploadSessionDeps>
): Promise<ObjectStorage | null> {
  if (deps?.storage) {
    return deps.storage;
  }

  try {
    return getObjectStorage();
  } catch (error) {
    if (error instanceof ObjectStorageConfigError) {
      return null;
    }
    throw error;
  }
}

/**
 * Create a pending asset row and a presigned PUT so the browser uploads
 * straight to object storage. The file never passes through the Next.js
 * server, which is the FR-023 requirement.
 */
export async function createUploadSession(
  input: CreateUploadSessionInput,
  deps?: Partial<UploadSessionDeps>
): Promise<UploadSessionResult<CreatedUploadSession>> {
  const correlationId = createCorrelationId();

  if (!isAudioMimeType(input.mimeType)) {
    return { ok: false, code: "UNSUPPORTED_FILE_TYPE", correlationId };
  }

  const storage = await resolveStorage(deps);
  if (!storage) {
    logEvent("error", "Object storage is not configured", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.presign",
      errorCode: "STORAGE_NOT_CONFIGURED",
    });
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  if (BigInt(input.sizeBytes) > BigInt(plan.maxUploadBytes)) {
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

  const uploadId = randomUUID();
  const storageKey = buildStorageKey({
    workspaceId: input.workspaceId,
    assetId: uploadId,
    fileName: input.fileName,
  });

  try {
    const presigned = await storage.createPresignedUpload({
      key: storageKey,
      contentType: input.mimeType,
      contentLength: input.sizeBytes,
      expiresInSeconds: PRESIGN_EXPIRY_SECONDS,
    });

    const kind: MediaKind = mediaKindForMimeType(input.mimeType);
    const purgeAfter = new Date(
      Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
    );

    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId ?? null,
        kind,
        status: MediaStatus.PENDING,
        storageProvider: "s3",
        storageKey,
        mimeType: input.mimeType,
        sizeBytes: BigInt(input.sizeBytes),
        purgeAfter,
      },
      select: { id: true },
    });

    logEvent("info", "Upload session created", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.presign",
      assetId: asset.id,
      storageKey,
      mimeType: input.mimeType,
      sizeBytes: input.sizeBytes,
    });

    return {
      ok: true,
      data: {
        assetId: asset.id,
        uploadUrl: presigned.url,
        method: presigned.method,
        headers: presigned.headers,
        expiresAt: presigned.expiresAt.toISOString(),
      },
    };
  } catch (error) {
    logEvent("error", "Upload session creation failed", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.presign",
      errorCode: "UPLOAD_SESSION_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "UPLOAD_SESSION_FAILED", correlationId };
  }
}

/**
 * Verify the object that landed in storage and flip the asset to READY. The
 * size is re-checked here because a client can declare one size and send
 * another; the object is deleted when it violates the plan limit.
 */
export async function completeUpload(
  input: { workspaceId: string; userId: string; assetId: string },
  deps?: Partial<UploadSessionDeps>
): Promise<UploadSessionResult<CompleteUploadResult>> {
  const correlationId = createCorrelationId();

  const storage = await resolveStorage(deps);
  if (!storage) {
    return { ok: false, code: "STORAGE_NOT_CONFIGURED", correlationId };
  }

  // workspaceId in the filter makes cross-workspace ids fail closed.
  const asset = await prisma.mediaAsset.findFirst({
    where: { id: input.assetId, workspaceId: input.workspaceId },
    select: {
      id: true,
      workspaceId: true,
      projectId: true,
      kind: true,
      status: true,
      storageKey: true,
      mimeType: true,
      sizeBytes: true,
    },
  });

  if (!asset) {
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  if (asset.status === MediaStatus.READY) {
    return {
      ok: true,
      data: {
        asset: await toAssetDto(asset.id, input.workspaceId),
        sourceUrl: null,
      },
    };
  }

  if (asset.status !== MediaStatus.PENDING) {
    return { ok: false, code: "UPLOAD_ALREADY_COMPLETED", correlationId };
  }

  const stored = await storage.statObject(asset.storageKey);
  if (!stored) {
    logEvent("warn", "Upload verification found no stored object", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
    });
    return { ok: false, code: "UPLOAD_NOT_FOUND", correlationId };
  }

  const plan = await getCurrentPlanForWorkspace(input.workspaceId);
  const actualSize = BigInt(stored.sizeBytes);

  if (actualSize > BigInt(plan.maxUploadBytes) || stored.sizeBytes <= 0) {
    await storage.deleteObject(asset.storageKey).catch((error: unknown) => {
      logEvent("error", "Could not delete oversized upload", {
        correlationId,
        workspaceId: input.workspaceId,
        action: "uploads.complete",
        assetId: asset.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    });

    await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: MediaStatus.FAILED },
    });

    logEvent("warn", "Upload rejected after verification", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      declaredSize: asset.sizeBytes?.toString() ?? null,
      actualSize: stored.sizeBytes,
      maxUploadBytes: plan.maxUploadBytes,
    });

    return { ok: false, code: "FILE_TOO_LARGE", correlationId };
  }

  if (!contentTypeMatches(stored.contentType, asset.mimeType)) {
    await prisma.mediaAsset.update({
      where: { id: asset.id },
      data: { status: MediaStatus.FAILED },
    });

    logEvent("warn", "Upload content type mismatch", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "uploads.complete",
      assetId: asset.id,
      expected: asset.mimeType,
      received: stored.contentType,
    });

    return { ok: false, code: "UPLOAD_VERIFICATION_FAILED", correlationId };
  }

  await prisma.mediaAsset.updateMany({
    where: { id: asset.id, workspaceId: input.workspaceId },
    data: {
      status: MediaStatus.READY,
      sizeBytes: actualSize,
      checksum: stored.etag,
    },
  });

  logEvent("info", "Upload completed", {
    correlationId,
    workspaceId: input.workspaceId,
    userId: input.userId,
    action: "uploads.complete",
    assetId: asset.id,
    sizeBytes: stored.sizeBytes,
  });

  return {
    ok: true,
    data: {
      asset: await toAssetDto(asset.id, input.workspaceId),
      sourceUrl: null,
    },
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
      createdAt: true,
    },
  });

  return {
    ...row,
    sizeBytes: row.sizeBytes ? row.sizeBytes.toString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Storage providers report the content type the browser sent. Compare the base
 * type only, since some clients append parameters such as `; codecs=...`.
 */
function contentTypeMatches(
  storedContentType: string | null,
  expected: string
): boolean {
  if (!storedContentType) {
    // Some S3-compatible providers omit Content-Type on HEAD.
    return true;
  }

  const base = storedContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return base === expected.toLowerCase();
}
