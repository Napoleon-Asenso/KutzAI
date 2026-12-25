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
import { completeUpload } from "@/server/services/upload-session-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const videoCompleteSchema = z.object({
  assetId: z.string().cuid().optional(),
  // `uid` is the R2 object key (e.g. "media/<workspaceId>/<name>-<uuid>.mp4").
  uid: z.string().min(1).max(512).optional(),
});

const COMPLETE_RATE_LIMIT = 60;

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
        "Provide the asset id or upload key, then try again.",
        correlationId
      );
    }

    if (!parsed.data.assetId && !parsed.data.uid) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        "Provide the asset id or upload key.",
        "Upload the file again, then finish the upload.",
        correlationId
      );
    }

    const result = await completeUpload({
      workspaceId: session.workspaceId,
      userId: session.userId,
      assetId: parsed.data.assetId,
      uid: parsed.data.uid,
    });

    if (!result.ok) {
      switch (result.code) {
        case "UPLOAD_NOT_FOUND":
          return apiError(
            404,
            "UPLOAD_NOT_FOUND",
            "The video upload could not be found.",
            "Upload the file again.",
            correlationId
          );
        case "UPLOAD_NOT_READY":
          return apiError(
            409,
            "UPLOAD_NOT_READY",
            "The upload object has not reached storage yet.",
            "Wait a moment, then finish the upload again.",
            correlationId
          );
        case "UPLOAD_ALREADY_COMPLETED":
          return apiError(
            409,
            "UPLOAD_ALREADY_COMPLETED",
            "That upload already finished or failed.",
            "Upload the file again to create a new copy.",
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
        case "STORAGE_NOT_CONFIGURED":
          return apiError(
            500,
            "STORAGE_NOT_CONFIGURED",
            "Uploads are not configured yet.",
            "Set CLOUDFLARE_R2_ACCESS_KEY_ID, CLOUDFLARE_R2_SECRET_ACCESS_KEY, CLOUDFLARE_R2_BUCKET_NAME, and CLOUDFLARE_R2_ENDPOINT.",
            correlationId
          );
        default:
          logEvent("error", "Video upload completion failed", {
            correlationId,
            workspaceId: session.workspaceId,
            action: "uploads.video-tus.complete",
            errorCode: result.code,
          });
          return apiError(
            500,
            "UPLOAD_COMPLETE_FAILED",
            "Could not finish the video upload.",
            "Try again in a moment.",
            correlationId
          );
      }
    }

    logEvent("info", "Video upload completed", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.video-tus.complete",
      assetId: result.data.asset.id,
      uid: result.data.uid,
    });

    return NextResponse.json({
      ok: true,
      data: {
        asset: result.data.asset,
        project: result.data.project,
        sourceUrl: result.data.sourceUrl,
        uid: result.data.uid,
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

    logEvent("error", "Video upload completion threw", {
      correlationId,
      action: "uploads.video-tus.complete",
      errorCode: "UPLOAD_COMPLETE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "UPLOAD_COMPLETE_FAILED",
      "Could not finish the video upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
