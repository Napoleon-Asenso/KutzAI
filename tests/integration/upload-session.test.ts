import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  CloudflareStream,
  CloudflareStreamCopyRequest,
  CloudflareStreamDirectUploadRequest,
  CloudflareStreamDownloadRequest,
  CloudflareStreamTusUploadRequest,
  CloudflareStreamVideo,
} from "../../src/lib/providers/cloudflare-stream/cloudflare-stream";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type SessionModule = typeof import("../../src/server/services/upload-session-service");

interface FakeStream {
  stream: CloudflareStream;
  directUploadRequests: CloudflareStreamDirectUploadRequest[];
  copyRequests: CloudflareStreamCopyRequest[];
  tusUploadRequests: CloudflareStreamTusUploadRequest[];
  getVideoCalls: string[];
  deleted: string[];
  setVideo: (uid: string, video: CloudflareStreamVideo | null) => void;
}

function makeVideo(
  uid: string,
  overrides: Partial<CloudflareStreamVideo> = {}
): CloudflareStreamVideo {
  return {
    uid,
    durationSeconds: null,
    sizeBytes: null,
    statusState: "ready",
    errorReasonCode: null,
    errorReasonText: null,
    percentComplete: null,
    readyToStream: true,
    requireSignedURLs: true,
    customerCode: "testcustomer",
    creator: null,
    thumbnailUrl: null,
    previewUrl: "https://customer-testcustomer.cloudflarestream.com/preview",
    hlsUrl: "https://customer-testcustomer.cloudflarestream.com/manifest/video.m3u8",
    dashUrl: null,
    meta: {},
    uploadedAt: null,
    createdAt: null,
    ...overrides,
  };
}

function createFakeStream(): FakeStream {
  const directUploadRequests: CloudflareStreamDirectUploadRequest[] = [];
  const copyRequests: CloudflareStreamCopyRequest[] = [];
  const tusUploadRequests: CloudflareStreamTusUploadRequest[] = [];
  const getVideoCalls: string[] = [];
  const deleted: string[] = [];
  const videos = new Map<string, CloudflareStreamVideo | null>();
  let counter = 0;

  return {
    directUploadRequests,
    copyRequests,
    tusUploadRequests,
    getVideoCalls,
    deleted,
    setVideo: (uid, video) => {
      videos.set(uid, video);
    },
    stream: {
      async createDirectUpload(request) {
        directUploadRequests.push(request);
        counter += 1;
        const uid = `uid-${Date.now()}-${Math.random()
          .toString(16)
          .slice(2)}-${counter}`;
        return {
          uid,
          uploadURL: `https://upload.videodelivery.net/${uid}`,
        };
      },
      async copyVideoFromUrl(request) {
        copyRequests.push(request);
        counter += 1;
        const uid = `copy-${Date.now()}-${Math.random()
          .toString(16)
          .slice(2)}-${counter}`;
        const video = makeVideo(uid, {
          statusState: "downloading",
          readyToStream: false,
          meta: request.meta ?? {},
        });
        videos.set(uid, video);
        return video;
      },
      async createTusUpload(request) {
        tusUploadRequests.push(request);
        counter += 1;
        const uid = `tus-${Date.now()}-${Math.random()
          .toString(16)
          .slice(2)}-${counter}`;
        return {
          uid,
          tusUrl: `https://api.cloudflare.com/client/v4/accounts/test-account/stream/${uid}/tus`,
        };
      },
      async getVideo(uid) {
        getVideoCalls.push(uid);
        return videos.get(uid) ?? null;
      },
      async deleteVideo(uid) {
        deleted.push(uid);
        videos.delete(uid);
      },
      async createDownloadUrl(request: CloudflareStreamDownloadRequest) {
        return `https://customer-testcustomer.cloudflarestream.com/${request.uid}/downloads/default.mp4`;
      },
    },
  };
}

