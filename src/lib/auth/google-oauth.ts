import "server-only";
import { z } from "zod";
import { getServerEnv } from "@/lib/config/env";

export class GoogleSignInConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoogleSignInConfigError";
  }
}

export class GoogleSignInProviderError extends Error {
  readonly reason: string;

  constructor(message: string, reason: string) {
    super(message);
    this.name = "GoogleSignInProviderError";
    this.reason = reason;
  }
}

export const GOOGLE_SIGNIN_STATE_COOKIE = "fluxai_google_signin_state";

const GOOGLE_SCOPE = "openid email profile";
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";

export interface GoogleSignInConfig {
  clientId: string;
  clientSecret: string;
}

/**
 * Sign-in reuses the YouTube OAuth client when dedicated Google credentials are
 * not configured. Google lets one client serve several redirect URIs, so the
 * only extra setup is registering the callback URL in the Google console.
 */
export function getGoogleSignInConfig(): GoogleSignInConfig {
  const env = getServerEnv();
  const clientId = env.GOOGLE_CLIENT_ID || env.YOUTUBE_CLIENT_ID;
  const clientSecret = env.GOOGLE_CLIENT_SECRET || env.YOUTUBE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new GoogleSignInConfigError(
      "Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or reuse the YouTube OAuth client."
    );
  }

  return { clientId, clientSecret };
}

export function isGoogleSignInConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(
    (env.GOOGLE_CLIENT_ID || env.YOUTUBE_CLIENT_ID) &&
      (env.GOOGLE_CLIENT_SECRET || env.YOUTUBE_CLIENT_SECRET)
  );
}

export function buildGoogleSignInUrl({
  state,
  redirectUri,
}: {
  state: string;
  redirectUri: string;
}): string {
  const { clientId } = getGoogleSignInConfig();

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GOOGLE_SCOPE,
    state,
    // Sign-in never needs an offline refresh token.
    access_type: "online",
    prompt: "select_account",
  });

  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

const tokenResponseSchema = z.object({
  access_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional(),
  token_type: z.string().optional(),
  error: z.string().optional(),
  error_description: z.string().optional(),
});

export async function exchangeGoogleAuthCode({
  code,
  redirectUri,
}: {
  code: string;
  redirectUri: string;
}): Promise<string> {
  const { clientId, clientSecret } = getGoogleSignInConfig();

  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
    cache: "no-store",
  });

  const parsed = tokenResponseSchema.safeParse(await response.json());

  if (!parsed.success || !parsed.data.access_token) {
    const reason = parsed.success
      ? parsed.data.error ?? "missing_access_token"
      : "unreadable_token_response";
    throw new GoogleSignInProviderError(
      "Google did not return an access token.",
      reason
    );
  }

  return parsed.data.access_token;
}

const userInfoSchema = z.object({
  sub: z.string().min(1),
  email: z.string().email(),
  email_verified: z.boolean().optional(),
  name: z.string().nullable().optional(),
  picture: z.string().nullable().optional(),
});

export interface GoogleProfile {
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  image: string | null;
}

export async function fetchGoogleProfile(
  accessToken: string
): Promise<GoogleProfile> {
  const response = await fetch(GOOGLE_USERINFO_URL, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });

  if (!response.ok) {
    throw new GoogleSignInProviderError(
      "Google did not return a profile for this account.",
      `userinfo_${response.status}`
    );
  }

  const parsed = userInfoSchema.safeParse(await response.json());

  if (!parsed.success) {
    throw new GoogleSignInProviderError(
      "Google returned a profile fluxAi could not read.",
      "invalid_userinfo_response"
    );
  }

  return {
    providerAccountId: parsed.data.sub,
    email: parsed.data.email,
    emailVerified: parsed.data.email_verified === true,
    name: parsed.data.name ?? null,
    image: parsed.data.picture ?? null,
  };
}
