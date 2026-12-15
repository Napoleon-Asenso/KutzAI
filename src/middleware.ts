import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/lib/config/env";
import {
  CSRF_COOKIE_NAME,
  CSRF_PAGE_HEADER_NAME,
  createCsrfToken,
  getCsrfCookieOptions,
  shouldRotateCsrfTokenBeforeLogin,
  verifyCsrfToken,
} from "@/lib/security/csrf-token";

export async function middleware(request: NextRequest) {
  const env = getServerEnv();
  const existingToken = request.cookies.get(CSRF_COOKIE_NAME)?.value;
  const hasValidToken = existingToken
    ? await verifyCsrfToken(existingToken, env.AUTH_SECRET)
    : false;

  // Rotate on full document loads of credential entry pages. RSC navigations
  // and link prefetches are skipped so they cannot invalidate a form that is
  // already open in the browser. A fresh token is issued again after every
  // successful signup, login, reset, and logout.
  const shouldRotateBeforeLogin = shouldRotateCsrfTokenBeforeLogin({
    method: request.method,
    pathname: request.nextUrl.pathname,
    fetchDest: request.headers.get("sec-fetch-dest"),
    accept: request.headers.get("accept"),
  });
  const shouldSetToken = !hasValidToken || shouldRotateBeforeLogin;
  const token =
    hasValidToken && existingToken && !shouldRotateBeforeLogin
      ? existingToken
      : await createCsrfToken(env.AUTH_SECRET);

  const requestHeaders = new Headers(request.headers);
  // A distinct header keeps the page token separate from the client-sent
  // mutation header. Overwriting the mutation header would make every
  // double-submit check compare the cookie with itself and always pass.
  requestHeaders.set(CSRF_PAGE_HEADER_NAME, token);

  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  if (shouldSetToken) {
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
