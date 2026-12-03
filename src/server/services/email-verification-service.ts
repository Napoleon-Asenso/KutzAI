import "server-only";
import { after } from "next/server";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateEmailVerificationCode } from "@/lib/auth/verification-code";
import {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  getVerificationResendCooldownRemainingMs,
  hasReachedVerificationAttemptLimit,
  isVerificationCodeExpired,
} from "@/lib/auth/verification-policy";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { getEmailProvider } from "@/lib/providers/email";
import { ActionResult, fail, ok } from "@/lib/validation/errors";

interface VerificationTarget {
  userId: string;
  email: string;
}

const CODE_TTL_MINUTES = Math.round(
  EMAIL_VERIFICATION_CODE_TTL_MS / 60_000
);

function buildVerificationEmail(code: string): {
  subject: string;
  text: string;
  html: string;
} {
  return {
    subject: "Your fluxAi verification code",
    text: [
      `Your fluxAi verification code is ${code}.`,
      "",
      "Enter it on your dashboard to verify your email address.",
      `The code expires in ${CODE_TTL_MINUTES} minutes.`,
      "",
      "If you did not create a fluxAi account, you can ignore this email.",
    ].join("\n"),
    html: [
      "<p>Your fluxAi verification code is:</p>",
      `<p style="font-size:32px;font-weight:700;letter-spacing:8px;">${code}</p>`,
      `<p>Enter it on your dashboard to verify your email address. The code expires in ${CODE_TTL_MINUTES} minutes.</p>`,
      "<p>If you did not create a fluxAi account, you can ignore this email.</p>",
    ].join(""),
  };
}

