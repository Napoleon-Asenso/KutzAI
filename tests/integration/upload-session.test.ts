import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { R2Storage } from "../../src/lib/storage/r2-storage";
import type { HeadObjectResult } from "../../src/lib/storage/r2-storage";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type SessionModule = typeof import("../../src/server/services/upload-session-service");

interface FakeR2 {
  r2: R2Storage;
  presignedPutUrls: Array<{ r2Key: string; contentType: string; expiresInSeconds: number }>;
  headObjectCalls: string[];
  objects: Map<string, { contentLength: number; contentType: string; eTag: string }>;
  setObject: (
    r2Key: string,
    contentLength: number,
    contentType?: string,
    eTag?: string
  ) => void;
}

function createFakeR2(): FakeR2 {
  const presignedPutUrls: FakeR2["presignedPutUrls"] = [];
  const headObjectCalls: FakeR2["headObjectCalls"] = [];
  const objects = new Map<string, {
    contentLength: number;
    contentType: string;
    eTag: string;
  }>();
  let counter = 0;

  return {
    presignedPutUrls,
    headObjectCalls,
    objects,
    setObject: (r2Key, contentLength, contentType = "application/octet-stream", eTag = `"etag-${counter}"`) => {
      objects.set(r2Key, { contentLength, contentType, eTag });
    },
    r2: {
      async getPresignedPutUrl(r2Key: string, contentType: string, expiresInSeconds: number) {
        presignedPutUrls.push({ r2Key, contentType, expiresInSeconds });
        counter += 1;
        return {
          uploadUrl: `https://r2.example.com/${r2Key}`,
          r2Key,
          expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
        };
      },
      async headObject(r2Key: string): Promise<HeadObjectResult> {
        headObjectCalls.push(r2Key);
        const obj = objects.get(r2Key);
        if (!obj) {
          const err: any = new Error("Not Found");
          err.name = "NotFound";
          err.$metadata = { statusCode: 404 };
          throw err;
        }
        return {
          contentLength: obj.contentLength,
          contentType: obj.contentType,
          lastModified: new Date(),
          eTag: obj.eTag,
        };
      },
    } as unknown as R2Storage,
  };
}

