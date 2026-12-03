import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { LoginForm } from "@/components/auth/LoginForm";
import { SignupForm } from "@/components/auth/SignupForm";
import { getSessionContext } from "@/lib/auth/session";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";

type AuthMode = "signin" | "signup";

interface LoginPageProps {
  searchParams: Promise<{ mode?: string | string[] }>;
}

function parseAuthMode(value: string | string[] | undefined): AuthMode {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "signup" ? "signup" : "signin";
}

export async function generateMetadata({
  searchParams,
}: LoginPageProps): Promise<Metadata> {
  const mode = parseAuthMode((await searchParams).mode);

  if (mode === "signup") {
    return buildSeoMetadata({
      title: "Create your free workspace",
      description:
        "Start turning long-form media into publish-ready clips with fluxAi.",
      path: "/login",
      indexable: false,
    });
  }

  return buildSeoMetadata({
    title: "Sign in",
    description: "Sign in to your fluxAi workspace.",
    path: "/login",
    indexable: false,
  });
}

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await getSessionContext();
  if (session) {
    redirect(session.onboardingCompletedAt ? "/dashboard" : "/");
  }

  const mode = parseAuthMode((await searchParams).mode);
  const isSignup = mode === "signup";
  const csrfToken = await getCsrfTokenForPage();

  return (
    <AuthShell
      mode={isSignup ? "signup" : "signin"}
      title={isSignup ? "Create your workspace" : "Sign in to fluxAi"}
      subtitle={
        isSignup
          ? "Start on the Free plan with 60 monthly credits and no credit card."
          : "Access your workspace, transcripts, cut lists, and deliverables."
      }
    >
      {isSignup ? (
        <SignupForm csrfToken={csrfToken} />
      ) : (
        <LoginForm csrfToken={csrfToken} />
      )}
    </AuthShell>
  );
}
