import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type LinkUploadModule = typeof import("../../src/server/services/link-upload-service");

const publicResolver = async (_hostname: string): Promise<readonly string[]> => {
  return ["93.184.216.34"];
};

const failingResolver = async (_hostname: string): Promise<readonly string[]> => {
  return [];
};

describe(
  "link uploads",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let createLinkUpload: LinkUploadModule["createLinkUpload"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const userIds: string[] = [];
    const workspaceIds: string[] = [];
    let workspaceA = "";
    let workspaceB = "";
    let userA = "";
    let userB = "";

    async function archiveProject(projectId: string | undefined) {
      if (!projectId) return;
      try {
        await prisma.project.update({
          where: { id: projectId },
          data: { status: "ARCHIVED" },
        });
      } catch {
        // ignore
      }
    }

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ createLinkUpload } = await import(
        "../../src/server/services/link-upload-service"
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
      await prisma.job.deleteMany({
        where: { workspaceId: { in: workspaceIds } },
      });
      await prisma.workspace.deleteMany({
        where: { id: { in: workspaceIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    });

    it("persists lightweight metadata for a direct MP4 link", async () => {
      const sourceUrl =
        "https://cdn.example.com/videos/My%20Episode.mp4?token=abc";

      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: sourceUrl,
          title: "Launch Episode",
        },
        { resolveHost: publicResolver }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      try {
        assert.equal(created.data.asset.status, "PENDING");
        assert.equal(created.data.asset.kind, "SOURCE_VIDEO");
        assert.equal(created.data.asset.mimeType, "video/mp4");
        assert.equal(created.data.asset.storageProvider, "r2");
        assert.equal(created.data.project.status, "INGESTING");
        assert.equal(created.data.project.title, "Launch Episode");
        assert.equal(created.data.project.sourceType, "VIDEO");
        assert.equal(created.data.project.sourceUrl, sourceUrl);
        assert.equal(created.data.project.sourcePlatform, "r2");
        assert.equal(created.data.sourceUrl, sourceUrl);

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
        assert.ok(stored.storageKey.startsWith("pending:"));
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

        // Verify an INGEST_URL job was created
        const job = await prisma.job.findFirst({
          where: { projectId: created.data.project.id, workspaceId: workspaceA },
          select: { id: true, type: true, status: true },
        });
        assert.ok(job);
        assert.equal(job.type, "INGEST_URL");
        assert.equal(job.status, "QUEUED");
      } finally {
        await archiveProject(created.data.project.id);
      }
    });

    it("classifies MP3 links as audio", async () => {
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/podcast/Episode%2012.mp3",
        },
        { resolveHost: publicResolver }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      try {
        assert.equal(created.data.project.sourceType, "AUDIO");
        assert.equal(created.data.project.title, "Episode 12");
        assert.equal(created.data.asset.kind, "SOURCE_AUDIO");
        assert.equal(created.data.asset.mimeType, "audio/mpeg");
      } finally {
        await archiveProject(created.data.project.id);
      }
    });

    it("accepts extensionless CDN links as video", async () => {
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://media.example.com/assets/stream-abc123",
        },
        { resolveHost: publicResolver }
      );

      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      try {
        assert.equal(created.data.project.sourceType, "VIDEO");
        assert.equal(created.data.project.title, "stream-abc123");
        assert.equal(created.data.asset.kind, "SOURCE_VIDEO");
        assert.equal(created.data.asset.mimeType, "video/mp4");
      } finally {
        await archiveProject(created.data.project.id);
      }
    });

    it("rejects invalid link URLs", async () => {
      const result = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "not-a-url",
        },
        { resolveHost: publicResolver }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "INVALID_LINK_URL");
    });

    it("rejects unsafe (private/loopback) link URLs", async () => {
      const result = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "http://127.0.0.1:8080/video.mp4",
        },
        { resolveHost: publicResolver }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "UNSAFE_LINK_URL");
    });

    it("rejects unresolved hostnames", async () => {
      const result = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://this-host-does-not-exist-12345.invalid/video.mp4",
        },
        { resolveHost: failingResolver }
      );

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "LINK_HOST_UNRESOLVED");
    });

    it("blocks when active project limit is reached", async () => {
      const createdProjectIds: string[] = [];
      // Create 3 active projects (Free plan maxActiveProjects = 3)
      for (let i = 0; i < 3; i++) {
        const project = await prisma.project.create({
          data: {
            workspaceId: workspaceA,
            createdById: userA,
            title: `Active Project ${i}`,
            sourceType: "VIDEO",
            status: "READY",
          },
        });
        createdProjectIds.push(project.id);
      }

      try {
        const result = await createLinkUpload(
          {
            workspaceId: workspaceA,
            userId: userA,
            url: "https://cdn.example.com/videos/extra.mp4",
          },
          { resolveHost: publicResolver }
        );

        assert.equal(result.ok, false);
        if (result.ok) {
          return;
        }
        assert.equal(result.code, "PROJECT_LIMIT_REACHED");
      } finally {
        for (const projectId of createdProjectIds) {
          await archiveProject(projectId);
        }
      }
    });

    it("is idempotent for duplicate URLs", async () => {
      const sourceUrl = "https://cdn.example.com/videos/idempotent.mp4";

      const first = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: sourceUrl,
        },
        { resolveHost: publicResolver }
      );
      assert.equal(first.ok, true);
      if (!first.ok) {
        return;
      }

      try {
        const beforeProjects = await prisma.project.count({
          where: { workspaceId: workspaceA },
        });

        const duplicate = await createLinkUpload(
          {
            workspaceId: workspaceA,
            userId: userA,
            url: sourceUrl,
          },
          { resolveHost: publicResolver }
        );

        assert.equal(duplicate.ok, true);
        if (!duplicate.ok) {
          return;
        }

        // Same project and asset returned (idempotent)
        assert.equal(duplicate.data.project.id, first.data.project.id);
        assert.equal(duplicate.data.asset.id, first.data.asset.id);

        const afterProjects = await prisma.project.count({
          where: { workspaceId: workspaceA },
        });
        assert.equal(afterProjects, beforeProjects);
      } finally {
        await archiveProject(first.data.project.id);
      }
    });

    it("rejects cross-workspace asset access", async () => {
      const created = await createLinkUpload(
        {
          workspaceId: workspaceA,
          userId: userA,
          url: "https://cdn.example.com/videos/cross.mp4",
        },
        { resolveHost: publicResolver }
      );
      assert.equal(created.ok, true);
      if (!created.ok) {
        return;
      }

      try {
        // Try to complete from a different workspace
        const result = await import(
          "../../src/server/services/upload-session-service"
        ).then(({ completeUpload }) =>
          completeUpload(
            {
              workspaceId: workspaceB,
              userId: userB,
              assetId: created.data.asset.id,
            }
          )
        );

        assert.equal(result.ok, false);
        if (result.ok) {
          return;
        }
        assert.equal(result.code, "UPLOAD_NOT_FOUND");
      } finally {
        await archiveProject(created.data.project.id);
      }
    });
  }
);
