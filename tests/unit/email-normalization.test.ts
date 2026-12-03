import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loginSchema, signupSchema } from "../../src/lib/validation/auth";
import { normalizeEmail } from "../../src/lib/validation/fields";

describe("email normalization", () => {
  it("trims and lowercases an email address", () => {
    assert.equal(
      normalizeEmail("  Maya.Lin@Example.COM  "),
      "maya.lin@example.com"
    );
  });

  it("normalizes signup emails before validation", () => {
    const result = signupSchema.safeParse({
      name: "Maya Lin",
      email: "  Maya.Lin@Example.COM ",
      password: "Password1!",
    });

    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.email, "maya.lin@example.com");
    }
  });

  it("normalizes login emails before lookup", () => {
    const result = loginSchema.safeParse({
      email: "  Maya.Lin@Example.COM ",
      password: "Password1!",
    });

    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.email, "maya.lin@example.com");
    }
  });

  it("still rejects an invalid email after normalization", () => {
    const result = signupSchema.safeParse({
      name: "Maya Lin",
      email: "  Maya.Lin@Example ",
      password: "Password1!",
    });

    assert.equal(result.success, false);
  });
});
