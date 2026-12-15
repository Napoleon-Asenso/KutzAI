import "server-only";
import { NextResponse } from "next/server";
import { MediaStatus, WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import {
  requireWorkspaceRole,
  WorkspaceAuthError,
} from "@/lib/authz/workspace";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import {
  DOWNLOAD_EXPIRY_SECONDS,
} from "@/server/services/upload-session-service";
import {
  getObjectStorage,
  ObjectStorageConfigError,
} from "@/lib/providers/object-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Signed downloads only. The bucket stays private and the URL expires in 15
 * minutes, per PRD 7.6. Every download is written to the audit log.
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ assetId: string }> }
) {
  const correlationId = createCorrelationId();

  try {
    const session = await requireWorkspaceRole([
      WorkspaceRole.OWNER,
      WorkspaceRole.ADMIN,
      WorkspaceRole.EDITOR,
    ]);

    const limit = checkRateLimit(
      `assets:download:${session.workspaceId}`,
      60,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many download requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const { assetId } = await context.params;

    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id: assetId,
        workspaceId: session.workspaceId,
        status: MediaStatus.READY,
      },
      select: {
        id: true,
        storageKey: true,
        mimeType: true,
      },
    });

    if (!asset) {
      return apiError(
        404,
        "ASSET_NOT_FOUND",
        "That file does not exist in this workspace.",
        "Reload the page and try again.",
        correlationId
      );
    }

    const storage = getObjectStorage();
    const downloadUrl = await storage.createSignedDownloadUrl({
      key: asset.storageKey,
      expiresInSeconds: DOWNLOAD_EXPIRY_SECONDS,
      downloadFileName: downloadNameFor(asset.storageKey),
    });

    await prisma.auditLog.create({
      data: {
        workspaceId: session.workspaceId,
        actorUserId: session.userId,
        action: "asset.downloaded",
        targetType: "MediaAsset",
        targetId: asset.id,
        metadata: { mimeType: asset.mimeType },
      },
    });

    logEvent("info", "Asset download signed", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "assets.download",
      assetId: asset.id,
    });

    return NextResponse.redirect(downloadUrl, {
      status: 307,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return apiError(
        error.statusCode,
        error.code,
        error.message,
        AUTH_NEXT_ACTION,
        correlationId
      );
    }

    if (error instanceof ObjectStorageConfigError) {
      return apiError(
        500,
        "STORAGE_NOT_CONFIGURED",
        "Downloads are not configured yet.",
        "Set the S3 environment variables.",
        correlationId
      );
    }

    logEvent("error", "Asset download failed", {
      correlationId,
      action: "assets.download",
      errorCode: "DOWNLOAD_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "DOWNLOAD_FAILED",
      "Could not prepare the download.",
      "Try again in a moment.",
      correlationId
    );
  }
}

/** Object keys already carry a sanitized file name as their final segment. */
function downloadNameFor(storageKey: string): string {
  const last = storageKey.split("/").pop() ?? "";
  return last || "download";
}
