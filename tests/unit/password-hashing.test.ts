import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  hashPassword,
  PASSWORD_BCRYPT_COST,
  verifyPassword,
} from "../../src/lib/auth/password";

const PASSWORD = "Correct-Horse-Battery-Staple-9";
const BCRYPT_SALT_LENGTH = 22;
const BCRYPT_PREFIX_LENGTH = 7; // $2b$12$

describe("password hashing", () => {
  it("uses bcrypt with a cost factor of 12", async () => {
    const hash = await hashPassword(PASSWORD);

    assert.equal(PASSWORD_BCRYPT_COST, 12);
    assert.match(hash, /^\$2[aby]\$12\$/);
  });

  it("salts every hash so identical passwords produce different hashes", async () => {
    const first = await hashPassword(PASSWORD);
    const second = await hashPassword(PASSWORD);

    assert.notEqual(first, second);
    assert.notEqual(
      first.slice(0, BCRYPT_PREFIX_LENGTH + BCRYPT_SALT_LENGTH),
      second.slice(0, BCRYPT_PREFIX_LENGTH + BCRYPT_SALT_LENGTH)
    );
  });

  it("never stores or returns the plaintext password", async () => {
    const hash = await hashPassword(PASSWORD);

    assert.equal(hash.includes(PASSWORD), false);
  });

  it("verifies the correct password and rejects a wrong one", async () => {
    const hash = await hashPassword(PASSWORD);

    assert.equal(await verifyPassword(PASSWORD, hash), true);
    assert.equal(await verifyPassword(`${PASSWORD}x`, hash), false);
  });

  it("rejects fast digests such as SHA-256", async () => {
    const sha256Digest =
      "5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8";

    assert.equal(await verifyPassword(PASSWORD, sha256Digest), false);
  });
});
