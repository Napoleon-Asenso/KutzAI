import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { getSessionContext } from "@/lib/auth/session";
import { buildSeoMetadata } from "@/lib/seo/metadata";

export const metadata = buildSeoMetadata({
  title: "Sign in",
  description: "Sign in to your fluxAi workspace.",
  path: "/login",
  indexable: false,
});

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const session = await getSessionContext();
  if (session) {
    redirect(session.onboardingCompletedAt ? "/dashboard" : "/onboarding");
  }

  return (
    <AuthShell
      title="Sign in to fluxAi"
      subtitle="Access your workspace, transcripts, cut lists, and deliverables."
    >
      <LoginForm />
    </AuthShell>
  );
}
