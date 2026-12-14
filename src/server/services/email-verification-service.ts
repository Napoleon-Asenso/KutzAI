import "server-only";
import { after } from "next/server";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { generateEmailVerificationCode } from "@/lib/auth/verification-code";
import {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  getVerificationCodeExpiry,
  getVerificationResendCooldownRemainingMs,
  hasReachedVerificationAttemptLimit,
  isVerificationCodeExpired,
} from "@/lib/auth/verification-policy";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { type EmailProvider, getEmailProvider } from "@/lib/providers/email";
import { ActionResult, fail, ok } from "@/lib/validation/errors";

interface VerificationTarget {
  userId: string;
  email: string;
}

function getSafeEmailErrorDetails(err: unknown): {
  detail: string;
  providerCode?: string;
  responseCode?: number;
} {
  if (!(err instanceof Error)) {
    return { detail: "unknown" };
  }
  const extra = err as Error & { code?: unknown; responseCode?: unknown };
  return {
    detail: err.name,
    ...(typeof extra.code === "string" ? { providerCode: extra.code } : {}),
    ...(typeof extra.responseCode === "number"
      ? { responseCode: extra.responseCode }
      : {}),
  };
}

export interface PreparedVerificationCode {
  code: string;
  codeHash: string;
  expiresAt: Date;
}

interface DeliverPreparedVerificationTarget extends VerificationTarget {
  code: string;
  codeHash: string;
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

export async function prepareEmailVerificationCode(
  now: Date = new Date()
): Promise<PreparedVerificationCode> {
  const code = generateEmailVerificationCode();
  const codeHash = await hashPassword(code);
  const expiresAt = getVerificationCodeExpiry(now);

  return { code, codeHash, expiresAt };
}

async function clearUndeliveredCode(
  userId: string,
  codeHash: string,
  correlationId: string
): Promise<void> {
  try {
    await prisma.emailVerification.deleteMany({
      where: { userId, codeHash },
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

async function deliverStoredCode(
  target: DeliverPreparedVerificationTarget,
  correlationId: string,
  emailProvider: EmailProvider = getEmailProvider()
): Promise<ActionResult<{ sentAt: Date }>> {
  try {
    const email = buildVerificationEmail(target.code);
    await emailProvider.send({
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
      ...getSafeEmailErrorDetails(err),
    });
    await clearUndeliveredCode(target.userId, target.codeHash, correlationId);
    return fail(
      "EMAIL_DELIVERY_FAILED",
      "We could not send the verification email.",
      "Try again in a moment.",
      correlationId
    );
  }

  const sentAt = new Date();
  try {
    await prisma.emailVerification.updateMany({
      where: { userId: target.userId, codeHash: target.codeHash },
      data: { sentAt },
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

async function issueCodeAndSend(
  target: VerificationTarget,
  correlationId: string,
  emailProvider?: EmailProvider
): Promise<ActionResult<{ sentAt: Date }>> {
  const user = await prisma.user.findUnique({
    where: { id: target.userId },
    select: { emailVerified: true },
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

  const now = new Date();
  const prepared = await prepareEmailVerificationCode(now);

  // Opportunistically clear expired verification rows, then store one active
  // temporary verification row for this user. A resend replaces any previous
  // code and resets the attempt counter.
  await prisma.$transaction(async (tx) => {
    await tx.emailVerification.deleteMany({
      where: { expiresAt: { lte: now } },
    });

    await tx.emailVerification.upsert({
      where: { userId: target.userId },
      create: {
        userId: target.userId,
        codeHash: prepared.codeHash,
        expiresAt: prepared.expiresAt,
        attempts: 0,
      },
      update: {
        codeHash: prepared.codeHash,
        expiresAt: prepared.expiresAt,
        sentAt: null,
        attempts: 0,
      },
    });
  });

  return deliverStoredCode(
    {
      userId: target.userId,
      email: target.email,
      code: prepared.code,
      codeHash: prepared.codeHash,
    },
    correlationId,
    emailProvider
  );
}

/**
 * Queues delivery of a verification code already stored during signup so
 * account creation and onboarding are never blocked by the mail provider.
 */
export function queueInitialVerificationEmail(
  target: DeliverPreparedVerificationTarget,
  emailProvider?: EmailProvider
): void {
  try {
    after(async () => {
      const correlationId = createCorrelationId();
      try {
        await deliverStoredCode(target, correlationId, emailProvider);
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
  userId: string,
  emailProvider?: EmailProvider
): Promise<ActionResult<{ sentAt: string }>> {
  const correlationId = createCorrelationId();

  try {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        emailVerification: { select: { sentAt: true } },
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
      user.emailVerification?.sentAt ?? null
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
      correlationId,
      emailProvider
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
        emailVerification: {
          select: { codeHash: true, expiresAt: true, attempts: true },
        },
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
      // Defensive cleanup: no temporary verification data should outlive a
      // verified address.
      if (user.emailVerification) {
        await prisma.emailVerification.deleteMany({ where: { userId } });
      }
      return ok({ verified: true });
    }

    const verification = user.emailVerification;
    if (!verification) {
      return fail(
        "EMAIL_VERIFICATION_NOT_REQUESTED",
        "No verification code is active for this account.",
        "Request a new code and try again.",
        correlationId
      );
    }

    const now = new Date();
    if (isVerificationCodeExpired(verification.expiresAt, now)) {
      // Expired codes are unusable, so remove expired temporary rows immediately.
      await prisma.emailVerification.deleteMany({
        where: {
          OR: [{ userId }, { expiresAt: { lte: now } }],
        },
      });
      return fail(
        "EMAIL_VERIFICATION_CODE_EXPIRED",
        "That verification code has expired.",
        "Request a new code and try again.",
        correlationId
      );
    }

    if (hasReachedVerificationAttemptLimit(verification.attempts)) {
      return fail(
        "EMAIL_VERIFICATION_TOO_MANY_ATTEMPTS",
        "Too many incorrect codes were entered.",
        "Request a new code and try again.",
        correlationId,
        { code: "Too many incorrect codes. Request a new code." }
      );
    }

    const valid = await verifyPassword(code, verification.codeHash);
    if (!valid) {
      const nextAttempts = verification.attempts + 1;
      await prisma.emailVerification.updateMany({
        where: { userId, codeHash: verification.codeHash },
        data: { attempts: { increment: 1 } },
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

    const verified = await prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: userId, emailVerified: null },
        data: { emailVerified: new Date() },
      });

      if (updated.count === 0) {
        return false;
      }

      // Delete the temporary verification details in the same transaction
      // that marks the address verified.
      await tx.emailVerification.deleteMany({
        where: { userId },
      });

      return true;
    });

    if (!verified) {
      // A concurrent request already verified the address. Make sure no
      // temporary verification row is left behind.
      await prisma.emailVerification.deleteMany({ where: { userId } });
      return ok({ verified: true });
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
