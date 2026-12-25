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
import { createRetryUploadSession } from "@/server/services/upload-session-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const retrySchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.string().min(1).max(100),
  fileSize: z.number().int().positive(),
});

export async function POST(
  req: Request,
  context: { params: Promise<{ assetId: string }> }
) {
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
      `uploads:retry:${session.workspaceId}`,
      30,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many retry requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = retrySchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Pick the file again, then retry the upload.",
        correlationId
      );
    }

    const { assetId } = await context.params;

    const result = await createRetryUploadSession({
      workspaceId: session.workspaceId,
      userId: session.userId,
      assetId,
      fileName: parsed.data.fileName,
      mimeType: parsed.data.mimeType,
      sizeBytes: parsed.data.fileSize,
    });

    if (!result.ok) {
      switch (result.code) {
        case "UPLOAD_NOT_FOUND":
          return apiError(
            404,
            "UPLOAD_NOT_FOUND",
            "That upload could not be found.",
            "Reload the page and try again.",
            correlationId
          );
        case "UPLOAD_ALREADY_COMPLETED":
          return apiError(
            409,
            "UPLOAD_ALREADY_COMPLETED",
            "That upload already finished or is no longer retryable.",
            "Reload the page to see its current status.",
            correlationId
          );
        case "UNSUPPORTED_FILE_TYPE":
          return apiError(
            400,
            "UNSUPPORTED_FILE_TYPE",
            "That file type does not match this upload.",
            "Pick a supported video or audio file of the same kind.",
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
          logEvent("error", "Upload retry presign failed", {
            correlationId,
            workspaceId: session.workspaceId,
            action: "uploads.retry",
            errorCode: result.code,
          });
          return apiError(
            500,
            "UPLOAD_SESSION_FAILED",
            "Could not restart the upload.",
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

    logEvent("error", "Upload retry presign failed", {
      correlationId,
      action: "uploads.retry",
      errorCode: "UPLOAD_SESSION_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "UPLOAD_SESSION_FAILED",
      "Could not restart the upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
