import "server-only";
import { WorkspaceRole } from "@prisma/client";
import { getSessionContext, SessionContext } from "@/lib/auth/session";
import { prisma } from "@/lib/db/prisma";

export class WorkspaceAuthError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, message: string, statusCode: number) {
    super(message);
    this.code = code;
    this.statusCode = statusCode;
  }
}

export async function requireWorkspaceRole(
  allowedRoles: readonly WorkspaceRole[]
): Promise<SessionContext> {
  const session = await getSessionContext();
  if (!session) {
    throw new WorkspaceAuthError(
      "UNAUTHORIZED",
      "You must be signed in to perform this action.",
      401
    );
  }

  const membership = await prisma.membership.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: session.workspaceId,
        userId: session.userId,
      },
    },
    select: {
      role: true,
      workspace: {
        select: { deletedAt: true },
      },
    },
  });

  if (!membership || membership.workspace.deletedAt !== null) {
    throw new WorkspaceAuthError(
      "FORBIDDEN",
      "You do not have access to this workspace.",
      403
    );
  }

  if (!allowedRoles.includes(membership.role)) {
    throw new WorkspaceAuthError(
      "FORBIDDEN",
      "Your workspace role does not permit this action.",
      403
    );
  }

  return {
    ...session,
    role: membership.role,
  };
}
