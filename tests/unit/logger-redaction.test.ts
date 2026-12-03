import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { redactLogData } from "../../src/lib/observability/logger";

const BCRYPT_HASH =
  "$2b$12$mkBLeH7Efryrk7Cvy/Yzk.iPdiKTlxUXVxXkDnna.1QOuPP3df/xO";

describe("log redaction", () => {
  it("redacts password keys at every depth and casing", () => {
    const redacted = redactLogData({
      email: "maya@example.com",
      password: "hunter2",
      nested: {
        newPassword: "hunter3",
        passwordHash: BCRYPT_HASH,
        confirm_password: "hunter4",
        emailVerificationCodeHash: BCRYPT_HASH,
      },
      list: [{ passphrase: "hunter5", safe: "kept" }],
    });

    assert.deepEqual(redacted, {
      email: "maya@example.com",
      password: "[REDACTED]",
      nested: {
        newPassword: "[REDACTED]",
        passwordHash: "[REDACTED]",
        confirm_password: "[REDACTED]",
        emailVerificationCodeHash: "[REDACTED]",
      },
      list: [{ passphrase: "[REDACTED]", safe: "kept" }],
    });
  });

  it("redacts bcrypt hashes embedded in free-form strings", () => {
    const redacted = redactLogData({
      detail: `Login failed for ${BCRYPT_HASH}`,
    });

    assert.deepEqual(redacted, { detail: "Login failed for [REDACTED]" });
  });

  it("redacts passwords embedded in URLs", () => {
    const redacted = redactLogData({
      callbackUrl:
        "https://user:hunter2@example.com/path?email=a&password=hunter2#frag",
    });

    assert.deepEqual(redacted, {
      callbackUrl:
        "https://user:[REDACTED]@example.com/path?email=a&password=[REDACTED]#frag",
    });
  });

  it("still redacts tokens and authorization headers", () => {
    const redacted = redactLogData({
      token: "abc",
      authorization: "Bearer abc",
      cookie: "session=abc",
      errorCode: "AUTH_FAILED",
    });

    assert.deepEqual(redacted, {
      token: "[REDACTED]",
      authorization: "[REDACTED]",
      cookie: "[REDACTED]",
      errorCode: "AUTH_FAILED",
    });
  });
});
