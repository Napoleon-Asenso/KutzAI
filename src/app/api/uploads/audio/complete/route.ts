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
import { MediaStatus, ProjectStatus, SourceType } from "@prisma/client";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const audioCompleteSchema = z.object({
  assetId: z.string().cuid(),
  r2Key: z.string().min(1).max(512),
});

const COMPLETE_RATE_LIMIT = 60;
const R2_STORAGE_PROVIDER = "r2";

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
      `uploads:audio-complete:${session.workspaceId}`,
      COMPLETE_RATE_LIMIT,
      60_000
    );
    if (!limit.allowed) {
      return apiError(
        429,
        "RATE_LIMITED",
        "Too many audio completion requests.",
        `Wait ${limit.retryAfterSeconds} seconds, then try again.`,
        correlationId
      );
    }

    const parsed = audioCompleteSchema.safeParse(await req.json());
    if (!parsed.success) {
      return apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues.map((issue) => issue.message).join("; "),
        "Provide the asset id and R2 key, then try again.",
        correlationId
      );
    }

    const { assetId, r2Key } = parsed.data;

    const asset = await prisma.mediaAsset.findFirst({
      where: {
        id: assetId,
        workspaceId: session.workspaceId,
        storageProvider: R2_STORAGE_PROVIDER,
        storageKey: r2Key,
      },
      select: {
        id: true,
        workspaceId: true,
        projectId: true,
        kind: true,
        status: true,
        mimeType: true,
        sizeBytes: true,
        createdAt: true,
      },
    });

    if (!asset) {
      return apiError(
        404,
        "UPLOAD_NOT_FOUND",
        "The audio upload could not be found.",
        "Upload the file again.",
        correlationId
      );
    }

    if (asset.status === MediaStatus.READY) {
      return NextResponse.json({
        ok: true,
        data: {
          asset: {
            id: asset.id,
            workspaceId: asset.workspaceId,
            projectId: asset.projectId,
            kind: asset.kind,
            status: asset.status,
            storageProvider: R2_STORAGE_PROVIDER,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes ? asset.sizeBytes.toString() : null,
            createdAt: asset.createdAt.toISOString(),
          },
          project: null,
          sourceUrl: null,
          r2Key,
        },
      });
    }

    if (asset.status !== MediaStatus.PENDING) {
      return apiError(
        409,
        "UPLOAD_ALREADY_COMPLETED",
        "That upload already finished or failed.",
        "Upload the file again to create a new copy.",
        correlationId
      );
    }

    try {
      const completed = await prisma.$transaction(async (tx) => {
        const claimed = await tx.mediaAsset.updateMany({
          where: {
            id: asset.id,
            workspaceId: session.workspaceId,
            status: MediaStatus.PENDING,
          },
          data: {
            status: MediaStatus.READY,
            durationMs: null,
            checksum: null,
          },
        });

        if (claimed.count === 0) {
          const existing = await tx.mediaAsset.findFirstOrThrow({
            where: { id: asset.id, workspaceId: session.workspaceId },
            select: {
              id: true,
              workspaceId: true,
              projectId: true,
              kind: true,
              status: true,
              storageProvider: true,
              mimeType: true,
              sizeBytes: true,
              createdAt: true,
            },
          });
          return {
            asset: {
              ...existing,
              sizeBytes: existing.sizeBytes ? existing.sizeBytes.toString() : null,
              createdAt: existing.createdAt.toISOString(),
            },
            project: null,
          };
        }

        let projectRow = null;
        if (asset.projectId) {
          await tx.project.updateMany({
            where: { id: asset.projectId, workspaceId: session.workspaceId },
            data: {
              status: ProjectStatus.READY,
              sourceType: SourceType.AUDIO,
              processingCompletedAt: new Date(),
              errorCode: null,
              errorMessage: null,
            },
          });
          projectRow = await tx.project.findFirst({
            where: { id: asset.projectId, workspaceId: session.workspaceId },
            select: {
              id: true,
              title: true,
              sourceType: true,
              status: true,
              sourceUrl: true,
              sourcePlatform: true,
              durationMs: true,
              createdAt: true,
            },
          });
        }

        return {
          asset: {
            id: asset.id,
            workspaceId: asset.workspaceId,
            projectId: asset.projectId,
            kind: asset.kind,
            status: MediaStatus.READY,
            storageProvider: R2_STORAGE_PROVIDER,
            mimeType: asset.mimeType,
            sizeBytes: asset.sizeBytes ? asset.sizeBytes.toString() : null,
            createdAt: asset.createdAt.toISOString(),
          },
          project: projectRow
            ? {
                ...projectRow,
                createdAt: projectRow.createdAt.toISOString(),
              }
            : null,
        };
      });

      logEvent("info", "Audio R2 upload completed", {
        correlationId,
        workspaceId: session.workspaceId,
        userId: session.userId,
        action: "uploads.audio.complete",
        assetId: asset.id,
        r2Key,
        mimeType: asset.mimeType,
      });

      return NextResponse.json({
        ok: true,
        data: {
          asset: completed.asset,
          project: completed.project,
          sourceUrl: null,
          r2Key,
        },
      });
    } catch (error) {
      logEvent("error", "Audio upload metadata save failed", {
        correlationId,
        workspaceId: session.workspaceId,
        action: "uploads.audio.complete",
        errorCode: "AUDIO_COMPLETE_FAILED",
        errorName: error instanceof Error ? error.name : "UnknownError",
        assetId,
        r2Key,
      });

      return apiError(
        500,
        "AUDIO_COMPLETE_FAILED",
        "Could not finish the audio upload.",
        "Try again in a moment.",
        correlationId
      );
    }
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

    logEvent("error", "Audio completion failed", {
      correlationId,
      action: "uploads.audio.complete",
      errorCode: "AUDIO_COMPLETE_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "AUDIO_COMPLETE_FAILED",
      "Could not finish the audio upload.",
      "Try again in a moment.",
      correlationId
    );
  }
}
