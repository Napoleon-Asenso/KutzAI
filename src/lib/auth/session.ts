import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { WorkspaceRole } from "@prisma/client";
import {
  getNextSessionExpiry,
  getSessionExpiryReason,
  SESSION_ABSOLUTE_TTL_MS,
  SESSION_IDLE_TTL_MS,
  shouldRefreshSession,
} from "@/lib/auth/session-policy";
import { getServerEnv } from "@/lib/config/env";
import { prisma } from "@/lib/db/prisma";

const SESSION_COOKIE_NAME = "fluxai_session";
const WORKSPACE_COOKIE_NAME = "fluxai_workspace";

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
  image: string | null;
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
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_IDLE_TTL_MS);
  const cookieExpires = new Date(now.getTime() + SESSION_ABSOLUTE_TTL_MS);

  await prisma.$transaction(async (tx) => {
    // Opportunistic cleanup: rows whose idle window has passed can never
    // authenticate again, and rows past the absolute age are dead even if
    // they were never read after their last refresh.
    const absoluteCutoff = new Date(
      now.getTime() - SESSION_ABSOLUTE_TTL_MS
    );
    await tx.session.deleteMany({
      where: {
        OR: [
          { expires: { lte: now } },
          { createdAt: { lte: absoluteCutoff } },
        ],
      },
    });

    await tx.session.create({
      data: {
        sessionToken: rawToken,
        userId,
        expires,
        lastUsedAt: now,
      },
    });
  });

  const cookieStore = await cookies();
  const { NODE_ENV } = getServerEnv();
  const isProd = NODE_ENV === "production";

  cookieStore.set(SESSION_COOKIE_NAME, signToken(rawToken), {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    expires: cookieExpires,
  });

  if (activeWorkspaceId) {
    cookieStore.set(WORKSPACE_COOKIE_NAME, activeWorkspaceId, {
      httpOnly: true,
      secure: isProd,
      sameSite: "lax",
      path: "/",
      expires: cookieExpires,
    });
  }
}

export async function clearSessionCookies(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
  cookieStore.delete(WORKSPACE_COOKIE_NAME);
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

  await clearSessionCookies();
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
    expires: new Date(Date.now() + SESSION_ABSOLUTE_TTL_MS),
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
      id: true,
      expires: true,
      createdAt: true,
      lastUsedAt: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          image: true,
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

  if (!session) {
    return null;
  }

  const now = new Date();
  const expiryReason = getSessionExpiryReason({
    expiresAt: session.expires,
    createdAt: session.createdAt,
    lastUsedAt: session.lastUsedAt,
    now,
  });

  if (expiryReason) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  const activeMemberships = session.user.memberships.filter(
    (m) => m.workspace.deletedAt === null
  );
  if (activeMemberships.length === 0) {
    await prisma.session.deleteMany({ where: { id: session.id } });
    return null;
  }

  const requestedWorkspaceId = cookieStore.get(WORKSPACE_COOKIE_NAME)?.value;
  const selected =
    activeMemberships.find((m) => m.workspaceId === requestedWorkspaceId) ??
    activeMemberships[0];

  if (!selected) {
    return null;
  }

  if (shouldRefreshSession(session.lastUsedAt, now)) {
    await prisma.session.updateMany({
      where: { id: session.id },
      data: {
        lastUsedAt: now,
        expires: getNextSessionExpiry(session.createdAt, now),
      },
    });
  }

  return {
    userId: session.user.id,
    email: session.user.email,
    name: session.user.name,
    image: session.user.image,
    emailVerified: session.user.emailVerified,
    onboardingCompletedAt: session.user.onboardingCompletedAt,
    workspaceId: selected.workspace.id,
    workspaceName: selected.workspace.name,
    workspaceSlug: selected.workspace.slug,
    role: selected.role,
  };
}
