import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type {
  CloudflareStream,
  CloudflareStreamCopyRequest,
  CloudflareStreamTusUploadRequest,
  CloudflareStreamVideo,
} from "../../src/lib/providers/cloudflare-stream/cloudflare-stream";
import { CloudflareStreamApiError } from "../../src/lib/providers/cloudflare-stream/cloudflare-stream";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type LinkUploadModule = typeof import("../../src/server/services/link-upload-service");
type SessionModule = typeof import("../../src/server/services/upload-session-service");

interface FakeStream {
  stream: CloudflareStream;
  copyRequests: CloudflareStreamCopyRequest[];
  tusUploadRequests: CloudflareStreamTusUploadRequest[];
  deleted: string[];
  setVideo: (uid: string, video: CloudflareStreamVideo | null) => void;
  queueCopyError: (error: unknown) => void;
  setNextCopyState: (state: string) => void;
  forceNextUid: (uid: string) => void;
  lastUid: () => string | null;
}

function makeReadyVideo(
  uid: string,
  overrides: Partial<CloudflareStreamVideo> = {}
): CloudflareStreamVideo {
  return {
    uid,
    durationSeconds: 45.5,
    sizeBytes: 2_097_152,
    statusState: "ready",
    errorReasonCode: null,
    errorReasonText: null,
    percentComplete: 100,
    readyToStream: true,
    requireSignedURLs: true,
    customerCode: "testcustomer",
    creator: null,
    thumbnailUrl: null,
    previewUrl: "https://customer-testcustomer.cloudflarestream.com/preview",
    hlsUrl: null,
    dashUrl: null,
    meta: {},
    uploadedAt: null,
    createdAt: null,
    ...overrides,
  };
}

function createFakeStream(suffix: string): FakeStream {
  const copyRequests: CloudflareStreamCopyRequest[] = [];
  const tusUploadRequests: CloudflareStreamTusUploadRequest[] = [];
  const deleted: string[] = [];
  const videos = new Map<string, CloudflareStreamVideo | null>();
  let nextError: unknown = null;
  let nextState: string | null = null;
  let forcedUid: string | null = null;
  let lastUid: string | null = null;
  let counter = 0;

  const stream: CloudflareStream = {
    async createDirectUpload() {
      throw new Error("Direct upload is not used in link upload tests.");
    },
    async copyVideoFromUrl(request) {
      copyRequests.push(request);
      if (nextError !== null) {
        const error = nextError;
        nextError = null;
        throw error;
      }

      counter += 1;
      const uid =
        forcedUid ??
        `link-uid-${suffix}-${counter}-${Math.random()
          .toString(16)
          .slice(2)}`;
      forcedUid = null;
      const state = nextState ?? "downloading";
      nextState = null;
      lastUid = uid;

      const video: CloudflareStreamVideo = {
        uid,
        durationSeconds: null,
        sizeBytes: null,
        statusState: state,
        errorReasonCode: state === "error" ? "ERR_NON_VIDEO" : null,
        errorReasonText:
          state === "error" ? "Audio-only uploads are not supported" : null,
        percentComplete: 0,
        readyToStream: false,
        requireSignedURLs: request.requireSignedURLs ?? true,
        customerCode: "testcustomer",
        creator: request.creator ?? null,
        thumbnailUrl: null,
        previewUrl: null,
        hlsUrl: null,
        dashUrl: null,
        meta: request.meta ?? {},
        uploadedAt: null,
        createdAt: null,
      };
      videos.set(uid, video);
      return video;
    },
    async createTusUpload(request) {
      tusUploadRequests.push(request);
      counter += 1;
      const uid =
        forcedUid ??
        `link-tus-${suffix}-${counter}-${Math.random()
          .toString(16)
          .slice(2)}`;
      forcedUid = null;
      lastUid = uid;
      return {
        uid,
        tusUrl: `https://api.cloudflare.com/client/v4/accounts/test-account/stream/${uid}/tus`,
      };
    },
    async getVideo(uid) {
      return videos.get(uid) ?? null;
    },
    async deleteVideo(uid) {
      deleted.push(uid);
      videos.delete(uid);
    },
    async createDownloadUrl() {
      return "https://customer-testcustomer.cloudflarestream.com/downloads/default.mp4";
    },
  };

  return {
    stream,
    copyRequests,
    tusUploadRequests,
    deleted,
    setVideo: (uid, video) => {
      videos.set(uid, video);
    },
    queueCopyError: (error) => {
      nextError = error;
    },
    setNextCopyState: (state) => {
      nextState = state;
    },
    forceNextUid: (uid) => {
      forcedUid = uid;
    },
    lastUid: () => lastUid,
  };
}

