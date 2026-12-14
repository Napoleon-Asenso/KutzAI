import "server-only";
import {
  DUMMY_PASSWORD_HASH,
  verifyPassword,
} from "@/lib/auth/password";
import {
  createSession,
  getSessionContext,
  revokeSession,
} from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { ActionResult, fail, ok } from "@/lib/validation/errors";
import { LoginInput, SignupInput } from "@/lib/validation/auth";
import { normalizeEmail } from "@/lib/validation/fields";
import {
  checkLoginThrottle,
  clearLoginEmailThrottle,
  recordLoginFailure,
} from "@/server/services/auth-throttle-service";
import { queueInitialVerificationEmail } from "@/server/services/email-verification-service";
import { createSignupAccount } from "@/server/services/signup-service";
import { queueWelcomeEmail } from "@/server/services/welcome-email-service";

export async function registerUser(
  input: SignupInput,
  idempotencyKey: string,
  clientIp: string
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();

  try {
    const result = await createSignupAccount(
      input,
      idempotencyKey,
      clientIp,
      correlationId
    );
    if (!result.ok) {
      return result;
    }

    const account = result.data;

    if (account.created) {
      // Never reuse a pre-signup browser session.
      await revokeSession();
      await createSession(account.userId, account.workspaceId);

      queueInitialVerificationEmail({
        userId: account.userId,
        email: account.email,
        code: account.verification.code,
        codeHash: account.verification.codeHash,
      });

      queueWelcomeEmail({
        userId: account.userId,
        email: account.email,
      });

      logEvent("info", "User signed up and personal workspace created", {
        correlationId,
        userId: account.userId,
        workspaceId: account.workspaceId,
      });
    } else {
      // A replay is allowed to resume the session only after the service
      // verified the submitted password against the created account.
      const session = await getSessionContext();
      if (!session || session.userId !== account.userId) {
        await revokeSession();
        await createSession(account.userId, account.workspaceId);
      }

      logEvent("info", "Signup request replayed without duplicate account", {
        correlationId,
        userId: account.userId,
        workspaceId: account.workspaceId,
      });
    }

    return ok({
      redirectTo: account.onboardingCompletedAt ? "/dashboard" : "/",
    });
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
