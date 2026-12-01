import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { SignupForm } from "@/components/auth/SignupForm";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";

export const metadata = buildSeoMetadata({
  title: "Create your free workspace",
  description: "Start turning long-form media into publish-ready clips with fluxAi.",
  path: "/signup",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function SignupPage() {
  const session = await getSessionContext();
  if (session) {
    redirect(session.onboardingCompletedAt ? "/dashboard" : "/onboarding");
  }

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Start on the Free plan with 60 monthly credits and no credit card."
    >
      <SignupForm />
    </AuthShell>
  );
}
