import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { signupIdempotencyKeySchema } from "../../src/lib/validation/auth";

describe("signup idempotency key", () => {
  it("accepts a generated UUID", () => {
    const result = signupIdempotencyKeySchema.safeParse(randomUUID());
    assert.equal(result.success, true);
  });

  it("rejects a missing or malformed key", () => {
    assert.equal(signupIdempotencyKeySchema.safeParse("").success, false);
    assert.equal(
      signupIdempotencyKeySchema.safeParse("not-a-uuid").success,
      false
    );
    assert.equal(signupIdempotencyKeySchema.safeParse(null).success, false);
  });
});