describe(
  "upload sessions",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let createUploadSession: SessionModule["createUploadSession"];
    let createRetryUploadSession: SessionModule["createRetryUploadSession"];
    let completeUpload: SessionModule["completeUpload"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];
    const assetIds: string[] = [];

    let workspaceA = "";
    let workspaceB = "";

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ createUploadSession, createRetryUploadSession, completeUpload } = await import(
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

    it("creates a pending asset with a one-time presigned PUT URL", async () => {
      const fake = createFakeR2();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "Episode 12.mp3",
          title: "Episode 12",
          mimeType: "audio/mpeg",
          sizeBytes: 2048,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assetIds.push(result.data.assetId);
      assert.ok(result.data.uid.startsWith("media/"));
      assert.ok(
        result.data.uploadURL.startsWith("https://r2.example.com/"),
        "uploadURL must be an R2 presigned PUT URL"
      );
      assert.ok(
        new Date(result.data.expiresAt).getTime() > Date.now(),
        "upload URL must expire in the future"
      );

      assert.equal(fake.presignedPutUrls.length, 1);
      const request = fake.presignedPutUrls[0];
      assert.ok(request);
      assert.equal(request.contentType, "audio/mpeg");
      assert.equal(request.expiresInSeconds, 15 * 60);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: result.data.assetId },
        select: {
          workspaceId: true,
          status: true,
          kind: true,
          storageProvider: true,
          storageKey: true,
          mimeType: true,
          sizeBytes: true,
          purgeAfter: true,
        },
      });

      assert.equal(row.workspaceId, workspaceA);
      assert.equal(row.status, "PENDING");
      assert.equal(row.kind, "SOURCE_AUDIO");
      assert.equal(row.storageProvider, "r2");
      assert.equal(row.storageKey, result.data.uid);
      assert.equal(row.mimeType, "audio/mpeg");
      assert.equal(row.sizeBytes?.toString(), "2048");
      assert.ok(row.purgeAfter, "raw media must carry a purge deadline");
    });

    it("accepts video uploads through the same presigned PUT flow", async () => {
      const fake = createFakeR2();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "clip.mp4",
          mimeType: "video/mp4",
          sizeBytes: 4096,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }
      assetIds.push(result.data.assetId);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: result.data.assetId },
        select: { kind: true, storageProvider: true },
      });
      assert.equal(row.kind, "SOURCE_VIDEO");
      assert.equal(row.storageProvider, "r2");
    });

    it("refuses a file over the plan upload limit without calling R2", async () => {
      const fake = createFakeR2();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "huge.wav",
          mimeType: "audio/wav",
          // Free allows 2 GiB; this is one byte more.
          sizeBytes: 2_147_483_649,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");
      assert.equal(fake.presignedPutUrls.length, 0);
    });

    it("refuses an unsupported file type without calling R2", async () => {
      const fake = createFakeR2();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "notes.txt",
          mimeType: "text/plain",
          sizeBytes: 1024,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UNSUPPORTED_FILE_TYPE");
      assert.equal(fake.presignedPutUrls.length, 0);
    });

    it("refuses a project id outside the workspace", async () => {
      const fake = createFakeR2();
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
            userId: userIds[0] as string,
            projectId: foreignProject.id,
            fileName: "episode.mp3",
            mimeType: "audio/mpeg",
            sizeBytes: 1024,
          },
          { r2: fake.r2 }
        );

        assert.equal(result.ok, false);
        if (result.ok) {
          return;
        }
        assert.equal(result.code, "PROJECT_NOT_FOUND");
        assert.equal(fake.presignedPutUrls.length, 0);
      } finally {
        await prisma.project.delete({ where: { id: foreignProject.id } });
      }
    });

    it("saves lightweight metadata once R2 verifies the upload", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "verified.mp3",
          title: "Verified Episode",
          mimeType: "audio/mpeg",
          sizeBytes: 4096,
        },
        { r2: fake.r2 }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setObject(created.data.uid, 4096, "audio/mpeg");

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assert.equal(fake.headObjectCalls.length, 1);
      assert.equal(fake.headObjectCalls[0], created.data.uid);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true, sizeBytes: true },
      });
      assert.equal(stored.status, "READY");
      assert.equal(stored.sizeBytes?.toString(), "4096");
    });

    it("cannot complete another workspace's asset", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "isolated.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { r2: fake.r2 }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setObject(created.data.uid, 512, "audio/mpeg");

      const result = await completeUpload(
        {
          workspaceId: workspaceB,
          userId: userIds[1] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_NOT_FOUND");
    });

    it("refuses to complete when R2 object is not found", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "missing.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { r2: fake.r2 }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      // Do NOT setObject - simulate object not yet uploaded to R2

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_NOT_FOUND");

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "PENDING");
    });

    it("rejects an oversized file after R2 size verification", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "oversized.mp4",
          mimeType: "video/mp4",
          sizeBytes: 1024,
        },
        { r2: fake.r2 }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      // R2 reports actual size larger than plan limit (2 GiB)
      fake.setObject(created.data.uid, 2_147_483_649, "video/mp4");

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "FAILED");
    });

    it("is idempotent when the asset is already ready", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "repeat.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 777,
        },
        { r2: fake.r2 }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setObject(created.data.uid, 777, "audio/mpeg");

      const first = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );
      assert.equal(first.ok, true);
      const callsAfterFirst = fake.headObjectCalls.length;

      const second = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );
      assert.equal(second.ok, true);
      assert.equal(fake.headObjectCalls.length, callsAfterFirst);
      if (!second.ok) {
        return;
      }
      assert.equal(second.data.asset.status, "READY");
      assert.equal(second.data.asset.sizeBytes, "777");
    });

    it("reissues a presigned PUT URL when retrying a pending upload", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "retry.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 1024,
        },
        { r2: fake.r2 }
      );
      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      const retried = await createRetryUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
          fileName: "retry.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 2048,
        },
        { r2: fake.r2 }
      );

      assert.equal(retried.ok, true);
      if (!retried.ok) {
        return;
      }
      assert.equal(retried.data.assetId, created.data.assetId);
      assert.equal(retried.data.uid, created.data.uid);
      assert.equal(fake.presignedPutUrls.length, 2);

      const row = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true, sizeBytes: true },
      });
      assert.equal(row.status, "PENDING");
      assert.equal(row.sizeBytes?.toString(), "2048");
    });

    it("refuses to retry an upload that is already ready", async () => {
      const fake = createFakeR2();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "ready.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 555,
        },
        { r2: fake.r2 }
      );
      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setObject(created.data.uid, 555, "audio/mpeg");

      const completed = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { r2: fake.r2 }
      );
      assert.equal(completed.ok, true);
      const presignsAfterComplete = fake.presignedPutUrls.length;

      const retried = await createRetryUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
          fileName: "ready.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 555,
        },
        { r2: fake.r2 }
      );

      assert.equal(retried.ok, false);
      if (retried.ok) {
        return;
      }
      assert.equal(retried.code, "UPLOAD_ALREADY_COMPLETED");
      assert.equal(fake.presignedPutUrls.length, presignsAfterComplete);
    });
  }
);
