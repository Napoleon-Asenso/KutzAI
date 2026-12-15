import "server-only";
import { NextResponse } from "next/server";
import { z } from "zod";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { uploadToCloudflare } from "@/lib/uploads/cloudflare";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { getServerEnv } from "@/lib/config/env";
import { CSRF_HEADER_NAME } from "@/lib/security/csrf-token";
import { validateCsrfTokenValue } from "@/lib/security/csrf";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const cloudflareSchema = z.object({
  fileName: z.string().min(1).max(255),
  mimeType: z.string().refine(
    (t) =>
      t === "audio/mpeg" ||
      t === "audio/wav" ||
      t === "audio/mp4" ||
      t === "audio/aac",
    { message: "Only audio files can be uploaded to Cloudflare." }
  ),
  fileSize: z.number().int().positive().max(500_000_000, "File is too large."),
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

    const env = getServerEnv();
    const apiToken = env.CLOUDFLARE_API_TOKEN;
    const accountId = env.CLOUDFLARE_ACCOUNT_ID;

    if (!apiToken || !accountId) {
      return apiError(
        500,
        "CLOUDFLARE_NOT_CONFIGURED",
        "Cloudflare upload is not configured.",
        "Contact support.",
        correlationId
      );
    }

    const formData = await req.formData();
    const file = formData.get("file") as File | null;

    if (!file) {
      return apiError(
        400,
        "MISSING_FILE",
        "No file was provided.",
        "Select an audio file and try again.",
        correlationId
      );
    }

    const parsed = cloudflareSchema.safeParse({
      fileName: file.name,
      mimeType: file.type,
      fileSize: file.size,
      projectId: formData.get("projectId") as string | undefined,
    });

    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((i) => i.message).join("; "),
        "Check the file type and size, then try again.",
        correlationId
      );
    }

    const { projectId } = parsed.data;

    const streamUid = await uploadToCloudflare({
      file,
      apiToken,
      accountId,
    });

    // Record the external source reference on the project. We store the
    // Cloudflare Stream URL in sourceUrl and mark sourcePlatform as "cloudflare".
    // No MediaAsset row is created for raw storage — the file lives on Cloudflare.
    const project = projectId
      ? await prisma.project.update({
          where: { id: projectId, workspaceId: session.workspaceId },
          data: {
            sourceUrl: `https://videodelivery.net/${streamUid}`,
            sourcePlatform: "cloudflare",
          },
          select: { id: true, title: true, status: true },
        })
      : null;

    logEvent("info", "Cloudflare upload registered", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.cloudflare",
      streamUid,
      fileName: file.name,
      fileSize: file.size,
      projectId: project?.id,
    });

    return NextResponse.json({
      ok: true,
      data: {
        streamUid,
        sourceUrl: `https://videodelivery.net/${streamUid}`,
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

    logEvent("error", "Cloudflare upload failed", {
      correlationId,
      action: "uploads.cloudflare",
      errorCode: "CLOUDFLARE_UPLOAD_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "CLOUDFLARE_UPLOAD_FAILED",
      "Could not upload to Cloudflare. Try again in a moment.",
      "Retry the upload.",
      correlationId
    );
  }
}
