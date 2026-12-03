import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { WorkspaceRole } from "@prisma/client";
import { getServerEnv } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";

const SESSION_COOKIE_NAME = "fluxai_session";
const WORKSPACE_COOKIE_NAME = "fluxai_workspace";
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days

function signToken(rawToken: string): string {
  const { AUTH_SECRET } = getServerEnv();
  const signature = createHmac("sha256", AUTH_SECRET)
    .update(rawToken)
    .digest("hex");
  return `${rawToken}.${signature}`;
}

function verifySignedToken(cookieValue: string): string | null {
  const dotIndex = cookieValue.lastIndexOf(".");
  if (dotIndex <= 0) {
    return null;
  }

  const rawToken = cookieValue.slice(0, dotIndex);
  const providedSig = cookieValue.slice(dotIndex + 1);
  const expectedSig = signToken(rawToken).slice(rawToken.length + 1);

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return null;
  }

  return rawToken;
}

export interface SessionContext {
  userId: string;
  email: string;
  name: string | null;
  emailVerified: Date | null;
  onboardingCompletedAt: Date | null;
  workspaceId: string;
  workspaceName: string;
  workspaceSlug: string;
  role: WorkspaceRole;
}

export async function createSession(
  userId: string,
  activeWorkspaceId?: string
): Promise<void> {
  const rawToken = randomBytes(32).toString("hex");
  const expires = new Date(Date.now() + SESSION_TTL_MS);

  await prisma.session.create({
    data: {
      sessionToken: rawToken,
      userId,
      expires,
    },
  });

  const cookieStore = await cookies();
  const { NODE_ENV } = getServerEnv();
  const isProd = NODE_ENV === "production";

  cookieStore.set(SESSION_COOKIE_NAME, signToken(rawToken), {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires,
  });

  if (activeWorkspaceId) {
    cookieStore.set(WORKSPACE_COOKIE_NAME, activeWorkspaceId, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      expires,
    });
  }
}

export async function revokeSession(): Promise<void> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (rawCookie) {
    const rawToken = verifySignedToken(rawCookie);
    if (rawToken) {
      await prisma.session.deleteMany({
        where: { sessionToken: rawToken },
      });
    }
  }

  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(WORKSPACE_COOKIE_NAME);
}

export async function setActiveWorkspaceCookie(
  workspaceId: string
): Promise<void> {
  const cookieStore = await cookies();
  const { NODE_ENV } = getServerEnv();
  cookieStore.set(WORKSPACE_COOKIE_NAME, workspaceId, {
    httpOnly: true,
    secure: NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: new Date(Date.now() + SESSION_TTL_MS),
  });
}

export async function getSessionContext(): Promise<SessionContext | null> {
  const cookieStore = await cookies();
  const rawCookie = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!rawCookie) {
    return null;
  }

  const rawToken = verifySignedToken(rawCookie);
  if (!rawToken) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { sessionToken: rawToken },
    select: {
      expires: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          emailVerified: true,
          onboardingCompletedAt: true,
          memberships: {
            orderBy: { createdAt: "asc" },
            select: {
              workspaceId: true,
              role: true,
              workspace: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  deletedAt: true,
                },
              },
            },
          },
        },
      },
    },
  });

  if (!session || session.expires <= new Date()) {
    return null;
  }

  const activeMemberships = session.user.memberships.filter(
    (m) => m.workspace.deletedAt === null
  );
  if (activeMemberships.length === 0) {
    return null;
  }

  const requestedWorkspaceId = cookieStore.get(WORKSPACE_COOKIE_NAME)?.value;
  const selected =
    activeMemberships.find((m) => m.workspaceId === requestedWorkspaceId) ??
    activeMemberships[0];

  if (!selected) {
    return null;
  }

  return {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    emailVerified: session.user.emailVerified,
    onboardingCompletedAt: session.user.onboardingCompletedAt,
    workspaceId: selected.workspace.id,
    workspaceName: selected.workspace.name,
    workspaceSlug: selected.workspace.slug,
    role: selected.role,
  };
}
