import "server-only";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { WorkspaceRole } from "@prisma/client";
import { getServerEnv } from "@/lib/config/env";
import {
  buildYouTubeAuthUrl,
  YOUTUBE_OAUTH_STATE_COOKIE,
  YouTubeConfigError,
} from "@/lib/uploads/youtube-auth";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const correlationId = createCorrelationId();

  try {
    // Only workspace Owners and Admins may connect the fluxAi YouTube channel.
    await requireWorkspaceRole([WorkspaceRole.OWNER, WorkspaceRole.ADMIN]);

    const env = getServerEnv();
    const state = randomBytes(24).toString("hex");
    const redirectUri = `${env.APP_URL}/api/youtube/oauth/callback`;
    const authUrl = buildYouTubeAuthUrl({ state, redirectUri });

    const response = NextResponse.redirect(authUrl);
    response.cookies.set(YOUTUBE_OAUTH_STATE_COOKIE, state, {
      httpOnly: true,
      secure: env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/api/youtube/oauth",
      maxAge: 600,
    });

    return response;
  } catch (error) {
    if (error instanceof WorkspaceAuthError) {
      return apiError(
        error.statusCode,
        error.code,
        error.message,
        AUTH_NEXT_ACTION,
        correlationId
      );
    }

    if (error instanceof YouTubeConfigError) {
      return apiError(
        500,
        "YOUTUBE_NOT_CONFIGURED",
        "YouTube OAuth is not configured.",
        "Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET, then try again.",
        correlationId
      );
    }

    logEvent("error", "YouTube OAuth start failed", {
      correlationId,
      action: "youtube.oauth.start",
      errorCode: "YOUTUBE_OAUTH_START_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return apiError(
      500,
      "YOUTUBE_OAUTH_START_FAILED",
      "Could not start the YouTube connection.",
      "Try again in a moment.",
      correlationId
    );
  }
}