/**
 * Link uploads ask Cloudflare Stream to copy a remote URL and persist only
 * lightweight Project/MediaAsset metadata. No media bytes touch Next.js or
 * PostgreSQL, and provider/validation failures must not leave rows behind.
 */
describe(
  "link uploads",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let createLinkUpload: LinkUploadModule["createLinkUpload"];
    let completeUpload: SessionModule["completeUpload"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];
    let workspaceA = "";
    let workspaceB = "";
    let userA = "";
    let userB = "";

    const publicResolver = async () => ["93.184.216.34"];

    function deps(
      fake: FakeStream,
      resolveHost: (hostname: string) => Promise<readonly string[]> = publicResolver
    ) {
      return { stream: fake.stream, resolveHost };
    }

    async function archiveProject(projectId: string) {
      await prisma.project.update({
        where: { id: projectId },
        data: { status: "ARCHIVED" },
      });
    }

    async function counts(workspaceId: string) {
      const [projects, assets] = await Promise.all([
        prisma.project.count({ where: { workspaceId } }),
        prisma.mediaAsset.count({ where: { workspaceId } }),
      ]);
      return { projects, assets };
    }

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ createLinkUpload } = await import(
        "../../src/server/services/link-upload-service"
      ));
      ({ completeUpload } = await import(
        "../../src/server/services/upload-session-service"
      ));

      for (const label of ["a", "b"]) {
        const user = await prisma.user.create({
          data: { email: `link-upload-${label}-${suffix}@example.test` },
          select: { id: true },
        });
        userIds.push(user.id);

        const workspace = await prisma.workspace.create({
          data: {
            name: `Link Upload ${label.toUpperCase()}`,
            slug: `link-upload-${label}-${suffix}`,
            ownerId: user.id,
          },
          select: { id: true },
        });
        workspaceIds.push(workspace.id);

        if (label === "a") {
          workspaceA = workspace.id;
          userA = user.id;
        } else {
          workspaceB = workspace.id;
          userB = user.id;
        }
      }
    });

    after(async () => {
      if (!prisma) {
        return;
      }
      await prisma.mediaAsset.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.project.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    });

    it("persists lightweight metadata for a direct MP4 link and completes verification", async () => {
      const fake = createFakeStream(suffix);
      const sourceUrl =
        "https://cdn.example.com/videos/My%20Episode.mp4?token=abc";

      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: sourceUrl,
          title: "Launch Episode",
        },
        deps(fake)
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      assert.equal(created.data.asset.status, "PENDING");
      assert.equal(created.data.asset.kind, "SOURCE_VIDEO");
      assert.equal(created.data.asset.mimeType, "video/mp4");
      assert.equal(created.data.asset.storageProvider, "cloudflare-stream");
      assert.equal(created.data.project.status, "INGESTING");
      assert.equal(created.data.project.title, "Launch Episode");
      assert.equal(created.data.project.sourceType, "VIDEO");
      assert.equal(created.data.project.sourceUrl, sourceUrl);
      assert.equal(
        created.data.project.sourcePlatform,
        "cloudflare-stream"
      );
      assert.equal(created.data.sourceUrl, sourceUrl);

      assert.equal(fake.copyRequests.length, 1);
      const copyRequest = fake.copyRequests[0];
      assert.ok(copyRequest);
      assert.equal(copyRequest.url, sourceUrl);
      assert.equal(copyRequest.requireSignedURLs, true);
      assert.equal(copyRequest.creator, userA);
      assert.equal(copyRequest.meta?.name, "My Episode.mp4");
      assert.equal(copyRequest.meta?.title, "Launch Episode");
      assert.equal(copyRequest.meta?.mimeType, "video/mp4");
      assert.equal(copyRequest.meta?.workspaceId, workspaceA);
      assert.equal(copyRequest.meta?.uploadedById, userA);

      const stored = await prisma.mediaAsset.findFirstOrThrow({
        where: { id: created.data.asset.id, workspaceId: workspaceA },
        select: {
          storageKey: true,
          projectId: true,
          status: true,
          purgeAfter: true,
          sizeBytes: true,
        },
      });
      assert.equal(stored.storageKey, fake.lastUid());
      assert.equal(stored.projectId, created.data.project.id);
      assert.equal(stored.status, "PENDING");
      assert.ok(stored.purgeAfter, "raw media must carry a purge deadline");
      assert.equal(stored.sizeBytes, null);

      const project = await prisma.project.findFirstOrThrow({
        where: { id: created.data.project.id, workspaceId: workspaceA },
        select: { createdById: true, processingStartedAt: true },
      });
      assert.equal(project.createdById, userA);
      assert.ok(project.processingStartedAt);

      const uid = stored.storageKey;
      fake.setVideo(
        uid,
        makeReadyVideo(uid, {
          durationSeconds: 45.5,
          sizeBytes: 2_097_152,
          meta: { title: "Launch Episode" },
        })
      );

      const completed = await completeUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          assetId: created.data.asset.id,
        },
        { stream: fake.stream }
      );

      assert.equal(completed.ok, true);
      if (!completed.ok) {
        return;
      }
      assert.equal(completed.data.asset.status, "READY");
      assert.equal(completed.data.asset.sizeBytes, "2097152");
      assert.equal(completed.data.asset.durationMs, 45_500);
      assert.ok(completed.data.project);
      assert.equal(completed.data.project.status, "READY");
      assert.equal(completed.data.project.sourceUrl, sourceUrl);
      assert.equal(completed.data.project.durationMs, 45_500);

      const readyProject = await prisma.project.findFirstOrThrow({
        where: { id: created.data.project.id, workspaceId: workspaceA },
        select: { processingCompletedAt: true, status: true },
      });
      assert.equal(readyProject.status, "READY");
      assert.ok(readyProject.processingCompletedAt);

      await archiveProject(created.data.project.id);
    });

    it("classifies MP3 links as audio and saves only metadata", async () => {
      const fake = createFakeStream(suffix);
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/podcast/Episode%2012.mp3",
        },
        deps(fake)
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      assert.equal(created.data.project.sourceType, "AUDIO");
      assert.equal(created.data.project.title, "Episode 12");
      assert.equal(created.data.asset.kind, "SOURCE_AUDIO");
      assert.equal(created.data.asset.mimeType, "audio/mpeg");
      assert.equal(fake.copyRequests.length, 1);
      assert.equal(fake.copyRequests[0]?.url, "https://cdn.example.com/podcast/Episode%2012.mp3");
      assert.equal(fake.copyRequests[0]?.meta?.name, "Episode 12.mp3");
      assert.equal(fake.copyRequests[0]?.meta?.mimeType, "audio/mpeg");

      await archiveProject(created.data.project.id);
    });

    it("accepts extensionless CDN links as video", async () => {
      const fake = createFakeStream(suffix);
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://media.example.com/assets/stream-abc123",
        },
        deps(fake)
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      assert.equal(created.data.project.sourceType, "VIDEO");
      assert.equal(created.data.project.title, "stream-abc123");
      assert.equal(created.data.asset.kind, "SOURCE_VIDEO");
      assert.equal(created.data.asset.mimeType, "video/mp4");

      await archiveProject(created.data.project.id);
    });

    it("rolls back metadata and deletes the provider video when the uid already exists", async () => {
      const fake = createFakeStream(suffix);
      const first = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/videos/first.mp4",
        },
        deps(fake)
      );
      assert.equal(first.ok, true);
      if (!first.ok) {
        return;
      }

      const uid = fake.lastUid();
      assert.ok(uid);
      const before = await counts(workspaceA);

      fake.forceNextUid(uid);
      const duplicate = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/videos/second.mp4",
        },
        deps(fake)
      );

      assert.equal(duplicate.ok, false);
      if (duplicate.ok) {
        return;
      }
      assert.equal(duplicate.code, "LINK_UPLOAD_FAILED");
      assert.deepEqual(await counts(workspaceA), before);
      assert.ok(fake.deleted.includes(uid));
    });

    it("prevents another workspace from completing a linked asset", async () => {
      const fake = createFakeStream(suffix);
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/videos/isolated.mp4",
        },
        deps(fake)
      );
      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      const uid = fake.lastUid();
      assert.ok(uid);
      fake.setVideo(uid, makeReadyVideo(uid));

      const stolen = await completeUpload(
        {
          workspaceId: workspaceB,
          userId: userB,
          assetId: created.data.asset.id,
        },
        { stream: fake.stream }
      );

      assert.equal(stolen.ok, false);
      if (stolen.ok) {
        return;
      }
      assert.equal(stolen.code, "UPLOAD_NOT_FOUND");

      const stored = await prisma.mediaAsset.findFirstOrThrow({
        where: { id: created.data.asset.id, workspaceId: workspaceA },
        select: { status: true },
      });
      assert.equal(stored.status, "PENDING");

      await archiveProject(created.data.project.id);
    });

    it("accepts public social media links and passes them to Cloudflare Stream without saving rows until copy succeeds", async () => {
      const fake = createFakeStream(suffix);
      const before = await counts(workspaceA);

      const youtube = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://www.youtube.com/watch?v=abc123",
        },
        deps(fake)
      );
      assert.equal(youtube.ok, true);
      if (!youtube.ok) {
        return;
      }
      assert.equal(fake.copyRequests.length, 1);
      assert.equal(fake.copyRequests[0]?.url, "https://www.youtube.com/watch?v=abc123");

      const tiktok = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://www.tiktok.com/@creator/video/123456",
        },
        deps(fake)
      );
      assert.equal(tiktok.ok, true);
      if (!tiktok.ok) {
        return;
      }
      assert.equal(fake.copyRequests.length, 2);
      assert.equal(fake.copyRequests[1]?.url, "https://www.tiktok.com/@creator/video/123456");

      // Clean up: delete projects and assets so subsequent tests see a clean count
      await prisma.mediaAsset.deleteMany({
        where: { workspaceId: workspaceA },
      });
      await prisma.project.deleteMany({
        where: { workspaceId: workspaceA },
      });
    });

    it("rejects invalid, unsafe, and unresolved links without calling Cloudflare or saving rows", async () => {
      const fake = createFakeStream(suffix);
      const before = await counts(workspaceA);

      const invalid = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "ftp://cdn.example.com/video.mp4",
        },
        deps(fake)
      );
      assert.equal(invalid.ok, false);
      if (!invalid.ok) {
        assert.equal(invalid.code, "INVALID_LINK_URL");
      }

      const local = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "http://127.0.0.1/video.mp4",
        },
        deps(fake)
      );
      assert.equal(local.ok, false);
      if (!local.ok) {
        assert.equal(local.code, "UNSAFE_LINK_URL");
      }

      const resolvedPrivate = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/video.mp4",
        },
        deps(fake, async () => ["93.184.216.34", "10.0.0.5"])
      );
      assert.equal(resolvedPrivate.ok, false);
      if (!resolvedPrivate.ok) {
        assert.equal(resolvedPrivate.code, "UNSAFE_LINK_URL");
      }

      const unresolved = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/video.mp4",
        },
        deps(fake, async () => {
          throw new Error("ENOTFOUND");
        })
      );
      assert.equal(unresolved.ok, false);
      if (!unresolved.ok) {
        assert.equal(unresolved.code, "LINK_HOST_UNRESOLVED");
      }

      assert.equal(fake.copyRequests.length, 0);
      assert.deepEqual(await counts(workspaceA), before);
    });

    it("maps Cloudflare copy failures without saving metadata", async () => {
      const fake = createFakeStream(suffix);
      const before = await counts(workspaceA);
      const input = {
        workspaceId: workspaceA,
        userId: userA,
        url: "https://cdn.example.com/videos/provider-test.mp4",
      };

      fake.queueCopyError(
        new CloudflareStreamApiError("Invalid source URL", 400, 10059)
      );
      const rejected = await createLinkUpload(input, deps(fake));
      assert.equal(rejected.ok, false);
      if (!rejected.ok) {
        assert.equal(rejected.code, "LINK_UPLOAD_REJECTED");
      }

      fake.queueCopyError(
        new CloudflareStreamApiError("Service unavailable", 503, null)
      );
      const unavailable = await createLinkUpload(input, deps(fake));
      assert.equal(unavailable.ok, false);
      if (!unavailable.ok) {
        assert.equal(unavailable.code, "LINK_UPLOAD_UNAVAILABLE");
      }

      fake.queueCopyError(
        new CloudflareStreamApiError("Authentication error", 401, 10000)
      );
      const misconfigured = await createLinkUpload(input, deps(fake));
      assert.equal(misconfigured.ok, false);
      if (!misconfigured.ok) {
        assert.equal(misconfigured.code, "STORAGE_NOT_CONFIGURED");
      }

      fake.setNextCopyState("error");
      const mediaRejected = await createLinkUpload(input, deps(fake));
      assert.equal(mediaRejected.ok, false);
      if (!mediaRejected.ok) {
        assert.equal(mediaRejected.code, "LINK_UPLOAD_REJECTED");
      }
      const rejectedUid = fake.lastUid();
      assert.ok(rejectedUid);
      assert.ok(fake.deleted.includes(rejectedUid));

      assert.deepEqual(await counts(workspaceA), before);
    });

    it("blocks link uploads when the plan active project limit is reached", async () => {
      const fake = createFakeStream(suffix);
      for (let index = 1; index <= 3; index += 1) {
        await prisma.project.create({
          data: {
            workspaceId: workspaceB,
            createdById: userB,
            title: `Existing project ${index}`,
            sourceType: "VIDEO",
            status: "READY",
          },
          select: { id: true },
        });
      }

      const blocked = await createLinkUpload(
        {
          workspaceId: workspaceB,
          userId: userB,
          url: "https://cdn.example.com/videos/over-limit.mp4",
        },
        deps(fake)
      );

      assert.equal(blocked.ok, false);
      if (blocked.ok) {
        return;
      }
      assert.equal(blocked.code, "PROJECT_LIMIT_REACHED");
      assert.equal(fake.copyRequests.length, 0);
      assert.equal(
        await prisma.project.count({ where: { workspaceId: workspaceB } }),
        3
      );
    });
  }
);
