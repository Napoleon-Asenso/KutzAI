import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type UploadServiceModule = typeof import("../../src/server/services/upload-asset-service");

/**
 * Uploaded media must be written down (so it appears in the app) and must be
 * bound to exactly one workspace. These tests use the real database because the
 * guarantee is enforced by the unique index on MediaAsset.storageKey.
 */
describe(
  "uploaded media registration",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let registerUploadedMedia: UploadServiceModule["registerUploadedMedia"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];
    const assetIds: string[] = [];

    let workspaceA = "";
    let workspaceB = "";

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ registerUploadedMedia } = await import(
        "../../src/server/services/upload-asset-service"
      ));

      for (const label of ["a", "b"]) {
        const user = await prisma.user.create({
          data: { email: `upload-it-${label}-${suffix}@example.test` },
          select: { id: true },
        });
        userIds.push(user.id);

        const workspace = await prisma.workspace.create({
          data: {
            name: `Upload Test ${label.toUpperCase()}`,
            slug: `upload-test-${label}-${suffix}`,
            ownerId: user.id,
          },
          select: { id: true },
        });
        workspaceIds.push(workspace.id);

        if (label === "a") {
          workspaceA = workspace.id;
        } else {
          workspaceB = workspace.id;
        }
      }
    });

    after(async () => {
      if (!prisma) {
        return;
      }
      if (assetIds.length > 0) {
        await prisma.mediaAsset.deleteMany({ where: { id: { in: assetIds } } });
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

    it("writes an asset row so the upload appears in the workspace", async () => {
      const result = await registerUploadedMedia({
        workspaceId: workspaceA,
        kind: "SOURCE_VIDEO",
        storageProvider: "youtube",
        storageKey: `youtube:video-${suffix}`,
        mimeType: "video/mp4",
        sizeBytes: 2048,
      });

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assetIds.push(result.asset.id);
      assert.equal(result.asset.workspaceId, workspaceA);
      assert.equal(result.asset.status, "READY");
      assert.equal(result.asset.storageProvider, "youtube");
      assert.equal(result.asset.sizeBytes, "2048");

      const listed = await prisma.mediaAsset.findMany({
        where: { workspaceId: workspaceA, status: { not: "PURGED" } },
        select: { id: true },
      });
      assert.equal(listed.length, 1);
      assert.equal(listed[0]?.id, result.asset.id);
    });

    it("keeps the asset out of another workspace's listing", async () => {
      const listed = await prisma.mediaAsset.findMany({
        where: { workspaceId: workspaceB },
        select: { id: true },
      });
      assert.equal(listed.length, 0);
    });

    it("refuses to attach one stored object to a second workspace", async () => {
      const storageKey = `youtube:duplicate-${suffix}`;

      const first = await registerUploadedMedia({
        workspaceId: workspaceA,
        kind: "SOURCE_VIDEO",
        storageProvider: "youtube",
        storageKey,
        mimeType: "video/mp4",
        sizeBytes: 4096,
      });
      assert.equal(first.ok, true);
      if (first.ok) {
        assetIds.push(first.asset.id);
      }

      const second = await registerUploadedMedia({
        workspaceId: workspaceB,
        kind: "SOURCE_VIDEO",
        storageProvider: "youtube",
        storageKey,
        mimeType: "video/mp4",
        sizeBytes: 4096,
      });

      assert.equal(second.ok, false);
      if (second.ok) {
        return;
      }
      assert.equal(second.code, "UPLOAD_ALREADY_LINKED");

      const rows = await prisma.mediaAsset.findMany({
        where: { storageKey },
        select: { workspaceId: true },
      });
      assert.equal(rows.length, 1);
      assert.equal(rows[0]?.workspaceId, workspaceA);
    });
  }
);
