const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * Renders a notification timestamp as relative time. The caller passes `now`
 * so server and client render the same string during hydration.
 */
export function formatNotificationTime(
  createdAt: string,
  now: number
): string {
  const timestamp = Date.parse(createdAt);
  if (Number.isNaN(timestamp)) {
    return "";
  }

  const elapsed = Math.max(0, now - timestamp);

  if (elapsed < MINUTE_MS) {
    return "Just now";
  }

  if (elapsed < HOUR_MS) {
    const minutes = Math.floor(elapsed / MINUTE_MS);
    return `${minutes}m ago`;
  }

  if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    return `${hours}h ago`;
  }

  const days = Math.floor(elapsed / DAY_MS);
  if (days < 7) {
    return `${days}d ago`;
  }

  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}
