"use server";

import { WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { deleteWorkspaceAsset } from "@/server/services/asset-delete-service";

async function performDeleteAsset(
  formData: FormData
): Promise<{ error?: string; success?: boolean }> {
  const assetIdValue = formData.get("assetId");
  const assetId = typeof assetIdValue === "string" ? assetIdValue : "";

  if (!assetId) {
    return { error: "Missing asset id." };
  }

  let session;
  try {
    session = await requireWorkspaceRole([
      WorkspaceRole.OWNER,
      WorkspaceRole.ADMIN,
      WorkspaceRole.EDITOR,
    ]);
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return { error: error.message };
    }
    throw error;
  }

  const result = await deleteWorkspaceAsset({
    workspaceId: session.workspaceId,
    userId: session.userId,
    role: session.role,
    assetId,
  });

  if (!result.ok) {
    switch (result.code) {
      case "ASSET_NOT_FOUND":
        return { error: "Asset not found." };
      case "FORBIDDEN":
        return { error: "Editors can only delete their own uploads." };
      case "STORAGE_DELETE_FAILED":
        return {
          error: "Could not delete the stored file. Try again in a moment.",
        };
      default:
        return { error: "Could not delete the upload. Try again in a moment." };
    }
  }

  return { success: true };
}

export async function deleteAssetAction(
  formData: FormData
): Promise<{ error?: string; success?: boolean }> {
  return performDeleteAsset(formData);
}
