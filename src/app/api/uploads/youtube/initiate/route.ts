import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { WorkspaceRole } from "@prisma/client";
import { initiateYouTubeUpload } from "@/lib/uploads/youtube";
import { YouTubeConfigError } from "@/lib/uploads/youtube-auth";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const initiateSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.string().refine(
    (t) =>
      t === "video/mp4" ||
      t === "video/quicktime" ||
      t === "video/webm",
    { message: "Only video files can be uploaded to YouTube." }
  ),
  fileSize: z.number().int().positive().max(5_000_000_000, "File is too large."),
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

    const body = await req.json();
    const parsed = initiateSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
        "Check the file name and type, then try again.",
        correlationId
      );
    }

    const { fileName, mimeType, fileSize } = parsed.data;

    const uploadUrl = await initiateYouTubeUpload({
      fileName,
      mimeType,
      fileSize,
    });

    logEvent("info", "YouTube upload session initiated", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.youtube.initiate",
      fileName,
      mimeType,
      fileSize,
    });

    return NextResponse.json({
      ok: true,
      data: {
        uploadUrl,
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

    if (error instanceof YouTubeConfigError) {
      logEvent("error", "YouTube configuration error", {
        correlationId,
        action: "uploads.youtube.initiate",
        errorCode: "YOUTUBE_NOT_CONFIGURED",
      });
      return apiError(
        500,
        "YOUTUBE_NOT_CONFIGURED",
        "YouTube upload is not configured.",
        "Connect the fluxAi YouTube channel and set the YouTube environment variables.",
        correlationId
      );
    }

    logEvent("error", "YouTube upload initiation failed", {
      correlationId,
      action: "uploads.youtube.initiate",
      errorCode: "YOUTUBE_INITIATE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "YOUTUBE_INITIATE_FAILED",
      "Could not start the YouTube upload. Try again in a moment.",
      "Retry the upload.",
      correlationId
    );
  }
}
