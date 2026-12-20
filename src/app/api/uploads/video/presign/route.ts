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
import {
  MediaStatus,
  MediaKind,
} from "@prisma/client";
import {
  getCloudflareStream,
  CloudflareStreamConfigError,
} from "@/lib/providers/cloudflare-stream";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
import { sanitizeFileName } from "@/lib/storage/upload-policy";
import { isVideoMimeType } from "@/lib/storage/upload-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const videoPresignSchema = z.object({
  fileName: z.string().min(1).max(255),
  title: z.string().min(1).max(255).optional(),
  mimeType: z.string().min(1).max(100),
  fileSize: z.number().int().positive(),
  projectId: z.string().cuid().optional(),
});

const PRESIGN_EXPIRY_SECONDS = 15 * 60;
const CLOUDFLARE_STREAM_PROVIDER = "cloudflare-stream";
const RAW_MEDIA_PURGE_HOURS = 24;
const STORAGE_SETUP_ACTION =
  "Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.";

/**
 * Cloudflare Stream basic direct_upload caps at 200 MB. Larger files use the
 * tus resumable protocol. The presign endpoint requests a one-time tus upload
 * URL from Cloudflare Stream and persists a lightweight PENDING asset row.
 * No media bytes pass through this server.
 */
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
      `uploads:video-tus-presign:${session.workspaceId}`,
      30,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many video upload requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = videoPresignSchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Check the file name, type, and size, then try again.",
        correlationId
      );
    }

    const { fileName, title, mimeType, fileSize, projectId } = parsed.data;

    if (!isVideoMimeType(mimeType)) {
      return apiError(
        400,
        "UNSUPPORTED_FILE_TYPE",
        "That file type cannot be uploaded as video.",
        "Use MP4, MOV, or WebM video files.",
        correlationId
      );
    }

    if (projectId) {
      const project = await prisma.project.findFirst({
        where: { id: projectId, workspaceId: session.workspaceId },
        select: { id: true },
      });
      if (!project) {
        return apiError(
          404,
          "PROJECT_NOT_FOUND",
          "That project does not exist in this workspace.",
          "Reload the page and pick a project you can access.",
          correlationId
        );
      }
    }

    const plan = await getCurrentPlanForWorkspace(session.workspaceId);
    const planUploadLimit = BigInt(plan.maxUploadBytes);
    if (BigInt(fileSize) > planUploadLimit) {
      return apiError(
        413,
        "FILE_TOO_LARGE",
        "That video file is larger than your plan allows.",
        "Compress the file or upgrade your plan.",
        correlationId
      );
    }

    const stream = getCloudflareStream();

    const uploadMetadata = Buffer.from(
      JSON.stringify({
        name: sanitizeFileName(fileName),
        title: (title?.trim() || fileName).slice(0, 200),
        mimeType,
        workspaceId: session.workspaceId,
        uploadedById: session.userId,
      })
    ).toString("base64");

    let tusUpload;
    try {
      tusUpload = await stream.createTusUpload({
        uploadLength: fileSize,
        uploadMetadata,
        creator: session.userId,
      });
    } catch (error) {
      if (error instanceof CloudflareStreamConfigError) {
        return apiError(
          500,
          "STORAGE_NOT_CONFIGURED",
          "Uploads are not configured yet.",
          STORAGE_SETUP_ACTION,
          correlationId
        );
      }
      logEvent("error", "Cloudflare Stream tus upload creation failed", {
        correlationId,
        workspaceId: session.workspaceId,
        action: "uploads.video-tus.presign",
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return apiError(
        502,
        "TUS_UPLOAD_FAILED",
        "Could not create the tus upload URL.",
        "Try again in a moment.",
        correlationId
      );
    }

    const purgeAfter = new Date(
      Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
    );

    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: session.workspaceId,
        projectId: projectId ?? null,
        kind: MediaKind.SOURCE_VIDEO,
        status: MediaStatus.PENDING,
        storageProvider: CLOUDFLARE_STREAM_PROVIDER,
        storageKey: tusUpload.uid,
        mimeType,
        sizeBytes: BigInt(fileSize),
        purgeAfter,
      },
      select: { id: true },
    });

    logEvent("info", "Cloudflare Stream tus upload created", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.video-tus.presign",
      assetId: asset.id,
      uid: tusUpload.uid,
      mimeType,
      fileSize,
    });

    return NextResponse.json({
      ok: true,
      data: {
        assetId: asset.id,
        uid: tusUpload.uid,
        tusUrl: tusUpload.tusUrl,
        expiresAt: new Date(
          Date.now() + PRESIGN_EXPIRY_SECONDS * 1000
        ).toISOString(),
      },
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

    logEvent("error", "Video tus presign failed", {
      correlationId,
      action: "uploads.video-tus.presign",
      errorCode: "TUS_PRESIGN_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "TUS_PRESIGN_FAILED",
      "Could not start the video upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
