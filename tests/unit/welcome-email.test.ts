import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildWelcomeEmail } from "../../src/lib/email/welcome-message";

describe("welcome email", () => {
  it("addresses the user by first name", () => {
    const email = buildWelcomeEmail("Maya Lin");

    assert.equal(email.subject, "Welcome to fluxAi");
    assert.match(email.text, /^Hi Maya,/);
    assert.match(email.html, /Hi Maya,/);
  });

  it("points the user to the verification code and the Free plan", () => {
    const email = buildWelcomeEmail("Maya Lin");

    assert.match(email.text, /4-digit code we sent in a separate message/);
    assert.match(email.text, /Your Free plan is active/);
    assert.match(email.html, /Your Free plan is active/);
  });

  it("escapes HTML in the user name", () => {
    const email = buildWelcomeEmail("<img src=x onerror=alert(1)> Attacker");

    assert.ok(!email.html.includes("<img"));
    assert.match(email.html, /Hi &lt;img,/);
  });

  it("falls back to a neutral greeting when the name is blank", () => {
    const email = buildWelcomeEmail("   ");

    assert.match(email.text, /^Hi there,/);
    assert.match(email.html, /Hi there,/);
  });
});
