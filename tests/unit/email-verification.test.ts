import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EMAIL_VERIFICATION_CODE_LENGTH,
  generateEmailVerificationCode,
} from "../../src/lib/auth/verification-code";
import {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  EMAIL_VERIFICATION_MAX_ATTEMPTS,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  getVerificationCodeExpiry,
  getVerificationResendCooldownRemainingMs,
  hasReachedVerificationAttemptLimit,
  isVerificationCodeExpired,
} from "../../src/lib/auth/verification-policy";
import {
  getTrustedSmtpCaCertificates,
  NodemailerEmailProvider,
} from "../../src/lib/providers/email/nodemailer-email-provider";
import { emailVerificationSchema } from "../../src/lib/validation/auth";

describe("email verification code", () => {
  it("generates 4-digit numeric codes", () => {
    for (let index = 0; index < 200; index += 1) {
      const code = generateEmailVerificationCode();

      assert.equal(code.length, EMAIL_VERIFICATION_CODE_LENGTH);
      assert.match(code, /^\d{4}$/);
    }
  });

  it("generates a fresh code for each request", () => {
    const codes = new Set(
      Array.from({ length: 100 }, () => generateEmailVerificationCode())
    );

    assert.ok(codes.size > 50);
  });

  it("accepts only 4-digit codes and trims surrounding spaces", () => {
    assert.equal(
      emailVerificationSchema.safeParse({ code: "0000" }).success,
      true
    );
    assert.equal(
      emailVerificationSchema.safeParse({ code: "  1234  " }).success,
      true
    );
    assert.equal(
      emailVerificationSchema.safeParse({ code: "123" }).success,
      false
    );
    assert.equal(
      emailVerificationSchema.safeParse({ code: "12345" }).success,
      false
    );
    assert.equal(
      emailVerificationSchema.safeParse({ code: "abcd" }).success,
      false
    );
    assert.equal(emailVerificationSchema.safeParse({ code: "" }).success, false);
  });
});

describe("nodemailer email provider", () => {
  it("rejects non-SMTP connection URLs", () => {
    assert.throws(
      () =>
        new NodemailerEmailProvider({
          connectionUrl: "https://smtp.example.com",
          from: "fluxAi <no-reply@example.com>",
        }),
      /smtp:\/\/ or smtps:\/\//
    );
  });

  it("trusts bundled and OS certificate roots without disabling verification", () => {
    const certificates = getTrustedSmtpCaCertificates();

    assert.ok(certificates, "expected CA certificates on this Node version");
    assert.ok(certificates.length > 0);
  });
});

describe("email verification policy", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");

  it("computes verification code expiry from the configured TTL window", () => {
    const expiresAt = getVerificationCodeExpiry(now);
    assert.equal(
      expiresAt.getTime() - now.getTime(),
      EMAIL_VERIFICATION_CODE_TTL_MS
    );
    assert.equal(isVerificationCodeExpired(expiresAt, now), false);
    assert.equal(isVerificationCodeExpired(expiresAt, expiresAt), true);
  });

  it("treats a code as expired at its exact expiry time", () => {
    assert.equal(isVerificationCodeExpired(now, now), true);
    assert.equal(
      isVerificationCodeExpired(new Date(now.getTime() + 1), now),
      false
    );
  });

  it("enforces a full resend cooldown for a new message", () => {
    assert.equal(
      getVerificationResendCooldownRemainingMs(now, now),
      EMAIL_VERIFICATION_RESEND_COOLDOWN_MS
    );
    assert.equal(
      getVerificationResendCooldownRemainingMs(
        new Date(now.getTime() - 30_000),
        now
      ),
      30_000
    );
    assert.equal(
      getVerificationResendCooldownRemainingMs(
        new Date(now.getTime() - EMAIL_VERIFICATION_RESEND_COOLDOWN_MS),
        now
      ),
      0
    );
    assert.equal(getVerificationResendCooldownRemainingMs(null, now), 0);
  });

  it("blocks verification after the configured number of failed attempts", () => {
    assert.equal(hasReachedVerificationAttemptLimit(0), false);
    assert.equal(
      hasReachedVerificationAttemptLimit(EMAIL_VERIFICATION_MAX_ATTEMPTS - 1),
      false
    );
    assert.equal(
      hasReachedVerificationAttemptLimit(EMAIL_VERIFICATION_MAX_ATTEMPTS),
      true
    );
    assert.equal(
      hasReachedVerificationAttemptLimit(EMAIL_VERIFICATION_MAX_ATTEMPTS + 1),
      true
    );
  });
});
