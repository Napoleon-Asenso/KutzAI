"use server";

import { prisma } from "@/lib/db/prisma";
import { getR2Storage } from "@/lib/storage/r2-storage";
import { MediaStatus } from "@prisma/client";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getSessionContext } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/authz/workspace";

async function performDeleteAsset(formData: FormData): Promise<{ error?: string; success?: boolean }> {
  const correlationId = createCorrelationId();
  const assetId = formData.get("assetId") as string;

  const session = await getSessionContext();
  if (!session) {
    return { error: "Unauthorized" };
  }

  await requireWorkspaceRole([
    "OWNER",
    "ADMIN",
    "EDITOR",
  ]);

  // Find the asset inside the caller's workspace — fail closed on cross-workspace access.
  const asset = await prisma.mediaAsset.findFirst({
    where: {
      id: assetId,
      workspaceId: session.workspaceId,
    },
    select: {
      id: true,
      workspaceId: true,
      projectId: true,
      status: true,
      storageProvider: true,
      storageKey: true,
    },
  });

  if (!asset) {
    return { error: "Asset not found" };
  }

  // Only allow removing assets that are not yet usable — failed or pending.
  if (asset.status === MediaStatus.READY) {
    return { error: "Ready assets cannot be removed here." };
  }

  // Attempt to purge the R2 object if it exists. Best-effort.
  if (asset.storageProvider === "r2" && asset.storageKey) {
    try {
      const r2 = getR2Storage();
      await r2.deleteObject(asset.storageKey).catch(() => {
        // Object doesn't exist — nothing to purge.
      });
    } catch (error) {
      logEvent("error", "R2 client unavailable during asset delete", {
        correlationId,
        workspaceId: session.workspaceId,
        action: "assets.delete",
        assetId: asset.id,
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }

  // Delete the asset row.
  await prisma.mediaAsset.delete({
    where: {
      id: assetId,
      workspaceId: session.workspaceId,
    },
  });

  // If it was the only asset on its project, delete the project too.
  if (asset.projectId) {
    const siblingCount = await prisma.mediaAsset.count({
      where: {
        projectId: asset.projectId,
        workspaceId: session.workspaceId,
      },
    });
    if (siblingCount === 0) {
      await prisma.project.delete({
        where: {
          id: asset.projectId,
          workspaceId: session.workspaceId,
        },
      });
    }
  }

  logEvent("info", "Asset deleted", {
    correlationId,
    workspaceId: session.workspaceId,
    userId: session.userId,
    action: "assets.delete",
    assetId: asset.id,
    projectId: asset.projectId,
    status: asset.status,
  });

  return { success: true };
}

export async function deleteAssetAction(formData: FormData): Promise<void> {
  await performDeleteAsset(formData);
}
