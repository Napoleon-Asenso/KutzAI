import "server-only";
import { PlanTier, UsagePeriodStatus, WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";

export interface DashboardShellDto {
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
    monthlyCredits: number;
    maxClipExports: number;
    maxActiveProjects: number | null;
    maxResolution: string;
    watermark: boolean;
    retentionDays: number;
  };
  credits: {
    availableBalance: number;
    reserved: number;
  };
  usage: {
    clipExportsUsed: number;
    activeProjectCount: number;
  };
  projects: Array<{
    id: string;
    title: string;
    sourceType: string;
    status: string;
    createdAt: string;
  }>;
}

export async function getDashboardShellData(): Promise<DashboardShellDto> {
  const session = await requireWorkspaceRole([
    WorkspaceRole.OWNER,
    WorkspaceRole.ADMIN,
    WorkspaceRole.EDITOR,
    WorkspaceRole.VIEWER,
  ]);

  const [creditAccount, usagePeriod, projects, activeProjectCount] =
    await Promise.all([
      prisma.creditAccount.findUnique({
        where: { workspaceId: session.workspaceId },
        select: {
          availableBalance: true,
          reserved: true,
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
          clipExportsUsed: true,
        },
      }),
      prisma.project.findMany({
        where: {
          workspaceId: session.workspaceId,
          deletedAt: null,
        },
        orderBy: { createdAt: "desc" },
        take: 12,
        select: {
          id: true,
          title: true,
          sourceType: true,
          status: true,
          createdAt: true,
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
      monthlyCredits: true,
      maxClipExports: true,
      maxActiveProjects: true,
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
    plan,
    credits: {
      availableBalance: creditAccount?.availableBalance ?? 0,
      reserved: creditAccount?.reserved ?? 0,
    },
    usage: {
      clipExportsUsed: usagePeriod?.clipExportsUsed ?? 0,
      activeProjectCount,
    },
    projects: projects.map((project) => ({
      ...project,
      createdAt: project.createdAt.toISOString(),
    })),
  };
}
