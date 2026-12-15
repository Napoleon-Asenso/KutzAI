import "server-only";
import { randomBytes } from "node:crypto";
import {
  CreditTransactionKind,
  NotificationType,
  PlanTier,
  SignupRequestStatus,
  UsagePeriodStatus,
  WorkspaceRole,
} from "@prisma/client";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { prisma } from "@/lib/db/prisma";
import { isUniqueConstraintError } from "@/lib/db/prisma-errors";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { ActionResult, fail, ok } from "@/lib/validation/errors";
import { SignupInput } from "@/lib/validation/auth";
import { normalizeEmail } from "@/lib/validation/fields";
import {
  checkSignupThrottle,
  recordSignupFailure,
} from "@/server/services/auth-throttle-service";
import {
  prepareEmailVerificationCode,
  type PreparedVerificationCode,
} from "@/server/services/email-verification-service";
import {
  claimSignupRequest,
  findSignupRequest,
  markSignupRequestSucceeded,
  releaseSignupRequest,
  SignupClaimLostError,
  type SignupRequestRecord,
} from "@/server/services/signup-request-store";

const WORKSPACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;

interface SignupAccountBase {
  userId: string;
  workspaceId: string;
  email: string;
}

export type SignupAccountResult =
  | (SignupAccountBase & {
      created: true;
      onboardingCompletedAt: null;
      verification: PreparedVerificationCode;
    })
  | (SignupAccountBase & {
      created: false;
      onboardingCompletedAt: Date | null;
    });

function buildWorkspaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = randomBytes(4).toString("hex");
  return `${base || "workspace"}-${suffix}`;
}

function signupUnavailable(
  correlationId: string
): ActionResult<never> {
  // Existing account, throttled email, reused key, and wrong replay password
  // all return the same response so none becomes an enumeration signal.
  return fail(
    "AUTH_SIGNUP_EMAIL_UNAVAILABLE",
    "We could not create an account with those details.",
    "Try signing in, or use a different email address.",
    correlationId,
    { email: "This email cannot be used for a new account." }
  );
}

async function resumeSignupRequest(
  request: SignupRequestRecord,
  input: SignupInput,
  normalizedEmail: string,
  clientIp: string,
  correlationId: string
): Promise<ActionResult<SignupAccountResult>> {
  if (request.email !== normalizedEmail) {
    logEvent("warn", "Signup idempotency key reused for another email", {
      correlationId,
      status: request.status,
    });
    return signupUnavailable(correlationId);
  }

  if (request.status === SignupRequestStatus.PENDING) {
    return fail(
      "AUTH_SIGNUP_IN_PROGRESS",
      "Your account is already being created.",
      "Wait a moment, then refresh the page.",
      correlationId
    );
  }

  if (!request.userId || !request.workspaceId) {
    logEvent("error", "Signup request has no account attached", {
      correlationId,
      status: request.status,
    });
    return fail(
      "SIGNUP_FAILED",
      "We could not finish creating your account.",
      "Refresh the page and try again.",
      correlationId
    );
  }

  const user = await prisma.user.findUnique({
    where: { id: request.userId },
    select: {
      email: true,
      passwordHash: true,
      onboardingCompletedAt: true,
    },
  });

  if (!user || !user.passwordHash || user.email !== normalizedEmail) {
    logEvent("error", "Signup request account no longer matches", {
      correlationId,
      userId: request.userId,
    });
    return fail(
      "SIGNUP_FAILED",
      "We could not finish creating your account.",
      "Refresh the page and try again.",
      correlationId
    );
  }

  // The idempotency key alone must never grant a session. A replay must prove
  // it knows the password from the original request.
  const passwordMatches = await verifyPassword(input.password, user.passwordHash);
  if (!passwordMatches) {
    await recordSignupFailure(normalizedEmail, clientIp, correlationId);
    return signupUnavailable(correlationId);
  }

  return ok({
    userId: request.userId,
    workspaceId: request.workspaceId,
    email: normalizedEmail,
    onboardingCompletedAt: user.onboardingCompletedAt,
    created: false,
  });
}

/**
 * Creates the account exactly once for a given idempotency key. This function
 * is deliberately free of cookies and redirects so the transaction and race
 * behavior can be tested without a request context.
 */
