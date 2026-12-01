import { PlanTier } from "@prisma/client";
import { redirect } from "next/navigation";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";
import { getSessionContext } from "@/lib/auth/session";
import { getPlanByTier } from "@/lib/plans/catalog";
import { buildSeoMetadata } from "@/lib/seo/metadata";

export const metadata = buildSeoMetadata({
  title: "Set up your workspace",
  description: "Finish setting up your fluxAi workspace.",
  path: "/onboarding",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const session = await getSessionContext();
  if (!session) {
    redirect("/login");
  }

  if (session.onboardingCompletedAt) {
    redirect("/dashboard");
  }

  const freePlan = await getPlanByTier(PlanTier.FREE);
  if (!freePlan) {
    throw new Error("Free plan is not seeded in the database.");
  }

  return (
    <OnboardingFlow
      initialWorkspaceName={session.workspaceName}
      freePlan={freePlan}
    />
  );
}
