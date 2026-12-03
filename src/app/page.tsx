import { PlanTier } from "@prisma/client";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MarketingLanding } from "@/components/marketing/marketing-landing";
import { OnboardingFlow } from "@/components/onboarding/OnboardingFlow";
import { getSessionContext } from "@/lib/auth/session";
import { getPlanByTier } from "@/lib/plans/catalog";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";
import { SITE_DESCRIPTION, SITE_NAME, SITE_TAGLINE } from "@/lib/seo/site";

const siteTitle = `${SITE_NAME} — ${SITE_TAGLINE}`;

export async function generateMetadata(): Promise<Metadata> {
  const session = await getSessionContext();

  if (session) {
    const onboardingTitle = "Set up your workspace";
    const metadata = buildSeoMetadata({
      title: onboardingTitle,
      description: "Finish setting up your fluxAi workspace.",
      path: "/",
      indexable: false,
    });

    return {
      ...metadata,
      title: { absolute: `${onboardingTitle} | ${SITE_NAME}` },
    };
  }

  const metadata = buildSeoMetadata({
    title: siteTitle,
    description: SITE_DESCRIPTION,
    path: "/",
  });

  return { ...metadata, title: { absolute: siteTitle } };
}

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const session = await getSessionContext();

  if (!session) {
    return <MarketingLanding />;
  }

  if (session.onboardingCompletedAt) {
    redirect("/dashboard");
  }

  const freePlan = await getPlanByTier(PlanTier.FREE);
  if (!freePlan) {
    throw new Error("Free plan is not seeded in the database.");
  }

  const csrfToken = await getCsrfTokenForPage();

  return (
    <OnboardingFlow
      initialWorkspaceName={session.workspaceName}
      freePlan={freePlan}
      csrfToken={csrfToken}
    />
  );
}
