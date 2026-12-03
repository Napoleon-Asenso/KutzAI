import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { PASSWORD_RESET_TOKEN_PATTERN } from "@/lib/auth/password-reset-policy";
import { getSessionContext } from "@/lib/auth/session";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";

interface ResetPasswordPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

function parseToken(value: string | string[] | undefined): string {
  const token = Array.isArray(value) ? value[0] : value;
  return token && PASSWORD_RESET_TOKEN_PATTERN.test(token) ? token : "";
}

export async function generateMetadata(): Promise<Metadata> {
  return buildSeoMetadata({
    title: "Choose a new password",
    description: "Set a new password for your fluxAi account.",
    path: "/login/reset-password",
    indexable: false,
  });
}

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({
  searchParams,
}: ResetPasswordPageProps) {
  const session = await getSessionContext();
  if (session) {
    redirect(session.onboardingCompletedAt ? "/dashboard" : "/");
  }

  const token = parseToken((await searchParams).token);
  const csrfToken = await getCsrfTokenForPage();

  return (
    <AuthShell
      mode="recovery"
      title="Choose a new password"
      subtitle="Use at least 8 characters with uppercase, lowercase, a number, and a special character."
    >
      <ResetPasswordForm csrfToken={csrfToken} token={token} />
    </AuthShell>
  );
}
