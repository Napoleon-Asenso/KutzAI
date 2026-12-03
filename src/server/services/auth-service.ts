import "server-only";
import { randomBytes } from "node:crypto";
import {
  CreditTransactionKind,
  PlanTier,
  UsagePeriodStatus,
  WorkspaceRole,
} from "@prisma/client";
import {
  DUMMY_PASSWORD_HASH,
  hashPassword,
  verifyPassword,
} from "@/lib/auth/password";
import { createSession, revokeSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { ActionResult, fail, ok } from "@/lib/validation/errors";
import { LoginInput, SignupInput } from "@/lib/validation/auth";
import { normalizeEmail } from "@/lib/validation/fields";
import {
  checkLoginThrottle,
  checkSignupThrottle,
  clearLoginEmailThrottle,
  recordLoginFailure,
  recordSignupFailure,
} from "@/server/services/auth-throttle-service";
import { queueInitialVerificationEmail } from "@/server/services/email-verification-service";
import { queueWelcomeEmail } from "@/server/services/welcome-email-service";

function buildWorkspaceSlug(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  const suffix = randomBytes(4).toString("hex");
  return `${base || "workspace"}-${suffix}`;
}

export async function registerUser(
  input: SignupInput,
  clientIp: string
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  const normalizedEmail = normalizeEmail(input.email);

  try {
    const throttle = await checkSignupThrottle(
      normalizedEmail,
      clientIp,
      correlationId
    );

    if (throttle.blocked) {
      // Keep the response identical to an existing-account response so the
      // throttle itself cannot become an enumeration signal.
      return fail(
        "AUTH_SIGNUP_EMAIL_UNAVAILABLE",
        "We could not create an account with those details.",
        "Try signing in, or use a different email address.",
        correlationId,
        { email: "This email cannot be used for a new account." }
      );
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
      // Do not confirm that the address is registered. Signup is another
      // account-enumeration surface, just like login and password reset.
      return fail(
        "AUTH_SIGNUP_EMAIL_UNAVAILABLE",
        "We could not create an account with those details.",
        "Try signing in, or use a different email address.",
        correlationId,
        { email: "This email cannot be used for a new account." }
      );
    }

    const freePlan = await prisma.plan.findUnique({
      where: { tier: PlanTier.FREE },
      select: {
        tier: true,
        monthlyCredits: true,
      },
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

    const now = new Date();
    const periodEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const initialWorkspaceName = `${input.name.split(" ")[0] || "Personal"}'s Workspace`;
    const workspaceSlug = buildWorkspaceSlug(initialWorkspaceName);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          name: input.name,
          passwordHash,
          lastLoginAt: now,
        },
        select: { id: true },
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

      return { userId: user.id, workspaceId: workspace.id };
    });

    // Never reuse a pre-signup browser session.
    await revokeSession();
    await createSession(created.userId, created.workspaceId);

    queueInitialVerificationEmail({
      userId: created.userId,
      email: normalizedEmail,
    });

    queueWelcomeEmail({
      userId: created.userId,
      email: normalizedEmail,
    });

    logEvent("info", "User signed up and personal workspace created", {
      correlationId,
      userId: created.userId,
      workspaceId: created.workspaceId,
    });

    return ok({ redirectTo: "/" });
  } catch (err) {
    logEvent("error", "Signup failed unexpectedly", {
      correlationId,
      errorCode: "SIGNUP_FAILED",
      detail: err instanceof Error ? err.message : "unknown",
    });
    return fail(
      "SIGNUP_FAILED",
      "We could not create your account right now.",
      "Please try again in a moment.",
      correlationId
    );
  }
}

export async function authenticateUser(
  input: LoginInput,
  clientIp: string
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();
  const normalizedEmail = normalizeEmail(input.email);

  try {
    const throttle = await checkLoginThrottle(
      normalizedEmail,
      clientIp,
      correlationId
    );

    if (throttle.blocked) {
      return fail(
        "AUTH_RATE_LIMITED",
        "Too many sign-in attempts.",
        `Try again in ${throttle.retryAfterSeconds} seconds.`,
        correlationId
      );
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        passwordHash: true,
        onboardingCompletedAt: true,
        memberships: {
          orderBy: { createdAt: "asc" },
          select: {
            workspaceId: true,
            workspace: { select: { deletedAt: true } },
          },
        },
      },
    });

    // Always verify a hash, even for an unknown email, so response timing does
    // not reveal whether the account exists.
    const valid = await verifyPassword(
      input.password,
      user?.passwordHash ?? DUMMY_PASSWORD_HASH
    );

    if (!user || !user.passwordHash || !valid) {
      await recordLoginFailure(normalizedEmail, clientIp, correlationId);
      return fail(
        "AUTH_INVALID_CREDENTIALS",
        "Invalid email or password.",
        "Check your email and password and try again.",
        correlationId
      );
    }

    const activeMembership = user.memberships.find(
      (m) => m.workspace.deletedAt === null
    );

    if (!activeMembership) {
      await recordLoginFailure(normalizedEmail, clientIp, correlationId);
      return fail(
        "AUTH_INVALID_CREDENTIALS",
        "Invalid email or password.",
        "Check your email and password and try again.",
        correlationId
      );
    }

    await clearLoginEmailThrottle(normalizedEmail);

    // Rotate the session identifier on every successful login. A pre-login
    // cookie must never be promoted into an authenticated session.
    await revokeSession();
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    await createSession(user.id, activeMembership.workspaceId);

    logEvent("info", "User signed in", {
      correlationId,
      userId: user.id,
      workspaceId: activeMembership.workspaceId,
    });

    return ok({
      redirectTo: user.onboardingCompletedAt ? "/dashboard" : "/",
    });
  } catch (err) {
    logEvent("error", "Login failed unexpectedly", {
      correlationId,
      errorCode: "LOGIN_FAILED",
      detail: err instanceof Error ? err.message : "unknown",
    });
    return fail(
      "LOGIN_FAILED",
      "We could not sign you in right now.",
      "Please try again in a moment.",
      correlationId
    );
  }
}

export async function signOutUser(): Promise<void> {
  await revokeSession();
}
