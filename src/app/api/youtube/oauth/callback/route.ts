import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { WorkspaceRole } from "@prisma/client";
import { getServerEnv } from "@/lib/config/env";
import {
  exchangeYouTubeAuthCode,
  YOUTUBE_OAUTH_STATE_COOKIE,
  YouTubeConfigError,
} from "@/lib/uploads/youtube-auth";
import { AUTH_NEXT_ACTION, apiError } from "@/lib/api/responses";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function htmlPage(title: string, body: string): NextResponse {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="referrer" content="no-referrer" />
<meta name="robots" content="noindex, nofollow" />
<title>${escapeHtml(title)} · fluxAi</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; background: #f7f8fa; color: #1b1c1e; margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px; }
  main { max-width: 640px; width: 100%; background: #fff; border: 1px solid #e1e3e8; border-radius: 16px; padding: 28px; }
  h1 { margin: 0 0 12px; font-size: 22px; }
  p { margin: 0 0 12px; line-height: 1.5; color: #44474e; }
  pre { background: #14161a; color: #eef0f4; padding: 14px; border-radius: 10px; overflow-x: auto; font-size: 13px; white-space: pre-wrap; word-break: break-all; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  a { color: #1a56db; text-decoration: none; font-weight: 600; }
</style>
</head>
<body><main>${body}</main></body>
</html>`;

  return new NextResponse(html, {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(request: NextRequest) {
  const correlationId = createCorrelationId();

  try {
    // Only signed-in workspace Owners/Admins may complete this connection.
    await requireWorkspaceRole([WorkspaceRole.OWNER, WorkspaceRole.ADMIN]);

    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const errorParam = url.searchParams.get("error");

    const cookieState = request.cookies.get(YOUTUBE_OAUTH_STATE_COOKIE)?.value;

    if (errorParam) {
      const response = htmlPage(
        "YouTube connection cancelled",
        `<h1>YouTube connection cancelled</h1>
         <p>Google returned: <code>${escapeHtml(errorParam)}</code>.</p>
         <p><a href="/dashboard?view=assets">Back to Assets</a></p>`
      );
      response.cookies.set(YOUTUBE_OAUTH_STATE_COOKIE, "", {
        httpOnly: true,
        path: "/api/youtube/oauth",
        maxAge: 0,
      });
      return response;
    }

    if (!code || !state || !cookieState || state !== cookieState) {
      return htmlPage(
        "YouTube connection failed",
        `<h1>YouTube connection failed</h1>
         <p>The OAuth state check failed or the authorization code is missing. Start the connection again.</p>
         <p><a href="/api/youtube/oauth/start">Retry connection</a></p>`
      );
    }

    const env = getServerEnv();
    const redirectUri = `${env.APP_URL}/api/youtube/oauth/callback`;

    const tokens = await exchangeYouTubeAuthCode({ code, redirectUri });

    if (!tokens.refresh_token) {
      logEvent("warn", "YouTube OAuth returned no refresh token", {
        correlationId,
        action: "youtube.oauth.callback",
      });
      const response = htmlPage(
        "No refresh token returned",
        `<h1>No refresh token returned</h1>
         <p>Google did not return a refresh token. Revoke fluxAi's access at
         <code>myaccount.google.com/permissions</code>, then retry the connection.</p>
         <p><a href="/api/youtube/oauth/start">Retry connection</a></p>`
      );
      response.cookies.set(YOUTUBE_OAUTH_STATE_COOKIE, "", {
        httpOnly: true,
        path: "/api/youtube/oauth",
        maxAge: 0,
      });
      return response;
    }

    logEvent("info", "fluxAi YouTube channel connected", {
      correlationId,
      action: "youtube.oauth.callback",
    });

    const response = htmlPage(
      "YouTube channel connected",
      `<h1>YouTube channel connected</h1>
       <p>Add this refresh token to your <code>.env</code> file, then restart the server:</p>
       <pre><code>YOUTUBE_REFRESH_TOKEN="${escapeHtml(tokens.refresh_token)}"</code></pre>
       <p>Keep this value secret. It grants upload access to the fluxAi YouTube channel.</p>
       <p><a href="/dashboard?view=assets">Back to Assets</a></p>`
    );
    response.cookies.set(YOUTUBE_OAUTH_STATE_COOKIE, "", {
      httpOnly: true,
      path: "/api/youtube/oauth",
      maxAge: 0,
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
      return htmlPage(
        "YouTube not configured",
        `<h1>YouTube not configured</h1>
         <p>${escapeHtml(error.message)}</p>
         <p><a href="/dashboard?view=assets">Back to Assets</a></p>`
      );
    }

    logEvent("error", "YouTube OAuth callback failed", {
      correlationId,
      action: "youtube.oauth.callback",
      errorCode: "YOUTUBE_OAUTH_CALLBACK_FAILED",
      errorName: error instanceof Error ? error.name : "UnknownError",
    });

    return htmlPage(
      "YouTube connection failed",
      `<h1>YouTube connection failed</h1>
       <p>Could not exchange the authorization code. Try again in a moment.</p>
       <p><a href="/api/youtube/oauth/start">Retry connection</a></p>`
    );
  }
}
