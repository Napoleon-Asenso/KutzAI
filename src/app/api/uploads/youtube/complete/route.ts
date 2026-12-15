import "server-only";
import { MediaKind, WorkspaceRole } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { registerUploadedMedia } from "@/server/services/upload-asset-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const completeSchema = z.object({
  videoId: z.string().min(1).max(64),
  fileName: z.string().min(1).max(255),
  mimeType: z.enum(["video/mp4", "video/quicktime", "video/webm"]),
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

    const body = await req.json();
    const parsed = completeSchema.safeParse(body);

    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
        "Check the upload details and try again.",
        correlationId
      );
    }

    const { videoId, mimeType, fileSize, projectId } = parsed.data;

    // Resolve the project inside the caller's workspace before writing anything
    // so a bad project id cannot leave a half-registered asset behind.
    const project = projectId
      ? await prisma.project.findFirst({
          where: { id: projectId, workspaceId: session.workspaceId },
          select: { id: true, title: true, status: true },
        })
      : null;

    if (projectId && !project) {
      return apiError(
        404,
        "PROJECT_NOT_FOUND",
        "That project does not exist in this workspace.",
        "Reload the page and pick a project you can access.",
        correlationId
      );
    }

    const sourceUrl = `https://youtube.com/watch?v=${videoId}`;

    const registered = await registerUploadedMedia(
      {
        workspaceId: session.workspaceId,
        projectId: project?.id,
        kind: MediaKind.SOURCE_VIDEO,
        storageProvider: "youtube",
        storageKey: `youtube:${videoId}`,
        mimeType,
        sizeBytes: fileSize,
      },
      correlationId
    );

    if (!registered.ok) {
      if (registered.code === "UPLOAD_ALREADY_LINKED") {
        return apiError(
          409,
          "UPLOAD_ALREADY_LINKED",
          "This video is already linked to an account.",
          "Upload the file again to create a new copy.",
          correlationId
        );
      }

      return apiError(
        500,
        "YOUTUBE_REGISTER_FAILED",
        "Could not save the uploaded video.",
        "Retry the upload.",
        correlationId
      );
    }

    if (project) {
      await prisma.project.update({
        where: { id: project.id },
        data: { sourceUrl, sourcePlatform: "youtube" },
      });
    }

    logEvent("info", "YouTube upload registered", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.youtube.complete",
      assetId: registered.asset.id,
      videoId,
      projectId: project?.id,
    });

    return NextResponse.json({
      ok: true,
      data: {
        asset: registered.asset,
        videoId,
        sourceUrl,
        project,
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

    logEvent("error", "YouTube upload registration failed", {
      correlationId,
      action: "uploads.youtube.complete",
      errorCode: "YOUTUBE_REGISTER_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "YOUTUBE_REGISTER_FAILED",
      "Could not register the YouTube upload. Try again.",
      "Retry the upload.",
      correlationId
    );
  }
}
