import "server-only";

export const EMAIL_VERIFICATION_CODE_TTL_MS = 10 * 60 * 1000;
export const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
export const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;

export function getVerificationCodeExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + EMAIL_VERIFICATION_CODE_TTL_MS);
}

export function isVerificationCodeExpired(
  expiresAt: Date,
  now: Date = new Date()
): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export function getVerificationResendCooldownRemainingMs(
  sentAt: Date | null,
  now: Date = new Date()
): number {
  if (!sentAt) {
    return 0;
  }

  const elapsedMs = now.getTime() - sentAt.getTime();
  return Math.min(
    EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
    Math.max(0, EMAIL_VERIFICATION_RESEND_COOLDOWN_MS - elapsedMs)
  );
}

export function hasReachedVerificationAttemptLimit(attempts: number): boolean {
  return attempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS;
}
