import "server-only";
import { WorkspaceRole } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getR2Storage, type R2Storage } from "@/lib/storage/r2-storage";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export type AssetDeleteErrorCode =
  | "ASSET_NOT_FOUND"
  | "FORBIDDEN"
  | "STORAGE_DELETE_FAILED"
  | "DELETE_FAILED";

export type AssetDeleteResult =
  | { ok: true; data: { assetId: string; projectId: string | null } }
  | { ok: false; code: AssetDeleteErrorCode; correlationId: string };

interface DeleteAssetInput {
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  assetId: string;
}

interface DeleteAssetDeps {
  r2: Pick<R2Storage, "deleteObject">;
}

/**
 * Deletes an upload from the app: confirms object storage deletion first,
 * then removes the asset and its empty owning project in one transaction
 * (FR-094). Deletion is written to the audit log (FR-007).
 */
export async function deleteWorkspaceAsset(
  input: DeleteAssetInput,
  deps?: Partial<DeleteAssetDeps>
): Promise<AssetDeleteResult> {
  const correlationId = createCorrelationId();

  const asset = await prisma.mediaAsset.findFirst({
    where: {
      id: input.assetId,
      workspaceId: input.workspaceId,
    },
    select: {
      id: true,
      projectId: true,
      status: true,
      mimeType: true,
      storageProvider: true,
      storageKey: true,
      project: { select: { createdById: true } },
    },
  });

  if (!asset) {
    return { ok: false, code: "ASSET_NOT_FOUND", correlationId };
  }

  // Role matrix: Editors can only delete projects they created.
  if (
    input.role === WorkspaceRole.EDITOR &&
    asset.project &&
    asset.project.createdById !== input.userId
  ) {
    return { ok: false, code: "FORBIDDEN", correlationId };
  }

  // Confirm object storage deletion before removing database rows.
  if (asset.storageProvider === "r2" && asset.storageKey) {
    let r2 = deps?.r2;
    if (!r2) {
      try {
        r2 = getR2Storage();
      } catch (error) {
        logEvent("error", "R2 client unavailable during asset delete", {
          correlationId,
          workspaceId: input.workspaceId,
          action: "assets.delete",
          assetId: asset.id,
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
        return { ok: false, code: "STORAGE_DELETE_FAILED", correlationId };
      }
    }

    try {
      await r2.deleteObject(asset.storageKey);
    } catch (error) {
      logEvent("error", "R2 delete failed during asset delete", {
        correlationId,
        workspaceId: input.workspaceId,
        action: "assets.delete",
        assetId: asset.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
      return { ok: false, code: "STORAGE_DELETE_FAILED", correlationId };
    }
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.mediaAsset.deleteMany({
        where: { id: asset.id, workspaceId: input.workspaceId },
      });

      // Remove the owning project once its last asset is gone so the upload
      // no longer appears in the app. Related rows cascade from Project.
      if (asset.projectId) {
        const remainingAssets = await tx.mediaAsset.count({
          where: {
            projectId: asset.projectId,
            workspaceId: input.workspaceId,
          },
        });
        if (remainingAssets === 0) {
          await tx.project.deleteMany({
            where: {
              id: asset.projectId,
              workspaceId: input.workspaceId,
            },
          });
        }
      }

      await tx.auditLog.create({
        data: {
          workspaceId: input.workspaceId,
          actorUserId: input.userId,
          action: "asset.deleted",
          targetType: "MediaAsset",
          targetId: asset.id,
          metadata: {
            projectId: asset.projectId,
            status: asset.status,
            mimeType: asset.mimeType,
            storageProvider: asset.storageProvider,
          },
        },
      });
    });
  } catch (error) {
    logEvent("error", "Asset delete failed", {
      correlationId,
      workspaceId: input.workspaceId,
      action: "assets.delete",
      assetId: asset.id,
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
    return { ok: false, code: "DELETE_FAILED", correlationId };
  }

  logEvent("info", "Asset deleted", {
    correlationId,
    workspaceId: input.workspaceId,
    userId: input.userId,
    action: "assets.delete",
    assetId: asset.id,
    projectId: asset.projectId,
    status: asset.status,
  });

  return {
    ok: true,
    data: { assetId: asset.id, projectId: asset.projectId },
  };
}
