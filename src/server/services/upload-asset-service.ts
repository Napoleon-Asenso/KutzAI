import "server-only";
import { MediaStatus, type MediaKind } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { isUniqueConstraintError } from "@/lib/db/prisma-errors";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export interface UploadedMediaAsset {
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

export type RegisterUploadedMediaResult =
  | { ok: true; asset: UploadedMediaAsset }
  | {
      ok: false;
      code: "UPLOAD_ALREADY_LINKED" | "UPLOAD_REGISTRATION_FAILED";
      correlationId: string;
    };

interface RegisterUploadedMediaInput {
  workspaceId: string;
  projectId?: string;
  kind: MediaKind;
  storageProvider: string;
  /**
   * Globally unique reference to the stored object, for example
   * `youtube:<videoId>`. The unique index is what stops one upload from being
   * attached to two workspaces.
   */
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}

/**
 * Write the asset row for a finished external upload. Without this the file
 * exists at the provider but never appears anywhere in the app.
 */
export async function registerUploadedMedia(
  input: RegisterUploadedMediaInput,
  correlationId: string = createCorrelationId()
): Promise<RegisterUploadedMediaResult> {
  try {
    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: input.workspaceId,
        projectId: input.projectId ?? null,
        kind: input.kind,
        status: MediaStatus.READY,
        storageProvider: input.storageProvider,
        storageKey: input.storageKey,
        mimeType: input.mimeType,
        sizeBytes: BigInt(input.sizeBytes),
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
        createdAt: true,
      },
    });

    return {
      ok: true,
      asset: {
        ...asset,
        sizeBytes: asset.sizeBytes ? asset.sizeBytes.toString() : null,
        createdAt: asset.createdAt.toISOString(),
      },
    };
  } catch (err) {
    if (isUniqueConstraintError(err, "storageKey")) {
      logEvent("warn", "Upload already linked to a workspace", {
        correlationId,
        action: "uploads.register",
        errorCode: "UPLOAD_ALREADY_LINKED",
        storageKey: input.storageKey,
      });
      return { ok: false, code: "UPLOAD_ALREADY_LINKED", correlationId };
    }

    logEvent("error", "Upload asset registration failed", {
      correlationId,
      action: "uploads.register",
      errorCode: "UPLOAD_REGISTRATION_FAILED",
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return { ok: false, code: "UPLOAD_REGISTRATION_FAILED", correlationId };
  }
}
