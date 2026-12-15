import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  exchangeGoogleAuthCode,
  fetchGoogleProfile,
  GOOGLE_SIGNIN_STATE_COOKIE,
  GoogleSignInConfigError,
  GoogleSignInProviderError,
} from "@/lib/auth/google-oauth";
import { createSession, revokeSession } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/config/env";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { rotateCsrfToken } from "@/lib/security/csrf";
import {
  resolveGoogleAccount,
  type GoogleSignInFailureCode,
} from "@/server/services/google-signin-service";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FAILURE_CODES: Record<GoogleSignInFailureCode, string> = {
  GOOGLE_EMAIL_NOT_VERIFIED: "unverified_email",
  GOOGLE_ACCOUNT_CONFLICT: "account_conflict",
  GOOGLE_MISSING_WORKSPACE: "no_workspace",
  PLAN_CATALOG_MISSING: "plan_missing",
  GOOGLE_SIGNIN_FAILED: "failed",
};

export async function GET(request: NextRequest) {
  const correlationId = createCorrelationId();
  const env = getServerEnv();
  const base = env.APP_URL.replace(/\/+$/, "");

  const clearStateAndRedirect = (path: string): NextResponse => {
    const response = NextResponse.redirect(new URL(path, base));
    response.cookies.set(GOOGLE_SIGNIN_STATE_COOKIE, "", {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/auth/google",
      maxAge: 0,
    });
    return response;
  };

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = request.cookies.get(GOOGLE_SIGNIN_STATE_COOKIE)?.value;

  if (providerError) {
    logEvent("info", "Google sign-in cancelled at the consent screen", {
      correlationId,
      action: "auth.google.callback",
      errorCode: providerError,
    });
    return clearStateAndRedirect("/login?googleError=cancelled");
  }

  if (!code || !state || !cookieState || state !== cookieState) {
    logEvent("warn", "Google sign-in state check failed", {
      correlationId,
      action: "auth.google.callback",
      errorCode: "GOOGLE_STATE_MISMATCH",
    });
    return clearStateAndRedirect("/login?googleError=state");
  }

  try {
    const redirectUri = `${base}/api/auth/google/callback`;
    const accessToken = await exchangeGoogleAuthCode({ code, redirectUri });
    const profile = await fetchGoogleProfile(accessToken);

    const result = await resolveGoogleAccount(profile, correlationId);

    if (!result.ok) {
      return clearStateAndRedirect(
        `/login?googleError=${FAILURE_CODES[result.code]}`
      );
    }

    // A Google sign-in creates a brand-new session row. A pre-login browser
    // session must never be promoted into an authenticated one.
    await revokeSession();
    await createSession(result.userId, result.workspaceId);
    await rotateCsrfToken();

    logEvent("info", "User signed in with Google", {
      correlationId,
      action: "auth.google.callback",
      userId: result.userId,
      workspaceId: result.workspaceId,
    });

    const target = result.onboardingCompletedAt ? "/dashboard" : "/";
    return clearStateAndRedirect(target);
  } catch (error) {
    if (error instanceof GoogleSignInConfigError) {
      logEvent("error", "Google sign-in is not configured", {
        correlationId,
        action: "auth.google.callback",
        errorCode: "GOOGLE_NOT_CONFIGURED",
      });
      return clearStateAndRedirect("/login?googleError=not_configured");
    }

    if (error instanceof GoogleSignInProviderError) {
      logEvent("error", "Google token or profile request failed", {
        correlationId,
        action: "auth.google.callback",
        errorCode: "GOOGLE_PROVIDER_ERROR",
        reason: error.reason,
      });
      return clearStateAndRedirect("/login?googleError=failed");
    }

    logEvent("error", "Google sign-in callback failed", {
      correlationId,
      action: "auth.google.callback",
      errorCode: "GOOGLE_CALLBACK_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return clearStateAndRedirect("/login?googleError=failed");
  }
}
