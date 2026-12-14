import "server-only";
import { after } from "next/server";
import { hashPassword } from "@/lib/auth/password";
import {
  generatePasswordResetToken,
  getPasswordResetExpiry,
  hashPasswordResetToken,
  PASSWORD_RESET_TOKEN_TTL_MS,
} from "@/lib/auth/password-reset";
import { isPasswordResetTokenExpired } from "@/lib/auth/password-reset-policy";
import { clearSessionCookies } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";
import { buildPasswordResetEmail } from "@/lib/email/password-reset-message";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getEmailProvider } from "@/lib/providers/email";
import { ActionResult, fail, ok } from "@/lib/validation/errors";
import {
  PasswordResetInput,
  PasswordResetRequestInput,
} from "@/lib/validation/auth";
import { normalizeEmail } from "@/lib/validation/fields";
import {
  checkAuthThrottle,
  checkPasswordResetThrottle,
  clearLoginEmailThrottle,
  clearPasswordResetEmailThrottle,
  clearPasswordResetIpThrottle,
  hashThrottleValue,
  recordPasswordResetCompletionFailure,
  recordPasswordResetFailure,
  recordPasswordResetRequest,
} from "@/server/services/auth-throttle-service";
import { consumePasswordResetToken } from "@/server/services/password-reset-store";

const EXPIRY_MINUTES = Math.round(PASSWORD_RESET_TOKEN_TTL_MS / 60_000);

function buildResetUrl(token: string): string {
  const { APP_URL } = getServerEnv();
  const url = new URL("/login", APP_URL);
  url.searchParams.set("mode", "reset");
  url.searchParams.set("token", token);
  return url.toString();
}

async function sendResetEmail(
  userId: string,
  email: string,
  tokenHash: string,
  resetUrl: string,
  correlationId: string
): Promise<void> {
  try {
    const message = buildPasswordResetEmail(resetUrl, EXPIRY_MINUTES);
    await getEmailProvider().send({
      to: email,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    logEvent("info", "Password reset email sent", {
      correlationId,
      userId,
    });
  } catch (err) {
    await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
    logEvent("error", "Password reset email delivery failed", {
      correlationId,
      userId,
      errorCode: "PASSWORD_RESET_EMAIL_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
  }
}

export async function requestPasswordReset(
  input: PasswordResetRequestInput,
  clientIp: string
): Promise<ActionResult<{ submitted: true }>> {
  const correlationId = createCorrelationId();
  const normalizedEmail = normalizeEmail(input.email);

  try {
    const throttle = await checkPasswordResetThrottle(
      normalizedEmail,
      clientIp,
      correlationId
    );

    if (throttle.blocked) {
      logEvent("warn", "Password reset request throttled", {
        correlationId,
        retryAfterSeconds: throttle.retryAfterSeconds,
      });
      return ok({ submitted: true });
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true, email: true, passwordHash: true },
    });

    if (!user || !user.passwordHash) {
      // Only failures consume the per-email budget. A successful request may
      // still cost an IP attempt so reset mail cannot be used to spam inboxes.
      await recordPasswordResetFailure(
        normalizedEmail,
        clientIp,
        correlationId
      );
      logEvent("info", "Password reset requested for unknown account", {
        correlationId,
      });
      return ok({ submitted: true });
    }

    await recordPasswordResetRequest(clientIp, correlationId);

    const token = generatePasswordResetToken();
    const tokenHash = hashPasswordResetToken(token);
    const expiresAt = getPasswordResetExpiry();

    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.deleteMany({
        where: { expiresAt: { lte: new Date() } },
      });
      await tx.passwordResetToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      });
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash,
          expiresAt,
          requestedIpHash: hashThrottleValue(clientIp),
        },
      });
    });

    const resetUrl = buildResetUrl(token);
    try {
      after(async () => {
        await sendResetEmail(
          user.id,
          user.email,
          tokenHash,
          resetUrl,
          correlationId
        );
      });
    } catch (err) {
      await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
      logEvent("error", "Could not schedule password reset email", {
        correlationId,
        userId: user.id,
        errorCode: "PASSWORD_RESET_SCHEDULE_FAILED",
        detail: err instanceof Error ? err.name : "unknown",
      });
    }

    return ok({ submitted: true });
  } catch (err) {
    logEvent("error", "Password reset request failed", {
      correlationId,
      errorCode: "PASSWORD_RESET_FAILED",
      detail: err instanceof Error ? err.message : "unknown",
    });
    return fail(
      "PASSWORD_RESET_FAILED",
      "We could not process the password reset request.",
      "Try again in a moment.",
      correlationId
    );
  }
}

export async function resetPassword(
  input: PasswordResetInput,
  clientIp: string
): Promise<ActionResult<{ reset: true }>> {
  const correlationId = createCorrelationId();

  try {
    const throttle = await checkAuthThrottle(
      "PASSWORD_RESET_IP",
      clientIp,
      correlationId
    );
    if (throttle.blocked) {
      return fail(
        "AUTH_RATE_LIMITED",
        "Too many password reset attempts.",
        `Try again in ${throttle.retryAfterSeconds} seconds.`,
        correlationId
      );
    }

    const tokenHash = hashPasswordResetToken(input.token);
    const now = new Date();
    const tokenRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        expiresAt: true,
        usedAt: true,
        user: { select: { email: true } },
      },
    });

    if (
      !tokenRecord ||
      tokenRecord.usedAt !== null ||
      isPasswordResetTokenExpired(tokenRecord.expiresAt, now)
    ) {
      await recordPasswordResetCompletionFailure(
        tokenRecord?.user.email ?? null,
        clientIp,
        correlationId
      );
      return fail(
        "AUTH_PASSWORD_RESET_INVALID",
        "This password reset link is invalid or expired.",
        "Request a new reset link and try again.",
        correlationId
      );
    }

    const passwordHash = await hashPassword(input.password);
    const reset = await consumePasswordResetToken({
      tokenHash,
      passwordHash,
      now,
    });

    if (!reset) {
      // Another request claimed the token, or it expired between the checks.
      await recordPasswordResetCompletionFailure(
        tokenRecord.user.email,
        clientIp,
        correlationId
      );
      return fail(
        "AUTH_PASSWORD_RESET_INVALID",
        "This password reset link is invalid or expired.",
        "Request a new reset link and try again.",
        correlationId
      );
    }

    // The reset proves control of the inbox and replaces the password, so the
    // new credential must not inherit old lockouts. The IP budget stays spent.
    await Promise.all([
      clearPasswordResetIpThrottle(clientIp),
      clearPasswordResetEmailThrottle(tokenRecord.user.email),
      clearLoginEmailThrottle(tokenRecord.user.email),
    ]);

    await clearSessionCookies();

    logEvent("info", "Password reset completed", {
      correlationId,
      userId: reset.userId,
    });

    return ok({ reset: true });
  } catch (err) {
    logEvent("error", "Password reset failed", {
      correlationId,
      errorCode: "PASSWORD_RESET_FAILED",
      detail: err instanceof Error ? err.message : "unknown",
    });
    return fail(
      "PASSWORD_RESET_FAILED",
      "We could not reset your password.",
      "Try again in a moment.",
      correlationId
    );
  }
}
