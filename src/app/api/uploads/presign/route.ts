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
import { createUploadSession } from "@/server/services/upload-session-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const presignSchema = z.object({
  fileName: z.string().min(1).max(255),
  title: z.string().min(1).max(255).optional(),
  mimeType: z.string().min(1).max(100),
  fileSize: z.number().int().positive(),
  projectId: z.string().cuid().optional(),
});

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
      `uploads:presign:${session.workspaceId}`,
      30,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many upload requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = presignSchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Check the file name and size, then try again.",
        correlationId
      );
    }

    const result = await createUploadSession({
      workspaceId: session.workspaceId,
      userId: session.userId,
      projectId: parsed.data.projectId,
      fileName: parsed.data.fileName,
      title: parsed.data.title,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.fileSize,
    });

    if (!result.ok) {
      switch (result.code) {
        case "UNSUPPORTED_FILE_TYPE":
          return apiError(
            400,
            "UNSUPPORTED_FILE_TYPE",
            "That file type cannot be uploaded here.",
            "Use MP4, MOV, WebM, MP3, WAV, M4A, or AAC files.",
            correlationId
          );
        case "FILE_TOO_LARGE":
          return apiError(
            413,
            "FILE_TOO_LARGE",
            "That file is larger than your plan allows.",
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
            "Set CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY, CLOUDFLARE_R2_BUCKET_NAME, and CLOUDFLARE_R2_ENDPOINT.",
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
          logEvent("error", "Upload session failed", {
            correlationId,
            workspaceId: session.workspaceId,
            action: "uploads.presign",
            errorCode: result.code,
          });
          return apiError(
            500,
            "UPLOAD_SESSION_FAILED",
            "Could not start the upload.",
            "Try again in a moment.",
            correlationId
          );
      }
    }

    return NextResponse.json({ ok: true, data: result.data });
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

    logEvent("error", "Upload presign failed", {
      correlationId,
      action: "uploads.presign",
      errorCode: "UPLOAD_SESSION_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "UPLOAD_SESSION_FAILED",
      "Could not start the upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
