import "server-only";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import {
  buildGoogleSignInUrl,
  GOOGLE_SIGNIN_STATE_COOKIE,
  GoogleSignInConfigError,
} from "@/lib/auth/google-oauth";
import { getSessionContext } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/config/env";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const correlationId = createCorrelationId();
  const env = getServerEnv();
  const base = env.APP_URL.replace(/\/+$/, "");

  const session = await getSessionContext();
  if (session) {
    const target = session.onboardingCompletedAt ? "/dashboard" : "/";
    return NextResponse.redirect(new URL(target, base));
  }

  try {
    const state = randomBytes(24).toString("hex");
    const redirectUri = `${base}/api/auth/google/callback`;
    const authUrl = buildGoogleSignInUrl({ state, redirectUri });

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(GOOGLE_SIGNIN_STATE_COOKIE, state, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/auth/google",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    if (error instanceof GoogleSignInConfigError) {
      logEvent("error", "Google sign-in is not configured", {
        correlationId,
        action: "auth.google.start",
        errorCode: "GOOGLE_NOT_CONFIGURED",
      });
      return NextResponse.redirect(
        new URL("/login?googleError=not_configured", base)
      );
    }

    logEvent("error", "Google sign-in start failed", {
      correlationId,
      action: "auth.google.start",
      errorCode: "GOOGLE_START_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return NextResponse.redirect(new URL("/login?googleError=failed", base));
  }
}
