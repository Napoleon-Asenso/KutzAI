import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const completeSchema = z.object({
  videoId: z.string().min(1).max(64),
  fileName: z.string().min(1).max(255),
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

    const { videoId, fileName, fileSize, projectId } = parsed.data;

    // Record the external source reference on the project. We store the
    // YouTube video ID in sourceUrl and mark sourcePlatform as "youtube".
    // No MediaAsset row is created for raw storage — the file lives on YouTube.
    const project = projectId
      ? await prisma.project.update({
          where: { id: projectId, workspaceId: session.workspaceId },
          data: {
            sourceUrl: `https://youtube.com/watch?v=${videoId}`,
            sourcePlatform: "youtube",
          },
          select: { id: true, title: true, status: true },
        })
      : null;

    logEvent("info", "YouTube upload registered", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.youtube.complete",
      videoId,
      fileName,
      fileSize,
      projectId: project?.id,
    });

    return NextResponse.json({
      ok: true,
      data: {
        videoId,
        sourceUrl: `https://youtube.com/watch?v=${videoId}`,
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