async function clearUndeliveredCode(
  userId: string,
  codeHash: string,
  correlationId: string
): Promise<void> {
  try {
    await prisma.user.updateMany({
      where: {
        id: userId,
        emailVerificationCodeHash: codeHash,
      },
      data: {
        emailVerificationCodeHash: null,
        emailVerificationCodeExpiresAt: null,
        emailVerificationAttempts: 0,
      },
    });
  } catch (err) {
    logEvent("error", "Could not clear undelivered verification code", {
      correlationId,
      userId,
      errorCode: "EMAIL_VERIFICATION_CLEANUP_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
  }
}

async function issueCodeAndSend(
  target: VerificationTarget,
  correlationId: string
): Promise<ActionResult<{ sentAt: Date }>> {
  const code = generateEmailVerificationCode();
  const codeHash = await hashPassword(code);
  const expiresAt = new Date(Date.now() + EMAIL_VERIFICATION_CODE_TTL_MS);

  const updated = await prisma.user.updateMany({
    where: {
      id: target.userId,
      emailVerified: null,
    },
    data: {
      emailVerificationCodeHash: codeHash,
      emailVerificationCodeExpiresAt: expiresAt,
      emailVerificationAttempts: 0,
    },
  });

  if (updated.count === 0) {
    return fail(
      "EMAIL_ALREADY_VERIFIED",
      "Your email is already verified.",
      "Continue using fluxAi.",
      correlationId
    );
  }

  try {
    const email = buildVerificationEmail(code);
    await getEmailProvider().send({
      to: target.email,
      subject: email.subject,
      text: email.text,
      html: email.html,
    });
  } catch (err) {
    logEvent("error", "Verification email delivery failed", {
      correlationId,
      userId: target.userId,
      errorCode: "EMAIL_DELIVERY_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
    await clearUndeliveredCode(target.userId, codeHash, correlationId);
    return fail(
      "EMAIL_DELIVERY_FAILED",
      "We could not send the verification email.",
      "Try again in a moment.",
      correlationId
    );
  }

  const sentAt = new Date();
  try {
    await prisma.user.updateMany({
      where: { id: target.userId },
      data: { emailVerificationCodeSentAt: sentAt },
    });
  } catch (err) {
    // The message is already delivered. Keep the code usable and just log the
    // missing cooldown timestamp instead of telling the user to resend.
    logEvent("error", "Could not record verification email delivery", {
      correlationId,
      userId: target.userId,
      errorCode: "EMAIL_VERIFICATION_SENT_AT_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
  }

  logEvent("info", "Verification email sent", {
    correlationId,
    userId: target.userId,
  });

  return ok({ sentAt });
}

/**
 * Queues the initial code after the signup response so account creation and
 * onboarding are never blocked by the mail provider.
 */
export function queueInitialVerificationEmail(target: VerificationTarget): void {
  try {
    after(async () => {
      const correlationId = createCorrelationId();
      try {
        await issueCodeAndSend(target, correlationId);
      } catch (err) {
        logEvent("error", "Initial verification email failed", {
          correlationId,
          userId: target.userId,
          errorCode: "EMAIL_VERIFICATION_FAILED",
          detail: err instanceof Error ? err.name : "unknown",
        });
      }
    });
  } catch (err) {
    // A scheduling failure must never fail the signup itself.
    logEvent("error", "Could not schedule verification email", {
      correlationId: createCorrelationId(),
      userId: target.userId,
      errorCode: "EMAIL_VERIFICATION_SCHEDULE_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
  }
}

export async function resendVerificationEmail(
  userId: string
): Promise<ActionResult<{ sentAt: string }>> {
  const correlationId = createCorrelationId();

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        emailVerificationCodeSentAt: true,
      },
    });

    if (!user) {
      return fail(
        "USER_NOT_FOUND",
        "We could not find your account.",
        "Sign in again to continue.",
        correlationId
      );
    }

    if (user.emailVerified) {
      return fail(
        "EMAIL_ALREADY_VERIFIED",
        "Your email is already verified.",
        "Continue using fluxAi.",
        correlationId
      );
    }

    const cooldownRemainingMs = getVerificationResendCooldownRemainingMs(
      user.emailVerificationCodeSentAt
    );
    if (cooldownRemainingMs > 0) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(cooldownRemainingMs / 1000)
      );
      return fail(
        "EMAIL_VERIFICATION_RESEND_COOLDOWN",
        `Please wait ${retryAfterSeconds} seconds before requesting another code.`,
        "Check your inbox and spam folder.",
        correlationId
      );
    }

    const result = await issueCodeAndSend(
      { userId: user.id, email: user.email },
      correlationId
    );

    if (!result.ok) {
      return result;
    }

    return ok({ sentAt: result.data.sentAt.toISOString() });
  } catch (err) {
    logEvent("error", "Resend verification email failed", {
      correlationId,
      userId,
      errorCode: "EMAIL_VERIFICATION_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
    return fail(
      "EMAIL_VERIFICATION_FAILED",
      "We could not send a verification email right now.",
      "Try again in a moment.",
      correlationId
    );
  }
}

export async function verifyEmailCode(
  userId: string,
  code: string
): Promise<ActionResult<{ verified: true }>> {
  const correlationId = createCorrelationId();

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        emailVerified: true,
        emailVerificationCodeHash: true,
        emailVerificationCodeExpiresAt: true,
        emailVerificationAttempts: true,
      },
    });

    if (!user) {
      return fail(
        "USER_NOT_FOUND",
        "We could not find your account.",
        "Sign in again to continue.",
        correlationId
      );
    }

    if (user.emailVerified) {
      return ok({ verified: true });
    }

    if (
      !user.emailVerificationCodeHash ||
      !user.emailVerificationCodeExpiresAt
    ) {
      return fail(
        "EMAIL_VERIFICATION_NOT_REQUESTED",
        "No verification code is active for this account.",
        "Request a new code and try again.",
        correlationId
      );
    }

    if (isVerificationCodeExpired(user.emailVerificationCodeExpiresAt)) {
      return fail(
        "EMAIL_VERIFICATION_CODE_EXPIRED",
        "That verification code has expired.",
        "Request a new code and try again.",
        correlationId
      );
    }

    if (hasReachedVerificationAttemptLimit(user.emailVerificationAttempts)) {
      return fail(
        "EMAIL_VERIFICATION_TOO_MANY_ATTEMPTS",
        "Too many incorrect codes were entered.",
        "Request a new code and try again.",
        correlationId,
        { code: "Too many incorrect codes. Request a new code." }
      );
    }

    const valid = await verifyPassword(code, user.emailVerificationCodeHash);
    if (!valid) {
      const nextAttempts = user.emailVerificationAttempts + 1;
      await prisma.user.updateMany({
        where: {
          id: userId,
          emailVerificationCodeHash: user.emailVerificationCodeHash,
        },
        data: { emailVerificationAttempts: { increment: 1 } },
      });

      if (hasReachedVerificationAttemptLimit(nextAttempts)) {
        return fail(
          "EMAIL_VERIFICATION_TOO_MANY_ATTEMPTS",
          "Too many incorrect codes were entered.",
          "Request a new code and try again.",
          correlationId,
          { code: "Too many incorrect codes. Request a new code." }
        );
      }

      return fail(
        "EMAIL_VERIFICATION_INVALID_CODE",
        "That verification code is incorrect.",
        "Check the 4-digit code and try again.",
        correlationId,
        { code: "That verification code is incorrect." }
      );
    }

    const updated = await prisma.user.updateMany({
      where: {
        id: userId,
        emailVerified: null,
        emailVerificationCodeHash: user.emailVerificationCodeHash,
      },
      data: {
        emailVerified: new Date(),
        emailVerificationCodeHash: null,
        emailVerificationCodeExpiresAt: null,
        emailVerificationCodeSentAt: null,
        emailVerificationAttempts: 0,
      },
    });

    if (updated.count === 0) {
      return fail(
        "EMAIL_VERIFICATION_FAILED",
        "We could not verify your email.",
        "Request a new code and try again.",
        correlationId
      );
    }

    logEvent("info", "Email verified", {
      correlationId,
      userId,
    });

    return ok({ verified: true });
  } catch (err) {
    logEvent("error", "Email verification failed", {
      correlationId,
      userId,
      errorCode: "EMAIL_VERIFICATION_FAILED",
      detail: err instanceof Error ? err.name : "unknown",
    });
    return fail(
      "EMAIL_VERIFICATION_FAILED",
      "We could not verify your email right now.",
      "Try again in a moment.",
      correlationId
    );
  }
}
