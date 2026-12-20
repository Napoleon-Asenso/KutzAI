import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { WorkspaceRole } from "@prisma/client";
import {
  requireWorkspaceRole,
  WorkspaceAuthError,
} from "@/lib/authz/workspace";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { prisma } from "@/lib/db/prisma";
import { MediaStatus, ProjectStatus, SourceType } from "@prisma/client";
import {
  getCloudflareStream,
  CloudflareStreamConfigError,
  CloudflareStreamApiError,
} from "@/lib/providers/cloudflare-stream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const videoCompleteSchema = z.object({
  assetId: z.string().cuid(),
  uid: z.string().min(1).max(64),
});

const COMPLETE_RATE_LIMIT = 60;
const CLOUDFLARE_STREAM_PROVIDER = "cloudflare-stream";

export async function POST(req: Request) {
  const correlationId = createCorrelationId();

  const csrfToken = req.headers.get(CSRF_HEADER_NAME);
  if (!(await validateCsrfTokenValue(csrfToken))) {
    return apiError(
      403,
      "CSRF_INVALID",
      "Your session could not be verified.",
      "Refresh the page, then try again.",
      correlationId
    );
  }

  try {
    const session = await requireWorkspaceRole([
      WorkspaceRole.OWNER,
      WorkspaceRole.ADMIN,
      WorkspaceRole.EDITOR,
    ]);

    const limit = checkRateLimit(
      `uploads:video-tus-complete:${session.workspaceId}`,
      COMPLETE_RATE_LIMIT,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many video completion requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = videoCompleteSchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Provide the asset id and Cloudflare uid, then try again.",
        correlationId
      );
    }

    const { assetId, uid } = parsed.data;

    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id: assetId,
        workspaceId: session.workspaceId,
        storageProvider: CLOUDFLARE_STREAM_PROVIDER,
        storageKey: uid,
      },
      select: {
        id: true,
        workspaceId: true,
        projectId: true,
        kind: true,
        status: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });

    if (!asset) {
      return apiError(
        404,
        "UPLOAD_NOT_FOUND",
        "The video upload could not be found.",
        "Upload the file again.",
        correlationId
      );
    }

    if (asset.status === MediaStatus.READY) {
      return NextResponse.json({
        ok: true,
        data: {
          asset: {
            id: asset.id,
            workspaceId: asset.workspaceId,
            projectId: asset.projectId,
            kind: asset.kind,
            status: asset.status,
            storageProvider: CLOUDFLARE_STREAM_PROVIDER,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes ? asset.sizeBytes.toString() : null,
            createdAt: asset.createdAt.toISOString(),
          },
          project: null,
          sourceUrl: null,
          uid,
        },
      });
    }

    if (asset.status !== MediaStatus.PENDING) {
      return apiError(
        409,
        "UPLOAD_ALREADY_COMPLETED",
        "That upload already finished or failed.",
        "Upload the file again to create a new copy.",
        correlationId
      );
    }

    const stream = getCloudflareStream();

    let video;
    try {
      video = await stream.getVideo(uid);
    } catch (error) {
      if (error instanceof CloudflareStreamConfigError) {
        return apiError(
          500,
          "STORAGE_NOT_CONFIGURED",
          "Uploads are not configured yet.",
          "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.",
          correlationId
        );
      }
      throw error;
    }

    if (!video) {
      return apiError(
        404,
        "UPLOAD_NOT_FOUND",
        "Cloudflare Stream could not find that video.",
        "Upload the file again.",
        correlationId
      );
    }

    if (video.statusState === "error") {
      await prisma.$transaction(async (tx) => {
        await tx.mediaAsset.updateMany({
          where: {
            id: asset.id,
            workspaceId: session.workspaceId,
            status: MediaStatus.PENDING,
          },
          data: { status: MediaStatus.FAILED },
        });
        if (asset.projectId) {
          await tx.project.updateMany({
            where: { id: asset.projectId, workspaceId: session.workspaceId },
            data: {
              status: ProjectStatus.FAILED,
              errorCode: video.errorReasonCode ?? "STREAM_PROCESSING_ERROR",
              errorMessage: video.errorReasonText ?? null,
            },
          });
        }
      });

      return apiError(
        422,
        "UPLOAD_VERIFICATION_FAILED",
        "Cloudflare Stream could not process that video.",
        "Use a supported, uncorrupted source.",
        correlationId
      );
    }

    if (
      video.statusState === "pendingupload" ||
      !video.readyToStream
    ) {
      return apiError(
        409,
        "UPLOAD_NOT_READY",
        "Cloudflare Stream has not finished processing the video.",
        "Wait a moment, then finish the upload again.",
        correlationId
      );
    }

    const durationMs =
      video.durationSeconds !== null
        ? Math.round(video.durationSeconds * 1000)
        : null;

    try {
      const completed = await prisma.$transaction(async (tx) => {
        const claimed = await tx.mediaAsset.updateMany({
          where: {
            id: asset.id,
            workspaceId: session.workspaceId,
            status: MediaStatus.PENDING,
          },
          data: {
            status: MediaStatus.READY,
            sizeBytes: video.sizeBytes !== null && video.sizeBytes > 0
              ? BigInt(video.sizeBytes)
              : asset.sizeBytes,
            durationMs,
            checksum: null,
          },
        });

        if (claimed.count === 0) {
          const existing = await tx.mediaAsset.findFirstOrThrow({
            where: { id: asset.id, workspaceId: session.workspaceId },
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
            asset: {
              ...existing,
              sizeBytes: existing.sizeBytes ? existing.sizeBytes.toString() : null,
              createdAt: existing.createdAt.toISOString(),
            },
            project: null,
          };
        }

        let projectRow = null;
        if (asset.projectId) {
          await tx.project.updateMany({
            where: { id: asset.projectId, workspaceId: session.workspaceId },
            data: {
              status: ProjectStatus.READY,
              sourceType: SourceType.VIDEO,
              durationMs,
              processingCompletedAt: new Date(),
              errorCode: null,
              errorMessage: null,
            },
          });
          projectRow = await tx.project.findFirst({
            where: { id: asset.projectId, workspaceId: session.workspaceId },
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
        }

        return {
          asset: {
            id: asset.id,
            workspaceId: asset.workspaceId,
            projectId: asset.projectId,
            kind: asset.kind,
            status: MediaStatus.READY,
            storageProvider: CLOUDFLARE_STREAM_PROVIDER,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes ? asset.sizeBytes.toString() : null,
            createdAt: asset.createdAt.toISOString(),
          },
          project: projectRow
            ? {
                ...projectRow,
                createdAt: projectRow.createdAt.toISOString(),
              }
            : null,
        };
      });

      logEvent("info", "Cloudflare Stream tus upload completed", {
        correlationId,
        workspaceId: session.workspaceId,
        userId: session.userId,
        action: "uploads.video-tus.complete",
        assetId: asset.id,
        uid,
        durationMs,
        cloudflareStatus: video.statusState,
      });

      return NextResponse.json({
        ok: true,
        data: {
          asset: completed.asset,
          project: completed.project,
          sourceUrl: null,
          uid,
        },
      });
    } catch (error) {
      logEvent("error", "Video tus metadata save failed", {
        correlationId,
        workspaceId: session.workspaceId,
        action: "uploads.video-tus.complete",
        errorCode: "TUS_COMPLETE_FAILED",
        errorName: error instanceof Error ? error.name : "UnknownError",
        assetId,
        uid,
      });

      return apiError(
        500,
        "TUS_COMPLETE_FAILED",
        "Could not finish the video upload.",
        "Try again in a moment.",
        correlationId
      );
    }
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

    if (error instanceof CloudflareStreamApiError) {
      logEvent("warn", "Cloudflare Stream video completion failed", {
        correlationId,
        action: "uploads.video-tus.complete",
        errorCode: "TUS_COMPLETE_FAILED",
        providerStatus: error.status,
        providerErrorCode: error.errorCode,
      });
      return apiError(
        error.status === 404 ? 404 : 502,
        "TUS_COMPLETE_FAILED",
        "Could not finish the video upload.",
        "Try again in a moment.",
        correlationId
      );
    }

    logEvent("error", "Video tus completion failed", {
      correlationId,
      action: "uploads.video-tus.complete",
      errorCode: "TUS_COMPLETE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "TUS_COMPLETE_FAILED",
      "Could not finish the video upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
