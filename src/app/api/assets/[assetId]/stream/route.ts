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
 * Streams a ready asset for in-page preview. Returns a short-lived signed
 * URL so the browser fetches bytes directly from private storage (R2 or
 * Cloudflare Stream). Preview playback is not an export, so it is not
 * written to the download audit log. No media bytes pass through this server.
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
      WorkspaceRole.VIEWER,
    ]);

    const limit = checkRateLimit(
      `assets:stream:${session.workspaceId}`,
      120,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many preview requests.",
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

    let streamUrl: string;
    let providerLabel: string;

    if (asset.storageProvider === "r2") {
      const r2 = getR2Storage();
      const presigned = await r2.getPresignedGetUrl(
        asset.storageKey,
        DOWNLOAD_EXPIRY_SECONDS
      );
      streamUrl = presigned.downloadUrl;
      providerLabel = "r2";
    } else if (asset.storageProvider === "cloudflare-stream") {
      const stream = getCloudflareStream();
      streamUrl = await stream.createDownloadUrl({
        uid: asset.storageKey,
        expiresInSeconds: DOWNLOAD_EXPIRY_SECONDS,
        fileName: asset.project?.title,
        audioOnly: asset.mimeType.startsWith("audio/"),
      });
      providerLabel = "cloudflare-stream";
    } else {
      return apiError(
        404,
        "ASSET_NOT_FOUND",
        "That file is not available for preview.",
        "Reload the page and try again.",
        correlationId
      );
    }

    logEvent("info", "Asset preview signed", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "assets.stream",
      assetId: asset.id,
      provider: providerLabel,
    });

    return NextResponse.redirect(streamUrl, {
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
        "Preview is not configured yet.",
        "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.",
        correlationId
      );
    }

    if (error instanceof CloudflareStreamApiError) {
      logEvent("warn", "Cloudflare Stream preview URL failed", {
        correlationId,
        action: "assets.stream",
        errorCode: "PREVIEW_FAILED",
        providerStatus: error.status,
        providerErrorCode: error.errorCode,
      });
      return apiError(
        error.status === 404 ? 404 : 502,
        "PREVIEW_FAILED",
        "Could not prepare the preview.",
        "Try again in a moment.",
        correlationId
      );
    }

    logEvent("error", "Asset preview failed", {
      correlationId,
      action: "assets.stream",
      errorCode: "PREVIEW_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "PREVIEW_FAILED",
      "Could not prepare the preview.",
      "Try again in a moment.",
      correlationId
    );
  }
}