/**
 * Direct creator uploads provision a one-time Cloudflare Stream URL and only
 * persist lightweight metadata: workspace, user, title, type, status, duration,
 * and the Cloudflare uid. Media bytes go from the browser straight to Cloudflare.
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

    it("creates a pending asset with a one-time direct upload URL", async () => {
      const fake = createFakeStream();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "Episode 12.mp3",
          title: "Episode 12",
          mimeType: "audio/mpeg",
          sizeBytes: 2048,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assetIds.push(result.data.assetId);
      assert.ok(result.data.uid.startsWith("uid-"));
      assert.equal(
        result.data.uploadURL,
        `https://upload.videodelivery.net/${result.data.uid}`
      );
      assert.ok(
        new Date(result.data.expiresAt).getTime() > Date.now(),
        "upload URL must expire in the future"
      );

      assert.equal(fake.directUploadRequests.length, 1);
      const request = fake.directUploadRequests[0];
      assert.ok(request);
      assert.ok(request.maxDurationSeconds >= 1);
      assert.equal(request.expiry, result.data.expiresAt);
      assert.equal(request.creator, userIds[0]);
      assert.equal(request.requireSignedURLs, true);
      assert.equal(request.meta?.workspaceId, workspaceA);
      assert.equal(request.meta?.title, "Episode 12");
      assert.equal(request.meta?.uploadedById, userIds[0]);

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
      assert.equal(row.storageProvider, "cloudflare-stream");
      assert.equal(row.storageKey, result.data.uid);
      assert.equal(row.mimeType, "audio/mpeg");
      assert.equal(row.sizeBytes?.toString(), "2048");
      assert.ok(row.purgeAfter, "raw media must carry a purge deadline");
    });

    it("accepts video uploads through the same direct upload flow", async () => {
      const fake = createFakeStream();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "clip.mp4",
          mimeType: "video/mp4",
          sizeBytes: 4096,
        },
        { stream: fake.stream }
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
      assert.equal(row.storageProvider, "cloudflare-stream");
    });

    it("refuses a file over the plan upload limit without calling Cloudflare", async () => {
      const fake = createFakeStream();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "huge.wav",
          mimeType: "audio/wav",
          // Free allows 2 GiB; this is one byte more.
          sizeBytes: 2_147_483_649,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");
      assert.equal(fake.directUploadRequests.length, 0);
    });

    it("refuses an unsupported file type without calling Cloudflare", async () => {
      const fake = createFakeStream();
      const result = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "notes.txt",
          mimeType: "text/plain",
          sizeBytes: 1024,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UNSUPPORTED_FILE_TYPE");
      assert.equal(fake.directUploadRequests.length, 0);
    });

    it("refuses a project id outside the workspace", async () => {
      const fake = createFakeStream();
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
          { stream: fake.stream }
        );

        assert.equal(result.ok, false);
        if (result.ok) {
          return;
        }
        assert.equal(result.code, "PROJECT_NOT_FOUND");
        assert.equal(fake.directUploadRequests.length, 0);
      } finally {
        await prisma.project.delete({ where: { id: foreignProject.id } });
      }
    });

    it("saves lightweight metadata once Cloudflare Stream verifies the upload", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "verified.mp3",
          title: "Verified Episode",
          mimeType: "audio/mpeg",
          sizeBytes: 4096,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);

      fake.setVideo(
        created.data.uid,
        makeVideo(created.data.uid, {
          durationSeconds: 12.5,
          sizeBytes: 4096,
          meta: { title: "Verified Episode" },
        })
      );

      const completed = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );

      assert.equal(completed.ok, true);
      if (!completed.ok) {
        return;
      }

      assert.equal(completed.data.asset.status, "READY");
      assert.equal(completed.data.asset.sizeBytes, "4096");
      assert.equal(completed.data.asset.durationMs, 12_500);
      assert.equal(completed.data.uid, created.data.uid);
      assert.ok(completed.data.project);
      assert.equal(completed.data.project.title, "Verified Episode");
      assert.equal(completed.data.project.sourceType, "AUDIO");
      assert.equal(completed.data.project.sourcePlatform, "cloudflare-stream");
      assert.equal(completed.data.project.durationMs, 12_500);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: {
          status: true,
          sizeBytes: true,
          durationMs: true,
          projectId: true,
        },
      });
      assert.equal(stored.status, "READY");
      assert.equal(stored.sizeBytes?.toString(), "4096");
      assert.equal(stored.durationMs, 12_500);
      assert.equal(stored.projectId, completed.data.project.id);

      const project = await prisma.project.findUniqueOrThrow({
        where: { id: completed.data.project.id },
        select: { workspaceId: true, createdById: true },
      });
      assert.equal(project.workspaceId, workspaceA);
      assert.equal(project.createdById, userIds[0]);
    });

    it("cannot complete another workspace's asset", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "isolated.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(created.data.uid, makeVideo(created.data.uid));

      const stolen = await completeUpload(
        {
          workspaceId: workspaceB,
          userId: userIds[1] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );

      assert.equal(stolen.ok, false);
      if (stolen.ok) {
        return;
      }
      assert.equal(stolen.code, "UPLOAD_NOT_FOUND");
      assert.equal(fake.getVideoCalls.length, 0);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "PENDING");
    });

    it("refuses to complete when Cloudflare has no video record", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "missing.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(created.data.uid, null);

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_NOT_FOUND");
    });

    it("reports not ready while Cloudflare still awaits the browser upload", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "waiting.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 512,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(
        created.data.uid,
        makeVideo(created.data.uid, {
          statusState: "pendingupload",
          readyToStream: false,
        })
      );

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          uid: created.data.uid,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_NOT_READY");
    });

    it("marks the asset failed when Cloudflare rejects the file", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "audio-only.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 1024,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(
        created.data.uid,
        makeVideo(created.data.uid, {
          statusState: "error",
          readyToStream: false,
          errorReasonCode: "ERR_NON_VIDEO",
        })
      );

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UPLOAD_VERIFICATION_FAILED");

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "FAILED");
    });

    it("deletes an oversized video and marks the asset failed", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "oversized.mp4",
          mimeType: "video/mp4",
          sizeBytes: 1024,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(
        created.data.uid,
        makeVideo(created.data.uid, {
          durationSeconds: 30,
          sizeBytes: 2_147_483_649,
        })
      );

      const result = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "FILE_TOO_LARGE");
      assert.deepEqual(fake.deleted, [created.data.uid]);

      const stored = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: created.data.assetId },
        select: { status: true },
      });
      assert.equal(stored.status, "FAILED");
    });

    it("is idempotent when the asset is already ready", async () => {
      const fake = createFakeStream();
      const created = await createUploadSession(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          fileName: "repeat.mp3",
          mimeType: "audio/mpeg",
          sizeBytes: 777,
        },
        { stream: fake.stream }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }
      assetIds.push(created.data.assetId);
      fake.setVideo(
        created.data.uid,
        makeVideo(created.data.uid, {
          durationSeconds: 7,
          sizeBytes: 777,
        })
      );

      const first = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );
      assert.equal(first.ok, true);
      const callsAfterFirst = fake.getVideoCalls.length;

      const second = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userIds[0] as string,
          assetId: created.data.assetId,
        },
        { stream: fake.stream }
      );
      assert.equal(second.ok, true);
      assert.equal(fake.getVideoCalls.length, callsAfterFirst);
      if (!second.ok) {
        return;
      }
      assert.equal(second.data.asset.status, "READY");
      assert.equal(second.data.asset.sizeBytes, "777");
    });
  }
);
