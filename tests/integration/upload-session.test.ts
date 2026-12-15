import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  ObjectStorage,
  PresignedUploadRequest,
  StoredObject,
} from "../../src/lib/providers/object-storage/object-storage";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type SessionModule = typeof import("../../src/server/services/upload-session-service");

interface FakeStorage {
  storage: ObjectStorage;
  deleted: string[];
  setObject: (object: StoredObject | null) => void;
  presignCalls: PresignedUploadRequest[];
}

function createFakeStorage(): FakeStorage {
  const deleted: string[] = [];
  const presignCalls: PresignedUploadRequest[] = [];
  let stored: StoredObject | null = null;

  return {
    deleted,
    presignCalls,
    setObject: (object) => {
      stored = object;
    },
    storage: {
      async createPresignedUpload(request) {
        presignCalls.push(request);
        return {
          url: `https://storage.test/${request.key}?signature=test`,
          method: "PUT",
          headers: { "Content-Type": request.contentType },
          expiresAt: new Date(Date.now() + request.expiresInSeconds * 1000),
        };
      },
      async createSignedDownloadUrl(request) {
        return `https://storage.test/${request.key}?signature=test`;
      },
      async statObject() {
        return stored;
      },
      async deleteObject(key) {
        deleted.push(key);
      },
    },
  };
}

/**
 * Upload sessions must create a tenant-scoped pending row, then only mark it
 * READY after the stored object passes verification.
 */
describe(
  "upload sessions",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let createUploadSession: SessionModule["createUploadSession"];
    let completeUpload: SessionModule["completeUpload"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];
    const assetIds: string[] = [];

    let workspaceA = "";
    let workspaceB = "";

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ createUploadSession, completeUpload } = await import(
        "../../src/server/services/upload-session-service"
      ));

      for (const label of ["a", "b"]) {
        const user = await prisma.user.create({
          data: { email: `upload-session-${label}-${suffix}@example.test` },
          select: { id: true },
        });
        userIds.push(user.id);

        const workspace = await prisma.workspace.create({
          data: {
            name: `Upload Session ${label.toUpperCase()}`,
            slug: `upload-session-${label}-${suffix}`,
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
        await prisma.workspace.deleteMany({ where: { id: { in: workspaceIds } } });
      }
      if (userIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      }
      await prisma.$disconnect();
    });

    it("creates a pending asset scoped to the workspace", async () => {
      const fake = createFakeStorage();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "Episode 12.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 2048,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assetIds.push(result.data.assetId);
      assert.equal(result.data.method, "PUT");
      assert.equal(result.data.headers["Content-Type"], "audio/mpeg");
      assert.ok(result.data.uploadUrl.startsWith("https://storage.test/"));

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: result.data.assetId },
        select: {
          workspaceId: true,
          status: true,
          kind: true,
          storageKey: true,
          mimeType: true,
          sizeBytes: true,
          purgeAfter: true,
        },
      });

      assert.equal(row.workspaceId, workspaceA);
      assert.equal(row.status, "PENDING");
      assert.equal(row.kind, "SOURCE_AUDIO");
      assert.equal(row.mimeType, "audio/mpeg");
      assert.equal(row.sizeBytes?.toString(), "2048");
      assert.ok(row.storageKey.startsWith(`raw/${workspaceA}/`));
      assert.ok(row.purgeAfter, "raw media must carry a purge deadline");
    });

    it("refuses a file over the plan upload limit", async () => {
      const fake = createFakeStorage();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "huge.wav",
          mimeType: "audio/wav",
          // Free allows 2 GiB; this is one byte more.
          sizeBytes: 2_147_483_649,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");
      assert.equal(fake.presignCalls.length, 0);
    });

    it("refuses a non-audio file type", async () => {
      const fake = createFakeStorage();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "movie.mp4",
          mimeType: "video/mp4",
          sizeBytes: 1024,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UNSUPPORTED_FILE_TYPE");
      assert.equal(fake.presignCalls.length, 0);
    });

    it("refuses a project id outside the workspace", async () => {
      const fake = createFakeStorage();
      const foreignProject = await prisma.project.create({
        data: {
          workspaceId: workspaceB,
          createdById: userIds[1] as string,
          title: "Foreign project",
          sourceType: "AUDIO",
        },
        select: { id: true },
      });

      try {
        const result = await createUploadSession(
          {
            workspaceId: workspaceA,
            projectId: foreignProject.id,
            fileName: "episode.mp3",
            mimeType: "audio/mpeg",
            sizeBytes: 1024,
          },
          { storage: fake.storage }
        );

        assert.equal(result.ok, false);
        if (result.ok) {
          return;
        }
        assert.equal(result.code, "PROJECT_NOT_FOUND");
        assert.equal(fake.presignCalls.length, 0);
      } finally {
        await prisma.project.delete({ where: { id: foreignProject.id } });
      }
    });

    it("marks the asset ready only after the stored object verifies", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "verified.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 4096,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { storageKey: true },
      });

      fake.setObject({
        key: row.storageKey,
        sizeBytes: 4096,
        contentType: "audio/mpeg",
        etag: "abc123",
      });

      const completed = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );

      assert.equal(completed.ok, true);
      if (!completed.ok) {
        return;
      }

      assert.equal(completed.data.asset.status, "READY");
      assert.equal(completed.data.asset.sizeBytes, "4096");

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true, sizeBytes: true, checksum: true },
      });
      assert.equal(stored.status, "READY");
      assert.equal(stored.sizeBytes?.toString(), "4096");
      assert.equal(stored.checksum, "abc123");
    });

    it("cannot complete another workspace's asset", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "isolated.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const stolen = await completeUpload(
        {
          workspaceId: workspaceB,
          userId: userIds[1] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );

      assert.equal(stolen.ok, false);
      if (stolen.ok) {
        return;
      }
      assert.equal(stolen.code, "UPLOAD_NOT_FOUND");

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "PENDING");
    });

    it("refuses to complete when no object was stored", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "missing.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      fake.setObject(null);
      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_NOT_FOUND");
    });

    it("deletes an object that exceeds the plan limit and marks the asset failed", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "oversized.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 1024,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { storageKey: true },
      });

      // The client declared 1 KiB but stored more than the Free plan allows.
      fake.setObject({
        key: row.storageKey,
        sizeBytes: 2_147_483_649,
        contentType: "audio/mpeg",
        etag: "oversized",
      });

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");
      assert.deepEqual(fake.deleted, [row.storageKey]);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "FAILED");
    });

    it("rejects an object whose content type does not match", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "mismatch.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 1024,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { storageKey: true },
      });

      fake.setObject({
        key: row.storageKey,
        sizeBytes: 1024,
        contentType: "video/mp4",
        etag: "wrong-type",
      });

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_VERIFICATION_FAILED");
    });

    it("is idempotent when the asset is already ready", async () => {
      const fake = createFakeStorage();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          fileName: "repeat.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 777,
        },
        { storage: fake.storage }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { storageKey: true },
      });
      fake.setObject({
        key: row.storageKey,
        sizeBytes: 777,
        contentType: "audio/mpeg",
        etag: "etag-1",
      });

      const first = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );
      assert.equal(first.ok, true);

      const second = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { storage: fake.storage }
      );
      assert.equal(second.ok, true);
      if (!second.ok) {
        return;
      }
      assert.equal(second.data.asset.status, "READY");
      assert.equal(second.data.asset.sizeBytes, "777");
    });
  }
);
