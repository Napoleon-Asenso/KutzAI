import "server-only";
import { timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { getServerEnv } from "@/lib/config/env";
import {
  CSRF_COOKIE_NAME,
  CSRF_FIELD_NAME,
  CSRF_PAGE_HEADER_NAME,
  createCsrfToken,
  getCsrfCookieOptions,
  verifyCsrfToken,
} from "./csrf-token";

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}

async function getCookieToken(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(CSRF_COOKIE_NAME)?.value ?? null;
}

export async function getCsrfTokenForPage(): Promise<string> {
  const headerStore = await headers();
  const token = headerStore.get(CSRF_PAGE_HEADER_NAME);
  if (token) {
    return token;
  }

  const cookieToken = await getCookieToken();
  if (
    cookieToken &&
    (await verifyCsrfToken(cookieToken, getServerEnv().AUTH_SECRET))
  ) {
    return cookieToken;
  }

  throw new Error(
    "CSRF token is missing. Ensure middleware is configured for this route."
  );
}

export async function validateCsrfTokenValue(
  candidate: string | null | undefined
): Promise<boolean> {
  if (!candidate) {
    return false;
  }

  const cookieToken = await getCookieToken();
  if (!cookieToken || !safeEqual(cookieToken, candidate)) {
    return false;
  }

  return verifyCsrfToken(cookieToken, getServerEnv().AUTH_SECRET);
}

export async function validateCsrfFormData(
  formData: FormData
): Promise<boolean> {
  const candidate = formData.get(CSRF_FIELD_NAME);
  if (typeof candidate !== "string") {
    return false;
  }
  return validateCsrfTokenValue(candidate);
}

export async function rotateCsrfToken(): Promise<string> {
  const env = getServerEnv();
  const token = await createCsrfToken(env.AUTH_SECRET);
  const cookieStore = await cookies();
  cookieStore.set(
    CSRF_COOKIE_NAME,
    token,
    getCsrfCookieOptions(env.NODE_ENV === "production")
  );
  return token;
}

export async function clearCsrfToken(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(CSRF_COOKIE_NAME);
}
