import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const projectRoot = fileURLToPath(new URL("../..", import.meta.url));
const srcRoot = join(projectRoot, "src");

function readSource(relativePath: string): string {
  return readFileSync(join(projectRoot, relativePath), "utf8");
}

describe("password transport", () => {
  it("submits every auth form with POST, never GET", () => {
    const forms = [
      "src/components/auth/LoginForm.tsx",
      "src/components/auth/SignupForm.tsx",
      "src/components/auth/EmailVerificationCard.tsx",
      "src/components/auth/ForgotPasswordForm.tsx",
      "src/components/auth/ResetPasswordForm.tsx",
      "src/components/onboarding/OnboardingFlow.tsx",
    ];

    for (const file of forms) {
      const formTags = readSource(file).match(/<form\b[^>]*>/g) ?? [];
      assert.ok(formTags.length > 0, `${file} must contain a form`);

      for (const tag of formTags) {
        assert.doesNotMatch(
          tag,
          /method\s*=\s*["']get["']/i,
          `${file} must never submit credentials with GET`
        );
        assert.match(
          tag,
          /action=\{[^}]+\}/,
          `${file} must submit through a Server Action (POST)`
        );
      }
    }
  });

  it("never places password values in a URL query string", () => {
    const sourceFiles = readdirSync(srcRoot, { recursive: true })
      .filter((entry): entry is string => typeof entry === "string")
      .filter((entry) => /\.(ts|tsx)$/.test(entry));

    for (const file of sourceFiles) {
      const source = readFileSync(join(srcRoot, file), "utf8");
      assert.doesNotMatch(
        source,
        /[?&]password=/i,
        `${file} contains a password URL parameter`
      );
    }
  });
});
