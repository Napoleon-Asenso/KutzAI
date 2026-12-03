export const SESSION_IDLE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const SESSION_ABSOLUTE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const SESSION_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

export type SessionExpiryReason = "expired" | "idle" | "absolute";

export interface SessionAge {
  expiresAt: Date;
  createdAt: Date;
  lastUsedAt: Date;
  now?: Date;
}

export function getSessionExpiryReason({
  expiresAt,
  createdAt,
  lastUsedAt,
  now = new Date(),
}: SessionAge): SessionExpiryReason | null {
  if (expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }

  if (lastUsedAt.getTime() + SESSION_IDLE_TTL_MS <= now.getTime()) {
    return "idle";
  }

  if (createdAt.getTime() + SESSION_ABSOLUTE_TTL_MS <= now.getTime()) {
    return "absolute";
  }

  return null;
}

export function shouldRefreshSession(
  lastUsedAt: Date,
  now: Date = new Date()
): boolean {
  return now.getTime() - lastUsedAt.getTime() >= SESSION_REFRESH_INTERVAL_MS;
}
