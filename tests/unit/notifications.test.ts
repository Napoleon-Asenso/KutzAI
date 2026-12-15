import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatNotificationTime } from "../../src/lib/notifications/format";
import {
  PROJECT_SEARCH_MAX_LENGTH,
  PROJECT_SEARCH_MIN_LENGTH,
  projectSearchQuerySchema,
} from "../../src/lib/validation/project-search";

describe("notification timestamps", () => {
  const now = Date.parse("2026-12-14T12:00:00.000Z");

  it("shows recent events as just now", () => {
    assert.equal(
      formatNotificationTime("2026-12-14T11:59:30.000Z", now),
      "Just now"
    );
  });

  it("never renders a negative elapsed time for clock skew", () => {
    assert.equal(
      formatNotificationTime("2026-12-14T12:05:00.000Z", now),
      "Just now"
    );
  });

  it("renders minutes, hours, and days", () => {
    assert.equal(formatNotificationTime("2026-12-14T11:55:00.000Z", now), "5m ago");
    assert.equal(formatNotificationTime("2026-12-14T09:00:00.000Z", now), "3h ago");
    assert.equal(formatNotificationTime("2026-12-12T12:00:00.000Z", now), "2d ago");
  });

  it("returns an empty string for an unparseable timestamp", () => {
    assert.equal(formatNotificationTime("not-a-date", now), "");
  });
});

describe("project search query schema", () => {
  it("trims the term before matching", () => {
    const parsed = projectSearchQuerySchema.parse({ q: "  podcast  " });
    assert.equal(parsed.q, "podcast");
  });

  it("rejects terms shorter than the minimum length", () => {
    assert.equal(
      projectSearchQuerySchema.safeParse({ q: "a" }).success,
      false
    );
  });

  it("rejects whitespace-only terms", () => {
    assert.equal(
      projectSearchQuerySchema.safeParse({ q: "   " }).success,
      false
    );
  });

  it("rejects terms longer than the maximum length", () => {
    assert.equal(
      projectSearchQuerySchema.safeParse({
        q: "a".repeat(PROJECT_SEARCH_MAX_LENGTH + 1),
      }).success,
      false
    );
  });

  it("accepts a term at the minimum and maximum length", () => {
    assert.equal(
      projectSearchQuerySchema.safeParse({
        q: "a".repeat(PROJECT_SEARCH_MIN_LENGTH),
      }).success,
      true
    );
    assert.equal(
      projectSearchQuerySchema.safeParse({
        q: "a".repeat(PROJECT_SEARCH_MAX_LENGTH),
      }).success,
      true
    );
  });
});
