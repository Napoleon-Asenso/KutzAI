import "server-only";
import {
  CreditTransactionKind,
  NotificationType,
  PlanTier,
  UsagePeriodStatus,
  WorkspaceRole,
} from "@prisma/client";
import type { GoogleProfile } from "@/lib/auth/google-oauth";
import { prisma } from "@/lib/db/prisma";
import { isUniqueConstraintError } from "@/lib/db/prisma-errors";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { normalizeEmail } from "@/lib/validation/fields";
import { buildWorkspaceSlug } from "@/lib/workspaces/slug";

const WORKSPACE_PERIOD_MS = 30 * 24 * 60 * 60 * 1000;
const PROVIDER = "google";

export type GoogleSignInFailureCode =
  | "GOOGLE_EMAIL_NOT_VERIFIED"
  | "GOOGLE_ACCOUNT_CONFLICT"
  | "GOOGLE_MISSING_WORKSPACE"
  | "PLAN_CATALOG_MISSING"
  | "GOOGLE_SIGNIN_FAILED";

export type GoogleSignInResult =
  | {
      ok: true;
      userId: string;
      workspaceId: string;
      onboardingCompletedAt: Date | null;
      created: boolean;
    }
  | {
      ok: false;
      code: GoogleSignInFailureCode;
      correlationId: string;
    };

interface MembershipSummary {
  workspaceId: string;
  workspace: { deletedAt: Date | null };
}

function firstActiveWorkspaceId(
  memberships: MembershipSummary[]
): string | null {
  const active = memberships.find((m) => m.workspace.deletedAt === null);
  return active?.workspaceId ?? null;
}

function buildInitialWorkspaceName(
  displayName: string | null,
  email: string
): string {
  const source = displayName?.trim() || email.split("@")[0] || "Personal";
  const firstName = source.split(/\s+/)[0] || "Personal";
  return `${firstName}'s Workspace`;
}

/**
 * Resolve the fluxAi account behind a verified Google identity.
 *
 * Linking rules:
 * - An existing Google link always wins, whatever the current email says.
 * - A password account may only be linked when its email is already verified.
 *   Otherwise an unverified pre-registration could hand a stranger's workspace
 *   to whoever controls the mailbox later.
 */
export async function resolveGoogleAccount(
  profile: GoogleProfile,
  correlationId: string = createCorrelationId(),
  attempt: number = 0
): Promise<GoogleSignInResult> {
  if (!profile.emailVerified) {
    logEvent("warn", "Google account rejected: email not verified", {
      correlationId,
      action: "auth.google.callback",
      errorCode: "GOOGLE_EMAIL_NOT_VERIFIED",
    });
    return { ok: false, code: "GOOGLE_EMAIL_NOT_VERIFIED", correlationId };
  }

  const normalizedEmail = normalizeEmail(profile.email);
  const linked = await prisma.account.findUnique({
    where: {
      provider_providerAccountId: {
        provider: PROVIDER,
        providerAccountId: profile.providerAccountId,
      },
    },
    select: {
      user: {
        select: {
          id: true,
          onboardingCompletedAt: true,
          memberships: {
            orderBy: { createdAt: "asc" },
            select: {
              workspaceId: true,
              workspace: { select: { deletedAt: true } },
            },
          },
        },
      },
    },
  });

  if (linked) {
    const workspaceId = firstActiveWorkspaceId(linked.user.memberships);
    if (!workspaceId) {
      return { ok: false, code: "GOOGLE_MISSING_WORKSPACE", correlationId };
    }

    await prisma.user.update({
      where: { id: linked.user.id },
      data: { lastLoginAt: new Date() },
    });

    return {
      ok: true,
      userId: linked.user.id,
      workspaceId,
      onboardingCompletedAt: linked.user.onboardingCompletedAt,
      created: false,
    };
  }

  const existing = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    select: {
      id: true,
      passwordHash: true,
      emailVerified: true,
      image: true,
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

  if (existing) {
    if (existing.passwordHash && existing.emailVerified === null) {
      logEvent("warn", "Google sign-in blocked by unverified password account", {
        correlationId,
        action: "auth.google.callback",
        errorCode: "GOOGLE_ACCOUNT_CONFLICT",
      });
      return { ok: false, code: "GOOGLE_ACCOUNT_CONFLICT", correlationId };
    }

    const workspaceId = firstActiveWorkspaceId(existing.memberships);
    if (!workspaceId) {
      return { ok: false, code: "GOOGLE_MISSING_WORKSPACE", correlationId };
    }

    try {
      await prisma.$transaction(async (tx) => {
        await tx.account.create({
          data: {
            userId: existing.id,
            type: "oauth",
            provider: PROVIDER,
            providerAccountId: profile.providerAccountId,
          },
        });

        await tx.user.update({
          where: { id: existing.id },
          data: {
            emailVerified: existing.emailVerified ?? new Date(),
            image: existing.image ?? profile.image,
            lastLoginAt: new Date(),
          },
        });
      });
    } catch (err) {
      if (isUniqueConstraintError(err) && attempt === 0) {
        return resolveGoogleAccount(profile, correlationId, 1);
      }
      throw err;
    }

    return {
      ok: true,
      userId: existing.id,
      workspaceId,
      onboardingCompletedAt: existing.onboardingCompletedAt,
      created: false,
    };
  }

  const freePlan = await prisma.plan.findUnique({
    where: { tier: PlanTier.FREE },
    select: { tier: true, name: true, monthlyCredits: true },
  });

  if (!freePlan) {
    logEvent("error", "Free plan missing from Plan table during Google signup", {
      correlationId,
      action: "auth.google.callback",
      errorCode: "PLAN_CATALOG_MISSING",
    });
    return { ok: false, code: "PLAN_CATALOG_MISSING", correlationId };
  }

  const now = new Date();
  const periodEnd = new Date(now.getTime() + WORKSPACE_PERIOD_MS);
  const workspaceName = buildInitialWorkspaceName(profile.name, normalizedEmail);
  const workspaceSlug = buildWorkspaceSlug(workspaceName);

  try {
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: normalizedEmail,
          name: profile.name,
          image: profile.image,
          // Google already proved control of this inbox.
          emailVerified: now,
          lastLoginAt: now,
        },
        select: { id: true },
      });

      await tx.account.create({
        data: {
          userId: user.id,
          type: "oauth",
          provider: PROVIDER,
          providerAccountId: profile.providerAccountId,
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          name: workspaceName,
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
          metadata: { planTier: freePlan.tier, method: "google" },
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

      return { userId: user.id, workspaceId: workspace.id };
    });

    logEvent("info", "User created through Google sign-in", {
      correlationId,
      action: "auth.google.callback",
      userId: created.userId,
      workspaceId: created.workspaceId,
    });

    return {
      ok: true,
      userId: created.userId,
      workspaceId: created.workspaceId,
      onboardingCompletedAt: null,
      created: true,
    };
  } catch (err) {
    // Two tabs finishing the same Google consent can race on the unique email
    // or the provider account. Resolve once more against the winning row.
    if (isUniqueConstraintError(err) && attempt === 0) {
      return resolveGoogleAccount(profile, correlationId, 1);
    }

    logEvent("error", "Google account creation failed", {
      correlationId,
      action: "auth.google.callback",
      errorCode: "GOOGLE_SIGNIN_FAILED",
      errorName: err instanceof Error ? err.name : "UnknownError",
    });
    return { ok: false, code: "GOOGLE_SIGNIN_FAILED", correlationId };
  }
}
