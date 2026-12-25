import "server-only";
import { PlanTier, UsagePeriodStatus, WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";

export interface WorkspaceShellContext {
  user: {
    id: string;
    name: string | null;
    email: string;
  };
  workspace: {
    id: string;
    name: string;
    role: WorkspaceRole;
  };
  plan: {
    tier: PlanTier;
    name: string;
    priceCents: number;
    monthlyCredits: number;
    maxSeats: number;
    maxClipExports: number;
    maxActiveProjects: number | null;
    maxSourceMinutesPerProject: number;
    maxUploadBytes: string;
    maxResolution: string;
    watermark: boolean;
    retentionDays: number;
  };
  credits: {
    availableBalance: number;
    reserved: number;
    lifetimeUsed: number;
  };
  usage: {
    creditsUsed: number;
    clipExportsUsed: number;
    docExportsUsed: number;
    sourceSecondsUsed: number;
    activeProjectCount: number;
  };
}

async function getBaseContext(): Promise<WorkspaceShellContext> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const [creditAccount, usagePeriod, activeProjectCount] = await Promise.all([
    prisma.creditAccount.findUnique({
      where: { workspaceId: session.workspaceId },
      select: {
        availableBalance: true,
        reserved: true,
        lifetimeUsed: true,
      },
    }),
    prisma.usagePeriod.findFirst({
      where: {
        workspaceId: session.workspaceId,
        status: UsagePeriodStatus.OPEN,
      },
      orderBy: { periodStart: "desc" },
      select: {
        planTier: true,
        creditsUsed: true,
        clipExportsUsed: true,
        docExportsUsed: true,
        sourceSecondsUsed: true,
      },
    }),
    prisma.project.count({
      where: {
        workspaceId: session.workspaceId,
        deletedAt: null,
        status: { not: "ARCHIVED" },
      },
    }),
  ]);

  const activeTier = usagePeriod?.planTier ?? PlanTier.FREE;
  const plan = await prisma.plan.findUnique({
    where: { tier: activeTier },
    select: {
      tier: true,
      name: true,
      priceCents: true,
      monthlyCredits: true,
      maxSeats: true,
      maxClipExports: true,
      maxActiveProjects: true,
      maxSourceMinutesPerProject: true,
      maxUploadBytes: true,
      maxResolution: true,
      watermark: true,
      retentionDays: true,
    },
  });

  if (!plan) {
    throw new Error("Plan catalog is not seeded.");
  }

  return {
    user: {
      id: session.userId,
      name: session.name,
      email: session.email,
    },
    workspace: {
      id: session.workspaceId,
      name: session.workspaceName,
      role: session.role,
    },
    plan: {
      ...plan,
      maxUploadBytes: plan.maxUploadBytes.toString(),
    },
    credits: {
      availableBalance: creditAccount?.availableBalance ?? 0,
      reserved: creditAccount?.reserved ?? 0,
      lifetimeUsed: creditAccount?.lifetimeUsed ?? 0,
    },
    usage: {
      creditsUsed: usagePeriod?.creditsUsed ?? 0,
      clipExportsUsed: usagePeriod?.clipExportsUsed ?? 0,
      docExportsUsed: usagePeriod?.docExportsUsed ?? 0,
      sourceSecondsUsed: usagePeriod?.sourceSecondsUsed ?? 0,
      activeProjectCount,
    },
  };
}

export async function getAnalyticsPageData() {
  const ctx = await getBaseContext();
  const [totalProjects, readyClips, totalDocuments] = await Promise.all([
    prisma.project.count({
      where: { workspaceId: ctx.workspace.id, deletedAt: null },
    }),
    prisma.clip.count({
      where: { workspaceId: ctx.workspace.id, status: "READY" },
    }),
    prisma.document.count({
      where: { workspaceId: ctx.workspace.id, status: "READY" },
    }),
  ]);

  return {
    ...ctx,
    totals: {
      totalProjects,
      readyClips,
      totalDocuments,
    },
  };
}

export async function getAssetsPageData() {
  const ctx = await getBaseContext();
  const assets = await prisma.mediaAsset.findMany({
    where: {
      workspaceId: ctx.workspace.id,
      status: { not: "PURGED" },
    },
    orderBy: { createdAt: "desc" },
    take: 24,
    select: {
      id: true,
      kind: true,
      status: true,
      mimeType: true,
      sizeBytes: true,
      durationMs: true,
      storageProvider: true,
      createdAt: true,
      project: { select: { sourceUrl: true, sourcePlatform: true } },
    },
  });

  return {
    ...ctx,
    assets: assets.map((a) => ({
      ...a,
      sizeBytes: a.sizeBytes ? a.sizeBytes.toString() : null,
      createdAt: a.createdAt.toISOString(),
    })),
  };
}

export async function getScheduledPostsPageData() {
  const ctx = await getBaseContext();
  const clips = await prisma.clip.findMany({
    where: {
      workspaceId: ctx.workspace.id,
      status: "READY",
    },
    orderBy: { createdAt: "desc" },
    take: 12,
    select: {
      id: true,
      title: true,
      hook: true,
      durationMs: true,
      targetPlatform: true,
      createdAt: true,
    },
  });

  return {
    ...ctx,
    readyClips: clips.map((c) => ({
      ...c,
      createdAt: c.createdAt.toISOString(),
    })),
  };
}

export async function getEditorPageData() {
  const ctx = await getBaseContext();
  const clips = await prisma.clip.findMany({
    where: { workspaceId: ctx.workspace.id },
    orderBy: { updatedAt: "desc" },
    take: 12,
    select: {
      id: true,
      title: true,
      hook: true,
      startMs: true,
      endMs: true,
      durationMs: true,
      status: true,
      targetPlatform: true,
    },
  });

  return {
    ...ctx,
    clips,
  };
}

export async function getSettingsPageData() {
  const ctx = await getBaseContext();
  const members = await prisma.membership.findMany({
    where: { workspaceId: ctx.workspace.id },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      role: true,
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
  });

  return {
    ...ctx,
    members,
  };
}

export type AnalyticsPageData = Awaited<ReturnType<typeof getAnalyticsPageData>>;
export type AssetsPageData = Awaited<ReturnType<typeof getAssetsPageData>>;
export type ScheduledPostsPageData = Awaited<
  ReturnType<typeof getScheduledPostsPageData>
>;
export type EditorPageData = Awaited<ReturnType<typeof getEditorPageData>>;
export type SettingsPageData = Awaited<ReturnType<typeof getSettingsPageData>>;
