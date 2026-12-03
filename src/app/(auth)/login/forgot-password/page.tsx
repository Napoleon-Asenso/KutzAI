import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { getSessionContext } from "@/lib/auth/session";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";

export async function generateMetadata(): Promise<Metadata> {
  return buildSeoMetadata({
    title: "Reset your password",
    description: "Request a secure password reset link for your fluxAi account.",
    path: "/login/forgot-password",
    indexable: false,
  });
}

export const dynamic = "force-dynamic";

export default async function ForgotPasswordPage() {
  const session = await getSessionContext();
  if (session) {
    redirect(session.onboardingCompletedAt ? "/dashboard" : "/");
  }

  const csrfToken = await getCsrfTokenForPage();

  return (
    <AuthShell
      mode="recovery"
      title="Reset your password"
      subtitle="Enter the email on your account and we will send a single-use reset link."
    >
      <ForgotPasswordForm csrfToken={csrfToken} />
    </AuthShell>
  );
}
