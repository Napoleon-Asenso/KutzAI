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
import { DOWNLOAD_EXPIRY_SECONDS } from "@/server/services/upload-session-service";
import {
  getCloudflareStream,
  CloudflareStreamApiError,
  CloudflareStreamConfigError,
} from "@/lib/providers/cloudflare-stream";
import { getR2Storage } from "@/lib/storage/r2-storage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Downloads are generated as short-lived signed URLs. The source stays
 * private and the URL expires in 15 minutes, per PRD 7.6. Every download
 * is written to the audit log. Cloudflare Stream assets use Stream signed
 * URLs; R2 assets use presigned GET URLs. No media bytes pass through this
 * server.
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
        storageProvider: true,
        storageKey: true,
        mimeType: true,
        project: { select: { title: true } },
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

    let downloadUrl: string;
    let providerLabel: string;

    if (asset.storageProvider === "cloudflare-stream") {
      const stream = getCloudflareStream();
      downloadUrl = await stream.createDownloadUrl({
        uid: asset.storageKey,
        expiresInSeconds: DOWNLOAD_EXPIRY_SECONDS,
        fileName: asset.project?.title,
        audioOnly: asset.mimeType.startsWith("audio/"),
      });
      providerLabel = "cloudflare-stream";
    } else if (asset.storageProvider === "r2") {
      const r2 = getR2Storage();
      const presigned = await r2.getPresignedGetUrl(
        asset.storageKey,
        DOWNLOAD_EXPIRY_SECONDS
      );
      downloadUrl = presigned.downloadUrl;
      providerLabel = "r2";
    } else {
      return apiError(
        404,
        "ASSET_NOT_FOUND",
        "That file is not available through signed downloads.",
        "Reload the page and try again.",
        correlationId
      );
    }

    await prisma.auditLog.create({
      data: {
        workspaceId: session.workspaceId,
        actorUserId: session.userId,
        action: "asset.downloaded",
        targetType: "MediaAsset",
        targetId: asset.id,
        metadata: { mimeType: asset.mimeType, provider: providerLabel },
      },
    });

    logEvent("info", "Asset download signed", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "assets.download",
      assetId: asset.id,
      uid: asset.storageKey,
      provider: providerLabel,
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

    if (error instanceof CloudflareStreamConfigError) {
      return apiError(
        500,
        "STORAGE_NOT_CONFIGURED",
        "Downloads are not configured yet.",
        "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.",
        correlationId
      );
    }

    if (error instanceof CloudflareStreamApiError) {
      logEvent("warn", "Cloudflare Stream download URL failed", {
        correlationId,
        action: "assets.download",
        errorCode: "DOWNLOAD_FAILED",
        providerStatus: error.status,
        providerErrorCode: error.errorCode,
      });
      return apiError(
        error.status === 404 ? 404 : 502,
        "DOWNLOAD_FAILED",
        "Could not prepare the download.",
        "Wait for processing to finish or try again in a moment.",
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
