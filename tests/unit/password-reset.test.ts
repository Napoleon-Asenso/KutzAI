import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  generatePasswordResetToken,
  getPasswordResetExpiry,
  hashPasswordResetToken,
  PASSWORD_RESET_TOKEN_TTL_MS,
} from "../../src/lib/auth/password-reset";
import {
  PASSWORD_RESET_TOKEN_PATTERN,
  isPasswordResetTokenExpired,
} from "../../src/lib/auth/password-reset-policy";
import { buildPasswordResetEmail } from "../../src/lib/email/password-reset-message";
import {
  passwordResetRequestSchema,
  passwordResetSchema,
} from "../../src/lib/validation/auth";

describe("password reset token", () => {
  it("generates 64-character hexadecimal tokens", () => {
    for (let index = 0; index < 25; index += 1) {
      const token = generatePasswordResetToken();
      assert.match(token, PASSWORD_RESET_TOKEN_PATTERN);
    }
  });

  it("generates unique tokens", () => {
    const tokens = new Set(
      Array.from({ length: 100 }, () => generatePasswordResetToken())
    );
    assert.equal(tokens.size, 100);
  });

  it("stores only a deterministic hash", () => {
    const token = generatePasswordResetToken();
    const hash = hashPasswordResetToken(token);
    assert.match(hash, /^[a-f0-9]{64}$/);
    assert.notEqual(hash, token);
    assert.equal(hash, hashPasswordResetToken(token));
  });

  it("expires exactly at the TTL boundary", () => {
    const now = new Date("2026-12-03T12:00:00.000Z");
    const expiry = getPasswordResetExpiry(now);
    assert.equal(
      expiry.toISOString(),
      new Date(now.getTime() + PASSWORD_RESET_TOKEN_TTL_MS).toISOString()
    );
    assert.equal(isPasswordResetTokenExpired(expiry, expiry), true);
    assert.equal(
      isPasswordResetTokenExpired(expiry, new Date(expiry.getTime() - 1)),
      false
    );
  });
});

describe("password reset validation", () => {
  it("normalizes the request email", () => {
    const parsed = passwordResetRequestSchema.safeParse({
      email: "  Maya@Example.COM ",
    });
    assert.equal(parsed.success, true);
    if (parsed.success) {
      assert.equal(parsed.data.email, "maya@example.com");
    }
  });

  it("requires matching passwords and a valid token", () => {
    const token = generatePasswordResetToken();
    const success = passwordResetSchema.safeParse({
      token,
      password: "Password1!",
      confirmPassword: "Password1!",
    });
    assert.equal(success.success, true);

    const mismatch = passwordResetSchema.safeParse({
      token,
      password: "Password1!",
      confirmPassword: "Password2!",
    });
    assert.equal(mismatch.success, false);

    const badToken = passwordResetSchema.safeParse({
      token: "not-a-token",
      password: "Password1!",
      confirmPassword: "Password1!",
    });
    assert.equal(badToken.success, false);
  });
});

describe("password reset email", () => {
  it("includes the one-time link and expiry", () => {
    const url = "https://app.example.com/login/reset-password?token=abc123";
    const email = buildPasswordResetEmail(url, 30);
    assert.equal(email.subject, "Reset your fluxAi password");
    assert.match(email.text, /https:\/\/app\.example\.com/);
    assert.match(email.text, /expires in 30 minutes/);
    assert.match(email.html, /href="https:\/\/app\.example\.com/);
  });
});
