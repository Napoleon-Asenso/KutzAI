import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CSRF_HEADER_NAME,
  CSRF_PAGE_HEADER_NAME,
  createCsrfToken,
  getCsrfCookieOptions,
  isCredentialEntryPath,
  shouldRotateCsrfTokenBeforeLogin,
  verifyCsrfToken,
} from "../../src/lib/security/csrf-token";

describe("CSRF token", () => {
  const secret = "fluxai-test-secret-that-is-at-least-32-chars";

  it("creates a signed token that verifies", async () => {
    const token = await createCsrfToken(secret);
    assert.match(token, /^[a-f0-9]{64}\.[a-f0-9]{64}$/);
    assert.equal(await verifyCsrfToken(token, secret), true);
  });

  it("rejects a tampered nonce or signature", async () => {
    const token = await createCsrfToken(secret);
    const [nonce, signature] = token.split(".");
    assert.ok(nonce);
    assert.ok(signature);

    const tamperedNonce = `${
      nonce[0] === "0" ? "1" : "0"
    }${nonce.slice(1)}.${signature}`;
    const tamperedSignature = `${nonce}.${
      signature[0] === "0" ? "1" : "0"
    }${signature.slice(1)}`;

    assert.equal(await verifyCsrfToken(tamperedNonce, secret), false);
    assert.equal(await verifyCsrfToken(tamperedSignature, secret), false);
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await createCsrfToken(secret);
    assert.equal(
      await verifyCsrfToken(
        token,
        "a-different-secret-that-is-also-32-chars"
      ),
      false
    );
  });

  it("rejects malformed tokens", async () => {
    assert.equal(await verifyCsrfToken("", secret), false);
    assert.equal(await verifyCsrfToken("not-a-token", secret), false);
    assert.equal(await verifyCsrfToken("a.b.c", secret), false);
  });

  it("uses secure, HTTP-only, same-site cookie options", () => {
    const options = getCsrfCookieOptions(true);
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.path, "/");
  });

  it("keeps the page token header separate from the mutation header", () => {
    // Middleware sets the page header on every request. If it were the same
    // name a route handler reads, the double-submit check would compare the
    // cookie with itself and always pass.
    assert.notEqual(CSRF_PAGE_HEADER_NAME, CSRF_HEADER_NAME);
    assert.equal(CSRF_HEADER_NAME, "x-fluxai-csrf");
    assert.equal(CSRF_PAGE_HEADER_NAME, "x-fluxai-csrf-page");
  });

  it("rotates the CSRF token on every credential entry page", () => {
    assert.equal(isCredentialEntryPath("/login"), true);
    assert.equal(isCredentialEntryPath("/login/forgot-password"), true);
    assert.equal(isCredentialEntryPath("/login/reset-password"), true);
    assert.equal(isCredentialEntryPath("/dashboard"), false);
    assert.equal(isCredentialEntryPath("/login/other"), false);
  });

  it("rotates before login only on full document loads", () => {
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "GET",
        pathname: "/login",
        fetchDest: "document",
        accept: "text/html",
      }),
      true
    );
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "GET",
        pathname: "/login",
        fetchDest: "empty",
        accept: "text/x-component",
      }),
      false
    );
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "GET",
        pathname: "/login/reset-password",
        fetchDest: null,
        accept: "text/html,application/xhtml+xml",
      }),
      true
    );
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "GET",
        pathname: "/login/reset-password",
        fetchDest: null,
        accept: "text/x-component",
      }),
      false
    );
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "POST",
        pathname: "/login",
        fetchDest: "document",
        accept: "text/html",
      }),
      false
    );
    assert.equal(
      shouldRotateCsrfTokenBeforeLogin({
        method: "GET",
        pathname: "/dashboard",
        fetchDest: "document",
        accept: "text/html",
      }),
      false
    );
  });
});
