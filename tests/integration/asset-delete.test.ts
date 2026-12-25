import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { WorkspaceRole } from "@prisma/client";
import type { R2Storage } from "../../src/lib/storage/r2-storage";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type DeleteModule = typeof import("../../src/server/services/asset-delete-service");
type FakeR2 = { r2: Pick<R2Storage, "deleteObject"> };

function createFakeR2(options?: { failDelete?: boolean }): FakeR2 & {
  deletedKeys: string[];
} {
  const deletedKeys: string[] = [];
  return {
    deletedKeys,
    r2: {
      async deleteObject(r2Key: string) {
        if (options?.failDelete) {
          throw new Error("R2 unavailable");
        }
        deletedKeys.push(r2Key);
      },
    } as unknown as Pick<R2Storage, "deleteObject">,
  };
}

describe(
  "asset deletion",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let deleteWorkspaceAsset: DeleteModule["deleteWorkspaceAsset"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];

    let ownerId = "";
    let otherUserId = "";
    let workspaceA = "";
    let workspaceB = "";

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ deleteWorkspaceAsset } = await import(
        "../../src/server/services/asset-delete-service"
      ));

      for (const label of ["a", "b"]) {
        const user = await prisma.user.create({
          data: { email: `asset-delete-${label}-${suffix}@example.test` },
          select: { id: true },
        });
        userIds.push(user.id);

        const workspace = await prisma.workspace.create({
          data: {
            name: `Asset Delete ${label.toUpperCase()}`,
            slug: `asset-delete-${label}-${suffix}`,
            ownerId: user.id,
          },
          select: { id: true },
        });
        workspaceIds.push(workspace.id);

        if (label === "a") {
          ownerId = user.id;
          workspaceA = workspace.id;
        } else {
          otherUserId = user.id;
          workspaceB = workspace.id;
        }
      }
    });

    after(async () => {
      if (!prisma) {
        return;
      }
      if (workspaceIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: workspaceIds } },
        });
      }
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      await prisma.$disconnect();
    });

    async function seedAsset(
      workspaceId: string,
      createdById: string,
      options?: { projectId?: string }
    ) {
      const projectId =
        options?.projectId ??
        (
          await prisma.project.create({
            data: {
              workspaceId,
              createdById,
              title: `Upload ${Math.random().toString(36).slice(2)}`,
              sourceType: "VIDEO",
            },
            select: { id: true },
          })
        ).id;

      const asset = await prisma.mediaAsset.create({
        data: {
          workspaceId,
          projectId,
          kind: "SOURCE_VIDEO",
          status: "READY",
          storageProvider: "r2",
          storageKey: `media/${workspaceId}/delete-test-${suffix}-${Math.random()
            .toString(36)
            .slice(2)}.mp4`,
          mimeType: "video/mp4",
          sizeBytes: BigInt(1024),
        },
        select: { id: true, storageKey: true },
      });

      return { id: asset.id, storageKey: asset.storageKey, projectId };
    }

    it("deletes the upload, its stored object, and its empty project", async () => {
      const asset = await seedAsset(workspaceA, ownerId);
      const fake = createFakeR2();

      const result = await deleteWorkspaceAsset(
        {
          workspaceId: workspaceA,
          userId: ownerId,
          role: WorkspaceRole.OWNER,
          assetId: asset.id,
        },
        fake
      );

      assert.equal(result.ok, true);
      assert.deepEqual(fake.deletedKeys, [asset.storageKey]);

      const [assetRow, projectRow, audit] = await Promise.all([
        prisma.mediaAsset.findUnique({
          where: { id: asset.id },
          select: { id: true },
        }),
        prisma.project.findUnique({
          where: { id: asset.projectId },
          select: { id: true },
        }),
        prisma.auditLog.findFirst({
          where: {
            workspaceId: workspaceA,
            action: "asset.deleted",
            targetId: asset.id,
          },
          select: { actorUserId: true, targetType: true },
        }),
      ]);

      assert.equal(assetRow, null);
      assert.equal(projectRow, null);
      assert.equal(audit?.actorUserId, ownerId);
      assert.equal(audit?.targetType, "MediaAsset");
    });

    it("keeps the project when another asset still belongs to it", async () => {
      const first = await seedAsset(workspaceA, ownerId);
      const second = await seedAsset(workspaceA, ownerId, {
        projectId: first.projectId,
      });
      const fake = createFakeR2();

      const result = await deleteWorkspaceAsset(
        {
          workspaceId: workspaceA,
          userId: ownerId,
          role: WorkspaceRole.OWNER,
          assetId: first.id,
        },
        fake
      );

      assert.equal(result.ok, true);
      assert.deepEqual(fake.deletedKeys, [first.storageKey]);

      const [projectRow, sibling] = await Promise.all([
        prisma.project.findUnique({
          where: { id: first.projectId },
          select: { id: true },
        }),
        prisma.mediaAsset.findUnique({
          where: { id: second.id },
          select: { id: true },
        }),
      ]);

      assert.ok(projectRow, "project should remain while another asset exists");
      assert.ok(sibling, "sibling asset should remain");
    });

    it("keeps database rows when storage deletion fails", async () => {
      const asset = await seedAsset(workspaceA, ownerId);
      const fake = createFakeR2({ failDelete: true });

      const result = await deleteWorkspaceAsset(
        {
          workspaceId: workspaceA,
          userId: ownerId,
          role: WorkspaceRole.OWNER,
          assetId: asset.id,
        },
        fake
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "STORAGE_DELETE_FAILED");

      const row = await prisma.mediaAsset.findUnique({
        where: { id: asset.id },
        select: { id: true },
      });
      assert.ok(row, "asset row must remain when storage deletion fails");
    });

    it("fails closed across workspaces without touching storage", async () => {
      const asset = await seedAsset(workspaceB, otherUserId);
      const fake = createFakeR2();

      const result = await deleteWorkspaceAsset(
        {
          workspaceId: workspaceA,
          userId: ownerId,
          role: WorkspaceRole.OWNER,
          assetId: asset.id,
        },
        fake
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "ASSET_NOT_FOUND");
      assert.equal(fake.deletedKeys.length, 0);

      const row = await prisma.mediaAsset.findUnique({
        where: { id: asset.id },
        select: { id: true },
      });
      assert.ok(row, "cross-workspace asset must remain");
    });

    it("blocks editors from deleting another member's upload", async () => {
      const project = await prisma.project.create({
        data: {
          workspaceId: workspaceA,
          createdById: otherUserId,
          title: "Another member's upload",
          sourceType: "VIDEO",
        },
        select: { id: true },
      });
      const asset = await prisma.mediaAsset.create({
        data: {
          workspaceId: workspaceA,
          projectId: project.id,
          kind: "SOURCE_VIDEO",
          status: "READY",
          storageProvider: "r2",
          storageKey: `media/${workspaceA}/delete-test-${suffix}-${Math.random()
            .toString(36)
            .slice(2)}.mp4`,
          mimeType: "video/mp4",
          sizeBytes: BigInt(1024),
        },
        select: { id: true, storageKey: true },
      });
      const fake = createFakeR2();

      const result = await deleteWorkspaceAsset(
        {
          workspaceId: workspaceA,
          userId: ownerId,
          role: WorkspaceRole.EDITOR,
          assetId: asset.id,
        },
        fake
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FORBIDDEN");
      assert.equal(fake.deletedKeys.length, 0);

      const row = await prisma.mediaAsset.findUnique({
        where: { id: asset.id },
        select: { id: true },
      });
      assert.ok(row, "protected asset must remain");
    });
  }
);
