import "server-only";
import { createHmac } from "node:crypto";
import { AuthThrottleKeyType } from "@prisma/client";
import {
  AUTH_THROTTLE_POLICIES,
  getThrottleDecision,
  recordThrottleAttempt,
  type AuthThrottleDecision,
  type AuthThrottleScope,
} from "@/lib/auth/auth-throttle-policy";
import { getServerEnv } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/observability/logger";

const KEY_TYPES: Record<AuthThrottleScope, AuthThrottleKeyType> = {
  LOGIN_EMAIL: AuthThrottleKeyType.LOGIN_EMAIL,
  LOGIN_IP: AuthThrottleKeyType.LOGIN_IP,
  SIGNUP_EMAIL: AuthThrottleKeyType.SIGNUP_EMAIL,
  SIGNUP_IP: AuthThrottleKeyType.SIGNUP_IP,
  PASSWORD_RESET_EMAIL: AuthThrottleKeyType.PASSWORD_RESET_EMAIL,
  PASSWORD_RESET_IP: AuthThrottleKeyType.PASSWORD_RESET_IP,
};

export function hashThrottleValue(value: string): string {
  return createHmac("sha256", getServerEnv().AUTH_SECRET)
    .update(value)
    .digest("hex");
}

function logKeyPrefix(value: string): string {
  return hashThrottleValue(value).slice(0, 12);
}

export async function checkAuthThrottle(
  scope: AuthThrottleScope,
  value: string,
  correlationId: string
): Promise<AuthThrottleDecision> {
  const keyType = KEY_TYPES[scope];
  const keyHash = hashThrottleValue(value);
  const state = await prisma.authThrottle.findUnique({
    where: { keyType_keyHash: { keyType, keyHash } },
    select: {
      attempts: true,
      windowStartedAt: true,
      blockedUntil: true,
    },
  });

  const decision = getThrottleDecision(
    state,
    AUTH_THROTTLE_POLICIES[scope]
  );

  if (decision.blocked) {
    logEvent("warn", "Auth throttle blocked a request", {
      correlationId,
      scope,
      keyPrefix: keyHash.slice(0, 12),
      retryAfterSeconds: decision.retryAfterSeconds,
    });
  }

  return decision;
}

export async function recordAuthThrottleAttempt(
  scope: AuthThrottleScope,
  value: string,
  correlationId: string
): Promise<void> {
  const keyType = KEY_TYPES[scope];
  const keyHash = hashThrottleValue(value);
  const policy = AUTH_THROTTLE_POLICIES[scope];
  const now = new Date();

  const next = await prisma.$transaction(async (tx) => {
    const state = await tx.authThrottle.findUnique({
      where: { keyType_keyHash: { keyType, keyHash } },
      select: {
        attempts: true,
        windowStartedAt: true,
        blockedUntil: true,
      },
    });

    const computed = recordThrottleAttempt(state, policy, now);
    await tx.authThrottle.upsert({
      where: { keyType_keyHash: { keyType, keyHash } },
      create: {
        keyType,
        keyHash,
        attempts: computed.attempts,
        windowStartedAt: computed.windowStartedAt,
        lastAttemptAt: now,
        blockedUntil: computed.blockedUntil,
      },
      update: {
        attempts: computed.attempts,
        windowStartedAt: computed.windowStartedAt,
        lastAttemptAt: now,
        blockedUntil: computed.blockedUntil,
      },
    });
    return computed;
  });

  if (next.blockedUntil && next.blockedUntil.getTime() > now.getTime()) {
    logEvent("warn", "Auth throttle activated", {
      correlationId,
      scope,
      keyPrefix: keyHash.slice(0, 12),
      blockedUntil: next.blockedUntil.toISOString(),
    });
  }
}

export async function clearAuthThrottle(
  scope: AuthThrottleScope,
  value: string
): Promise<void> {
  await prisma.authThrottle.deleteMany({
    where: {
      keyType: KEY_TYPES[scope],
      keyHash: hashThrottleValue(value),
    },
  });
}

