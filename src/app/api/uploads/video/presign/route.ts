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
import { createUploadSession } from "@/server/services/upload-session-service";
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

const STORAGE_SETUP_ACTION =
  "Set CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY, CLOUDFLARE_R2_BUCKET_NAME, and CLOUDFLARE_R2_ENDPOINT.";

/**
 * Create an R2 presigned PUT URL for video uploads and a pending asset row.
 * The browser uploads the file straight to R2, so no media bytes pass
 * through this server.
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
      `uploads:video-presign:${session.workspaceId}`,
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

    const result = await createUploadSession({
      workspaceId: session.workspaceId,
      userId: session.userId,
      projectId,
      fileName,
      title,
      mimeType,
      sizeBytes: fileSize,
    });

    if (!result.ok) {
      switch (result.code) {
        case "UNSUPPORTED_FILE_TYPE":
          return apiError(
            400,
            "UNSUPPORTED_FILE_TYPE",
            "That file type cannot be uploaded as video.",
            "Use MP4, MOV, or WebM video files.",
            correlationId
          );
        case "FILE_TOO_LARGE":
          return apiError(
            413,
            "FILE_TOO_LARGE",
            "That video file is larger than your plan allows.",
            "Compress the file or upgrade your plan.",
            correlationId
          );
        case "PROJECT_NOT_FOUND":
          return apiError(
            404,
            "PROJECT_NOT_FOUND",
            "That project does not exist in this workspace.",
            "Reload the page and pick a project you can access.",
            correlationId
          );
        case "STORAGE_NOT_CONFIGURED":
          return apiError(
            500,
            "STORAGE_NOT_CONFIGURED",
            "Uploads are not configured yet.",
            STORAGE_SETUP_ACTION,
            correlationId
          );
        case "R2_STORAGE_ERROR":
          return apiError(
            502,
            "R2_STORAGE_ERROR",
            "The storage provider could not create the upload URL.",
            "Check your Cloudflare R2 configuration, or try again in a moment.",
            correlationId
          );
        default:
          logEvent("error", "Video presign failed", {
            correlationId,
            workspaceId: session.workspaceId,
            action: "uploads.video-presign",
            errorCode: result.code,
          });
          return apiError(
            500,
            "UPLOAD_SESSION_FAILED",
            "Could not start the video upload.",
            "Try again in a moment.",
            correlationId
          );
      }
    }

    return NextResponse.json({
      ok: true,
      data: {
        assetId: result.data.assetId,
        uid: result.data.uid,
        uploadURL: result.data.uploadURL,
        expiresAt: result.data.expiresAt,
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

    logEvent("error", "Video presign failed", {
      correlationId,
      action: "uploads.video-presign",
      errorCode: "UPLOAD_SESSION_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "UPLOAD_SESSION_FAILED",
      "Could not start the video upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
