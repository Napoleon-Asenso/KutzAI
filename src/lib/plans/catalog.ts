import "server-only";
import { PlanTier } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";

export interface PublicPlanDto {
  id: string;
  tier: PlanTier;
  name: string;
  priceCents: number;
  currency: string;
  monthlyCredits: number;
  maxSeats: number;
  maxClipExports: number;
  maxActiveProjects: number | null;
  maxSourceMinutesPerProject: number;
  maxUploadBytes: string;
  maxResolution: string;
  watermark: boolean;
  retentionDays: number;
}

export async function listActivePlans(): Promise<PublicPlanDto[]> {
  const rows = await prisma.plan.findMany({
    where: { isActive: true },
    orderBy: { priceCents: "asc" },
    select: {
      id: true,
      tier: true,
      name: true,
      priceCents: true,
      currency: true,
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

  return rows.map((row) => ({
    ...row,
    maxUploadBytes: row.maxUploadBytes.toString(),
  }));
}

export async function getPlanByTier(
  tier: PlanTier
): Promise<PublicPlanDto | null> {
  const row = await prisma.plan.findUnique({
    where: { tier },
    select: {
      id: true,
      tier: true,
      name: true,
      priceCents: true,
      currency: true,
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

  if (!row) {
    return null;
  }

  return {
    ...row,
    maxUploadBytes: row.maxUploadBytes.toString(),
  };
}