export async function checkLoginThrottle(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<AuthThrottleDecision> {
  const [email, ip] = await Promise.all([
    checkAuthThrottle("LOGIN_EMAIL", normalizedEmail, correlationId),
    checkAuthThrottle("LOGIN_IP", clientIp, correlationId),
  ]);

  if (email.blocked || ip.blocked) {
    logEvent("warn", "Login blocked by throttle", {
      correlationId,
      emailKeyPrefix: logKeyPrefix(normalizedEmail),
      ipKeyPrefix: logKeyPrefix(clientIp),
      emailBlocked: email.blocked,
      ipBlocked: ip.blocked,
    });
    return {
      blocked: true,
      retryAfterSeconds: Math.max(
        email.retryAfterSeconds,
        ip.retryAfterSeconds
      ),
    };
  }

  return { blocked: false, retryAfterSeconds: 0 };
}

export async function recordLoginFailure(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<void> {
  await Promise.all([
    recordAuthThrottleAttempt("LOGIN_EMAIL", normalizedEmail, correlationId),
    recordAuthThrottleAttempt("LOGIN_IP", clientIp, correlationId),
  ]);
  logEvent("warn", "Login failed", {
    correlationId,
    emailKeyPrefix: logKeyPrefix(normalizedEmail),
    ipKeyPrefix: logKeyPrefix(clientIp),
  });
}

export async function clearLoginEmailThrottle(
  normalizedEmail: string
): Promise<void> {
  await clearAuthThrottle("LOGIN_EMAIL", normalizedEmail);
}

export async function checkPasswordResetThrottle(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<AuthThrottleDecision> {
  const [email, ip] = await Promise.all([
    checkAuthThrottle("PASSWORD_RESET_EMAIL", normalizedEmail, correlationId),
    checkAuthThrottle("PASSWORD_RESET_IP", clientIp, correlationId),
  ]);

  if (email.blocked || ip.blocked) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(
        email.retryAfterSeconds,
        ip.retryAfterSeconds
      ),
    };
  }

  return { blocked: false, retryAfterSeconds: 0 };
}

export async function recordPasswordResetRequest(
  clientIp: string,
  correlationId: string
): Promise<void> {
  // A successful request does not spend the per-email failure budget. The IP
  // cost still limits reset mail sent from one source.
  await recordAuthThrottleAttempt(
    "PASSWORD_RESET_IP",
    clientIp,
    correlationId
  );
}

export async function recordPasswordResetFailure(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<void> {
  await Promise.all([
    recordAuthThrottleAttempt(
      "PASSWORD_RESET_EMAIL",
      normalizedEmail,
      correlationId
    ),
    recordAuthThrottleAttempt("PASSWORD_RESET_IP", clientIp, correlationId),
  ]);
}

export async function recordPasswordResetCompletionFailure(
  normalizedEmail: string | null,
  clientIp: string,
  correlationId: string
): Promise<void> {
  const charges = [
    recordAuthThrottleAttempt("PASSWORD_RESET_IP", clientIp, correlationId),
  ];

  if (normalizedEmail) {
    charges.push(
      recordAuthThrottleAttempt(
        "PASSWORD_RESET_EMAIL",
        normalizedEmail,
        correlationId
      )
    );
  }

  await Promise.all(charges);
  logEvent("warn", "Password reset completion failed", {
    correlationId,
    emailKeyPrefix: normalizedEmail
      ? logKeyPrefix(normalizedEmail)
      : undefined,
    ipKeyPrefix: logKeyPrefix(clientIp),
  });
}

export async function clearPasswordResetEmailThrottle(
  normalizedEmail: string
): Promise<void> {
  await clearAuthThrottle("PASSWORD_RESET_EMAIL", normalizedEmail);
}

export async function clearPasswordResetIpThrottle(
  clientIp: string
): Promise<void> {
  await clearAuthThrottle("PASSWORD_RESET_IP", clientIp);
}

export async function checkSignupThrottle(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<AuthThrottleDecision> {
  const [email, ip] = await Promise.all([
    checkAuthThrottle("SIGNUP_EMAIL", normalizedEmail, correlationId),
    checkAuthThrottle("SIGNUP_IP", clientIp, correlationId),
  ]);

  if (email.blocked || ip.blocked) {
    return {
      blocked: true,
      retryAfterSeconds: Math.max(
        email.retryAfterSeconds,
        ip.retryAfterSeconds
      ),
    };
  }

  return { blocked: false, retryAfterSeconds: 0 };
}

export async function recordSignupFailure(
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<void> {
  await Promise.all([
    recordAuthThrottleAttempt("SIGNUP_EMAIL", normalizedEmail, correlationId),
    recordAuthThrottleAttempt("SIGNUP_IP", clientIp, correlationId),
  ]);
  logEvent("warn", "Signup failed", {
    correlationId,
    emailKeyPrefix: logKeyPrefix(normalizedEmail),
    ipKeyPrefix: logKeyPrefix(clientIp),
  });
}
