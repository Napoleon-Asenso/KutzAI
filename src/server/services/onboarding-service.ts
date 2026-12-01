import "server-only";
import { WorkspaceRole } from "@prisma/client";
import { requireWorkspaceRole, WorkspaceAuthError } from "@/lib/authz/workspace";
import { prisma } from "@/lib/db/prisma";
import { createCorrelationId, logEvent } from "@/lib/observability/logger";
import { ActionResult, fail, ok } from "@/lib/validation/errors";
import { OnboardingInput } from "@/lib/validation/auth";

export async function completeOnboarding(
  input: OnboardingInput
): Promise<ActionResult<{ redirectTo: string }>> {
  const correlationId = createCorrelationId();

  try {
    const session = await requireWorkspaceRole([
      WorkspaceRole.OWNER,
      WorkspaceRole.ADMIN,
      WorkspaceRole.EDITOR,
    ]);

    await prisma.$transaction(async (tx) => {
      await tx.workspace.update({
        where: { id: session.workspaceId },
        data: { name: input.workspaceName },
      });

      await tx.user.update({
        where: { id: session.userId },
        data: { onboardingCompletedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          workspaceId: session.workspaceId,
          actorUserId: session.userId,
          action: "onboarding.completed",
          targetType: "Workspace",
          targetId: session.workspaceId,
          metadata: {
            defaultFocus: input.defaultFocus,
          },
        },
      });
    });

    logEvent("info", "Onboarding completed", {
      correlationId,
      userId: session.userId,
      workspaceId: session.workspaceId,
    });

    return ok({ redirectTo: "/dashboard" });
  } catch (err) {
    if (err instanceof WorkspaceAuthError) {
      return fail(
        err.code,
        err.message,
        "Sign in again to continue.",
        correlationId
      );
    }

    logEvent("error", "Onboarding completion failed", {
      correlationId,
      errorCode: "ONBOARDING_FAILED",
      detail: err instanceof Error ? err.message : "unknown",
    });

    return fail(
      "ONBOARDING_FAILED",
      "We could not save your workspace preferences.",
      "Please try again.",
      correlationId
    );
  }
}
