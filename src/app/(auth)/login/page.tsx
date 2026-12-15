import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth/AuthShell";
import { ForgotPasswordForm } from "@/components/auth/ForgotPasswordForm";
import { LoginForm } from "@/components/auth/LoginForm";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { SignupForm } from "@/components/auth/SignupForm";
import { PASSWORD_RESET_TOKEN_PATTERN } from "@/lib/auth/password-reset-policy";
import { getSessionContext } from "@/lib/auth/session";
import { getCsrfTokenForPage } from "@/lib/security/csrf";
import { buildSeoMetadata } from "@/lib/seo/metadata";

type AuthMode = "signin" | "signup" | "reset";

interface AuthModeContent {
  title: string;
  subtitle: string;
  metadataTitle: string;
  metadataDescription: string;
}

interface LoginPageProps {
  searchParams: Promise<{
    mode?: string | string[];
    token?: string | string[];
    googleError?: string | string[];
  }>;
}

const GOOGLE_ERROR_NOTICES: Record<
  string,
  { message: string; nextAction: string }
> = {
  not_configured: {
    message: "Google sign-in is not available right now.",
    nextAction: "Use your email and password, or try again later.",
  },
  state: {
    message: "That Google sign-in attempt expired.",
    nextAction: "Start the Google sign-in again.",
  },
  cancelled: {
    message: "Google sign-in was cancelled.",
    nextAction: "Try again whenever you are ready.",
  },
  unverified_email: {
    message: "Google did not confirm your email address.",
    nextAction: "Use a Google account whose email address is verified.",
  },
  account_conflict: {
    message: "An account already exists with this email address.",
    nextAction:
      "Sign in with your password and verify your email before using Google.",
  },
  no_workspace: {
    message: "Your account has no active workspace.",
    nextAction: "Contact support with your reference ID.",
  },
  plan_missing: {
    message: "Account setup is temporarily unavailable.",
    nextAction: "Try again shortly.",
  },
  failed: {
    message: "We could not sign you in with Google.",
    nextAction: "Try again, or sign in with your email and password.",
  },
};

function parseGoogleNotice(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  if (!raw) {
    return undefined;
  }
  return GOOGLE_ERROR_NOTICES[raw];
}

const AUTH_MODE_CONTENT: Record<AuthMode, AuthModeContent> = {
  signin: {
    title: "Sign in to fluxAi",
    subtitle:
      "Access your workspace, transcripts, cut lists, and deliverables.",
    metadataTitle: "Sign in",
    metadataDescription: "Sign in to your fluxAi workspace.",
  },
  signup: {
    title: "Create your workspace",
    subtitle:
      "Start on the Free plan with 60 monthly credits and no credit card.",
    metadataTitle: "Create your free workspace",
    metadataDescription:
      "Start turning long-form media into publish-ready clips with fluxAi.",
  },
  reset: {
    title: "Reset your password",
    subtitle:
      "Enter the email on your account and we will send a single-use reset link.",
    metadataTitle: "Reset your password",
    metadataDescription:
      "Request a secure password reset link for your fluxAi account.",
  },
};

const NEW_PASSWORD_CONTENT: AuthModeContent = {
  title: "Choose a new password",
  subtitle:
    "Use at least 8 characters with uppercase, lowercase, a number, and a special character.",
  metadataTitle: "Choose a new password",
  metadataDescription: "Set a new password for your fluxAi account.",
};

function parseAuthMode(value: string | string[] | undefined): AuthMode {
  const raw = Array.isArray(value) ? value[0] : value;

  if (raw === "signup") {
    return "signup";
  }

  if (raw === "reset") {
    return "reset";
  }

  return "signin";
}

/**
 * `provided` distinguishes a reset request (no token in the URL) from a reset
 * link. A token that is present but malformed stays on the new-password view
 * so the user sees the expired-link state instead of being asked to restart.
 */
function parseResetToken(value: string | string[] | undefined): {
  provided: boolean;
  token: string;
} {
  const raw = Array.isArray(value) ? value[0] : value;

  if (raw === undefined) {
    return { provided: false, token: "" };
  }

  return {
    provided: true,
    token: PASSWORD_RESET_TOKEN_PATTERN.test(raw) ? raw : "",
  };
}

function getContent(
  mode: AuthMode,
  resetToken: { provided: boolean }
): AuthModeContent {
  if (mode === "reset" && resetToken.provided) {
    return NEW_PASSWORD_CONTENT;
  }

  return AUTH_MODE_CONTENT[mode];
}

export async function generateMetadata({
  searchParams,
}: LoginPageProps): Promise<Metadata> {
  const params = await searchParams;
  const mode = parseAuthMode(params.mode);
  const resetToken = parseResetToken(params.token);
  const content = getContent(mode, resetToken);

  return buildSeoMetadata({
    title: content.metadataTitle,
    description: content.metadataDescription,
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

  const params = await searchParams;
  const mode = parseAuthMode(params.mode);
  const resetToken = parseResetToken(params.token);
  const content = getContent(mode, resetToken);
  const googleNotice = parseGoogleNotice(params.googleError);
  const csrfToken = await getCsrfTokenForPage();
  // A fresh key per rendered form. Keep this page force-dynamic; a static key
  // would cause every visitor to share one signup operation.
  const signupIdempotencyKey = mode === "signup" ? randomUUID() : "";

  return (
    <AuthShell
      mode={mode === "reset" ? "recovery" : mode}
      title={content.title}
      subtitle={content.subtitle}
      notice={googleNotice}
    >
      {mode === "signup" ? (
        <SignupForm
          csrfToken={csrfToken}
          idempotencyKey={signupIdempotencyKey}
        />
      ) : mode === "reset" ? (
        resetToken.provided ? (
          <ResetPasswordForm csrfToken={csrfToken} token={resetToken.token} />
        ) : (
          <ForgotPasswordForm csrfToken={csrfToken} />
        )
      ) : (
        <LoginForm csrfToken={csrfToken} />
      )}
    </AuthShell>
  );
}
