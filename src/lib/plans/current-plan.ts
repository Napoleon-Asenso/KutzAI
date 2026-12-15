import "server-only";
import { PlanTier, UsagePeriodStatus } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { getPlanByTier, type PublicPlanDto } from "./catalog";

/**
 * The plan that applies to a workspace today. Entitlements follow the open
 * usage period, not the subscription row, so a downgrade takes effect exactly
 * when the period rolls over.
 */
export async function getCurrentPlanForWorkspace(
  workspaceId: string
): Promise<PublicPlanDto> {
  const usagePeriod = await prisma.usagePeriod.findFirst({
    where: { workspaceId, status: UsagePeriodStatus.OPEN },
    orderBy: { periodStart: "desc" },
    select: { planTier: true },
  });

  const plan = await getPlanByTier(usagePeriod?.planTier ?? PlanTier.FREE);
  if (!plan) {
    throw new Error("Plan catalog is not seeded.");
  }

  return plan;
}
