import "server-only";
import { getServerEnv } from "@/lib/config/env";

export class YouTubeConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "YouTubeConfigError";
  }
}

export const YOUTUBE_OAUTH_STATE_COOKIE = "fluxai_youtube_oauth_state";

const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.upload";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export function getYouTubeOAuthConfig() {
  const env = getServerEnv();
  const clientId = env.YOUTUBE_CLIENT_ID;
  const clientSecret = env.YOUTUBE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new YouTubeConfigError(
      "YouTube OAuth is not configured. Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET."
    );
  }

  return { clientId, clientSecret };
}

export function buildYouTubeAuthUrl({
  state,
  redirectUri,
}: {
  state: string;
  redirectUri: string;
}): string {
  const { clientId } = getYouTubeOAuthConfig();

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YOUTUBE_SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export interface YouTubeTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

async function postTokenRequest(
  fields: Record<string, string>
): Promise<YouTubeTokenResponse> {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
    cache: "no-store",
  });

  return response.json() as Promise<YouTubeTokenResponse>;
}

export async function exchangeYouTubeAuthCode({
  code,
  redirectUri,
}: {
  code: string;
  redirectUri: string;
}): Promise<YouTubeTokenResponse> {
  const { clientId, clientSecret } = getYouTubeOAuthConfig();

  return postTokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    code,
    grant_type: "authorization_code",
    redirect_uri: redirectUri,
  });
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

/**
 * Return a valid access token for the single fluxAi YouTube channel by
 * exchanging the configured refresh token. Cached in memory until near expiry.
 */
export async function getYouTubeAccessToken(): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const env = getServerEnv();
  const { clientId, clientSecret } = getYouTubeOAuthConfig();
  const refreshToken = env.YOUTUBE_REFRESH_TOKEN;

  if (!refreshToken) {
    throw new YouTubeConfigError(
      "YouTube refresh token is missing. Connect the fluxAi YouTube channel and set YOUTUBE_REFRESH_TOKEN."
    );
  }

  const result = await postTokenRequest({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: "refresh_token",
  });

  if (!result.access_token) {
    throw new YouTubeConfigError(
      result.error_description ||
        result.error ||
        "Could not refresh the YouTube access token."
    );
  }

  const expiresAt = Date.now() + (result.expires_in ?? 3600) * 1000;
  cachedAccessToken = { token: result.access_token, expiresAt };

  return result.access_token;
}
