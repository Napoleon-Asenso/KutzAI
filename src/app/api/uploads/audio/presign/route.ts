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
import { MediaStatus, MediaKind } from "@prisma/client";
import { getR2Storage } from "@/lib/storage/r2-storage";
import { getCurrentPlanForWorkspace } from "@/lib/plans/current-plan";
import { sanitizeFileName } from "@/lib/storage/upload-policy";
import { isAudioMimeType } from "@/lib/storage/upload-policy";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const audioPresignSchema = z.object({
  fileName: z.string().min(1).max(255),
  title: z.string().min(1).max(255).optional(),
  mimeType: z.string().min(1).max(100),
  fileSize: z.number().int().positive(),
  projectId: z.string().cuid().optional(),
});

const PRESIGN_EXPIRY_SECONDS = 15 * 60;
const R2_STORAGE_PROVIDER = "r2";
const RAW_MEDIA_PURGE_HOURS = 24;

function buildR2Key(
  workspaceId: string,
  fileName: string
): string {
  const extension = fileName.includes(".")
    ? `.${fileName.split(".").pop()?.toLowerCase() ?? "mp3"}`
    : ".mp3";
  const safeName = sanitizeFileName(fileName).replace(/\.[^.]+$/, "");
  const cuid = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `audio/${workspaceId}/${safeName}-${cuid}${extension}`;
}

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
      `uploads:audio-presign:${session.workspaceId}`,
      30,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many audio upload requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = audioPresignSchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Check the file name, type, and size, then try again.",
        correlationId
      );
    }

    const { fileName, mimeType, fileSize, projectId } = parsed.data;

    if (!isAudioMimeType(mimeType)) {
      return apiError(
        400,
        "UNSUPPORTED_FILE_TYPE",
        "That file type cannot be uploaded as audio.",
        "Use MP3, WAV, M4A, or AAC audio files.",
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
        "That audio file is larger than your plan allows.",
        "Compress the file or upgrade your plan.",
        correlationId
      );
    }

    const r2 = getR2Storage();
    const r2Key = buildR2Key(session.workspaceId, fileName);
    const presigned = await r2.getPresignedPutUrl(
      r2Key,
      mimeType,
      PRESIGN_EXPIRY_SECONDS
    );

    const purgeAfter = new Date(
      Date.now() + RAW_MEDIA_PURGE_HOURS * 60 * 60 * 1000
    );

    const asset = await prisma.mediaAsset.create({
      data: {
        workspaceId: session.workspaceId,
        projectId: projectId ?? null,
        kind: MediaKind.SOURCE_AUDIO,
        status: MediaStatus.PENDING,
        storageProvider: R2_STORAGE_PROVIDER,
        storageKey: r2Key,
        mimeType,
        sizeBytes: BigInt(fileSize),
        purgeAfter,
      },
      select: { id: true },
    });

    logEvent("info", "Audio R2 presigned upload created", {
      correlationId,
      workspaceId: session.workspaceId,
      userId: session.userId,
      action: "uploads.audio.presign",
      assetId: asset.id,
      r2Key,
      mimeType,
      fileSize,
    });

    return NextResponse.json({
      ok: true,
      data: {
        assetId: asset.id,
        r2Key,
        uploadUrl: presigned.uploadUrl,
        expiresAt: presigned.expiresAt,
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

    logEvent("error", "Audio presign failed", {
      correlationId,
      action: "uploads.audio.presign",
      errorCode: "AUDIO_PRESIGN_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "AUDIO_PRESIGN_FAILED",
      "Could not start the audio upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
