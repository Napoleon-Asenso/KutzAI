import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/config/env";
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  createCsrfToken,
  getCsrfCookieOptions,
  verifyCsrfToken,
} from "@/lib/security/csrf-token";

export async function middleware(request: NextRequest) {
  const env = getServerEnv();
  const existingToken = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const hasValidToken = existingToken
    ? await verifyCsrfToken(existingToken, env.AUTH_SECRET)
    : false;
  const token =
    hasValidToken && existingToken
      ? existingToken
      : await createCsrfToken(env.AUTH_SECRET);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set(CSRF_HEADER_NAME, token);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  if (!hasValidToken) {
    response.cookies.set(
      CSRF_COOKIE_NAME,
      token,
      getCsrfCookieOptions(env.NODE_ENV === "production")
    );
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
