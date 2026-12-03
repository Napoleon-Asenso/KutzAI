import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getThrottleDecision,
  recordThrottleAttempt,
  type AuthThrottlePolicy,
} from "../../src/lib/auth/auth-throttle-policy";

describe("auth throttle policy", () => {
  const policy: AuthThrottlePolicy = {
    maxAttempts: 3,
    windowMs: 60_000,
    blockMs: 5 * 60_000,
  };
  const now = new Date("2026-12-03T12:00:00.000Z");

  it("allows the first attempt", () => {
    assert.deepEqual(getThrottleDecision(null, policy, now), {
      blocked: false,
      retryAfterSeconds: 0,
    });
  });

  it("records attempts and blocks at the threshold", () => {
    const first = recordThrottleAttempt(null, policy, now);
    assert.equal(first.attempts, 1);
    assert.equal(first.blockedUntil, null);

    const second = recordThrottleAttempt(
      { ...first, blockedUntil: null },
      policy,
      now
    );
    assert.equal(second.attempts, 2);

    const third = recordThrottleAttempt(
      { ...second, blockedUntil: null },
      policy,
      now
    );
    assert.equal(third.attempts, 3);
    assert.equal(
      third.blockedUntil?.toISOString(),
      new Date(now.getTime() + policy.blockMs).toISOString()
    );

    const decision = getThrottleDecision(third, policy, now);
    assert.equal(decision.blocked, true);
    assert.equal(decision.retryAfterSeconds, policy.blockMs / 1000);
  });

  it("stops blocking after the block expires", () => {
    const state = {
      attempts: 3,
      windowStartedAt: now,
      blockedUntil: new Date(now.getTime() + policy.blockMs),
    };
    assert.equal(
      getThrottleDecision(state, policy, new Date(now.getTime() + policy.blockMs))
        .blocked,
      false
    );
  });

  it("starts a fresh window after the window expires", () => {
    const stale = {
      attempts: 3,
      windowStartedAt: new Date(now.getTime() - policy.windowMs - 1),
      blockedUntil: null,
    };
    const next = recordThrottleAttempt(stale, policy, now);
    assert.equal(next.attempts, 1);
    assert.equal(next.windowStartedAt.toISOString(), now.toISOString());
  });
});