export async function createSignupAccount(
  input: SignupInput,
  idempotencyKey: string,
  clientIp: string,
  correlationId: string = createCorrelationId()
): Promise<ActionResult<SignupAccountResult>> {
  const normalizedEmail = normalizeEmail(input.email);
  const now = new Date();

  const claim = await claimSignupRequest(idempotencyKey, normalizedEmail, now);
  if (claim.kind === "existing") {
    return resumeSignupRequest(
      claim.request,
      input,
      normalizedEmail,
      clientIp,
      correlationId
    );
  }

  const claimToken = claim.claimToken;
  let completed = false;
  try {
    const throttle = await checkSignupThrottle(
      normalizedEmail,
      clientIp,
      correlationId
    );
    if (throttle.blocked) {
      return signupUnavailable(correlationId);
    }

    // Hash before the existence check so response timing does not reveal
    // whether the email is already registered.
    const passwordHash = await hashPassword(input.password);

    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existing) {
      await recordSignupFailure(normalizedEmail, clientIp, correlationId);
      return signupUnavailable(correlationId);
    }

    const freePlan = await prisma.plan.findUnique({
      where: { tier: PlanTier.FREE },
      select: { tier: true, name: true, monthlyCredits: true },
    });

    if (!freePlan) {
      logEvent("error", "Free plan missing from Plan table during signup", {
        correlationId,
        errorCode: "PLAN_CATALOG_MISSING",
      });
      return fail(
        "PLAN_CATALOG_MISSING",
        "Account setup is temporarily unavailable.",
        "Try again shortly or contact support with your reference ID.",
        correlationId
      );
    }

    const periodEnd = new Date(now.getTime() + WORKSPACE_PERIOD_MS);
    const initialWorkspaceName = `${input.name.split(" ")[0] || "Personal"}'s Workspace`;
    const workspaceSlug = buildWorkspaceSlug(initialWorkspaceName);
    const verification = await prepareEmailVerificationCode(now);

    let created: { userId: string; workspaceId: string };
    try {
      created = await prisma.$transaction(async (tx) => {
        const user = await tx.user.create({
          data: {
            email: normalizedEmail,
            name: input.name,
            passwordHash,
            lastLoginAt: now,
          },
          select: { id: true },
        });

        await tx.emailVerification.deleteMany({
          where: { expiresAt: { lte: now } },
        });

        await tx.emailVerification.create({
          data: {
            userId: user.id,
            codeHash: verification.codeHash,
            expiresAt: verification.expiresAt,
            attempts: 0,
          },
        });

        const workspace = await tx.workspace.create({
          data: {
            name: initialWorkspaceName,
            slug: workspaceSlug,
            ownerId: user.id,
          },
          select: { id: true },
        });

        await tx.membership.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            role: WorkspaceRole.OWNER,
          },
        });

        await tx.creditAccount.create({
          data: {
            workspaceId: workspace.id,
            availableBalance: freePlan.monthlyCredits,
            reserved: 0,
            lifetimeGranted: freePlan.monthlyCredits,
            lifetimeUsed: 0,
          },
        });

        await tx.creditTransaction.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            kind: CreditTransactionKind.GRANT,
            amount: freePlan.monthlyCredits,
            reservedDelta: 0,
            availableAfter: freePlan.monthlyCredits,
            reservedAfter: 0,
            reason: "Initial Free plan credit grant on signup",
            idempotencyKey: `signup-grant:${workspace.id}`,
          },
        });

        await tx.usagePeriod.create({
          data: {
            workspaceId: workspace.id,
            planTier: freePlan.tier,
            periodStart: now,
            periodEnd,
            creditsGranted: freePlan.monthlyCredits,
            status: UsagePeriodStatus.OPEN,
          },
        });

        await tx.auditLog.create({
          data: {
            workspaceId: workspace.id,
            actorUserId: user.id,
            action: "workspace.created",
            targetType: "Workspace",
            targetId: workspace.id,
            metadata: { planTier: freePlan.tier },
          },
        });

        await tx.notification.create({
          data: {
            workspaceId: workspace.id,
            userId: user.id,
            type: NotificationType.WELCOME,
            title: "Your fluxAi workspace is ready",
            body: `${freePlan.name} plan with ${freePlan.monthlyCredits} credits available.`,
            href: "/dashboard",
          },
        });

        await markSignupRequestSucceeded(
          tx,
          idempotencyKey,
          claimToken,
          user.id,
          workspace.id
        );

        return { userId: user.id, workspaceId: workspace.id };
      });
    } catch (err) {
      if (err instanceof SignupClaimLostError) {
        const current = await findSignupRequest(idempotencyKey);
        if (current?.status === SignupRequestStatus.SUCCEEDED) {
          return resumeSignupRequest(
            current,
            input,
            normalizedEmail,
            clientIp,
            correlationId
          );
        }

        return fail(
          "AUTH_SIGNUP_IN_PROGRESS",
          "Your account is already being created.",
          "Wait a moment, then refresh the page.",
          correlationId
        );
      }

      if (isUniqueConstraintError(err, "email")) {
        // Another request may have completed the same key while this one was
        // racing. If so, return its success instead of a false failure.
        const raced = await findSignupRequest(idempotencyKey);
        if (raced?.status === SignupRequestStatus.SUCCEEDED) {
          return resumeSignupRequest(
            raced,
            input,
            normalizedEmail,
            clientIp,
            correlationId
          );
        }

        await recordSignupFailure(normalizedEmail, clientIp, correlationId);
        return signupUnavailable(correlationId);
      }

      throw err;
    }

    completed = true;
    return ok({
      userId: created.userId,
      workspaceId: created.workspaceId,
      email: normalizedEmail,
      onboardingCompletedAt: null,
      created: true,
      verification,
    });
  } finally {
    if (!completed) {
      try {
        await releaseSignupRequest(idempotencyKey, claimToken);
      } catch (err) {
        logEvent("error", "Could not release signup idempotency claim", {
          correlationId,
          detail: err instanceof Error ? err.name : "unknown",
        });
      }
    }
  }
}
