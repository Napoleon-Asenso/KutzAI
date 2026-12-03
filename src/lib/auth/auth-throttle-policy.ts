export type AuthThrottleScope =
  | "LOGIN_EMAIL"
  | "LOGIN_IP"
  | "SIGNUP_EMAIL"
  | "SIGNUP_IP"
  | "PASSWORD_RESET_EMAIL"
  | "PASSWORD_RESET_IP";

export interface AuthThrottlePolicy {
  maxAttempts: number;
  windowMs: number;
  blockMs: number;
}

export const AUTH_THROTTLE_POLICIES: Record<
  AuthThrottleScope,
  AuthThrottlePolicy
> = {
  LOGIN_EMAIL: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    blockMs: 15 * 60 * 1000,
  },
  LOGIN_IP: {
    maxAttempts: 20,
    windowMs: 15 * 60 * 1000,
    blockMs: 30 * 60 * 1000,
  },
  SIGNUP_EMAIL: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000,
    blockMs: 15 * 60 * 1000,
  },
  SIGNUP_IP: {
    maxAttempts: 20,
    windowMs: 15 * 60 * 1000,
    blockMs: 30 * 60 * 1000,
  },
  PASSWORD_RESET_EMAIL: {
    maxAttempts: 3,
    windowMs: 15 * 60 * 1000,
    blockMs: 30 * 60 * 1000,
  },
  PASSWORD_RESET_IP: {
    maxAttempts: 10,
    windowMs: 15 * 60 * 1000,
    blockMs: 30 * 60 * 1000,
  },
};

export interface AuthThrottleState {
  attempts: number;
  windowStartedAt: Date;
  blockedUntil: Date | null;
}

export interface AuthThrottleDecision {
  blocked: boolean;
  retryAfterSeconds: number;
}

export function getThrottleDecision(
  state: AuthThrottleState | null,
  policy: AuthThrottlePolicy,
  now: Date = new Date()
): AuthThrottleDecision {
  if (!state) {
    return { blocked: false, retryAfterSeconds: 0 };
  }

  if (state.blockedUntil && state.blockedUntil.getTime() > now.getTime()) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((state.blockedUntil.getTime() - now.getTime()) / 1000)
      ),
    };
  }

  if (now.getTime() - state.windowStartedAt.getTime() >= policy.windowMs) {
    return { blocked: false, retryAfterSeconds: 0 };
  }

  return { blocked: false, retryAfterSeconds: 0 };
}

export interface NextAuthThrottleState {
  attempts: number;
  windowStartedAt: Date;
  blockedUntil: Date | null;
}

export function recordThrottleAttempt(
  state: AuthThrottleState | null,
  policy: AuthThrottlePolicy,
  now: Date = new Date()
): NextAuthThrottleState {
  const blockExpired = state?.blockedUntil
    ? state.blockedUntil.getTime() <= now.getTime()
    : false;
  const windowExpired =
    !state ||
    blockExpired ||
    now.getTime() - state.windowStartedAt.getTime() >= policy.windowMs;

  const attempts = windowExpired ? 1 : state.attempts + 1;
  const windowStartedAt = windowExpired ? now : state.windowStartedAt;
  const blockedUntil =
    attempts >= policy.maxAttempts
      ? new Date(now.getTime() + policy.blockMs)
      : null;

  return { attempts, windowStartedAt, blockedUntil };
}
