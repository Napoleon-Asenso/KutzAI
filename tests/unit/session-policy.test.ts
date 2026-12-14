import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  getNextSessionExpiry,
  getSessionExpiryReason,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  SESSION_REFRESH_INTERVAL_MS,
  shouldRefreshSession,
} from "../../src/lib/auth/session-policy";

describe("session policy", () => {
  const now = new Date("2026-12-03T12:00:00.000Z");

  it("keeps a recently used session alive", () => {
    assert.equal(
      getSessionExpiryReason({
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        lastUsedAt: new Date(now.getTime() - 60 * 1000),
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        now,
      }),
      null
    );
  });

  it("expires a session at its stored expiry", () => {
    assert.equal(
      getSessionExpiryReason({
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        lastUsedAt: new Date(now.getTime() - 60 * 1000),
        expiresAt: now,
        now,
      }),
      "expired"
    );
  });

  it("expires an idle session", () => {
    assert.equal(
      getSessionExpiryReason({
        createdAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        lastUsedAt: new Date(now.getTime() - SESSION_IDLE_TTL_MS),
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        now,
      }),
      "idle"
    );
  });

  it("expires a session at the absolute age limit", () => {
    assert.equal(
      getSessionExpiryReason({
        createdAt: new Date(now.getTime() - SESSION_ABSOLUTE_TTL_MS),
        lastUsedAt: new Date(now.getTime() - 60 * 1000),
        expiresAt: new Date(now.getTime() + 24 * 60 * 60 * 1000),
        now,
      }),
      "absolute"
    );
  });

  it("refreshes only after the refresh interval", () => {
    assert.equal(
      shouldRefreshSession(new Date(now.getTime() - 60 * 1000), now),
      false
    );
    assert.equal(
      shouldRefreshSession(
        new Date(now.getTime() - SESSION_REFRESH_INTERVAL_MS),
        now
      ),
      true
    );
  });

  it("never refreshes a session past its absolute lifetime", () => {
    const freshCreatedAt = new Date(now.getTime() - 60 * 1000);
    assert.equal(
      getNextSessionExpiry(freshCreatedAt, now).getTime(),
      now.getTime() + SESSION_IDLE_TTL_MS
    );

    const oldCreatedAt = new Date(
      now.getTime() - SESSION_ABSOLUTE_TTL_MS + 60 * 1000
    );
    assert.equal(
      getNextSessionExpiry(oldCreatedAt, now).getTime(),
      oldCreatedAt.getTime() + SESSION_ABSOLUTE_TTL_MS
    );
  });
});
