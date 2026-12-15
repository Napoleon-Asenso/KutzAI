import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type GoogleServiceModule = typeof import("../../src/server/services/google-signin-service");
type PasswordModule = typeof import("../../src/lib/auth/password");

/**
 * These tests exercise the account-linking rules for Google sign-in. They use
 * the real database because the rules live in a transaction, but every row is
 * created with a unique suffix and removed again in `after`.
 */
describe(
  "google sign-in account resolution",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let resolveGoogleAccount: GoogleServiceModule["resolveGoogleAccount"];
    let hashPassword: PasswordModule["hashPassword"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const createdUserIds: string[] = [];
    const createdWorkspaceIds: string[] = [];

    const emailFor = (label: string) => `google-it-${label}-${suffix}@example.test`;
    const accountFor = (label: string) => `google-sub-${label}-${suffix}`;

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ resolveGoogleAccount } = await import(
        "../../src/server/services/google-signin-service"
      ));
      ({ hashPassword } = await import("../../src/lib/auth/password"));
    });

    after(async () => {
      if (!prisma) {
        return;
      }

      if (createdWorkspaceIds.length > 0) {
        await prisma.workspace.deleteMany({
          where: { id: { in: createdWorkspaceIds } },
        });
      }
      if (createdUserIds.length > 0) {
        await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
      }

      await prisma.$disconnect();
    });

    it("creates a Free workspace on first Google sign-in", async () => {
      const email = emailFor("new");
      const result = await resolveGoogleAccount({
        providerAccountId: accountFor("new"),
        email,
        emailVerified: true,
        name: "Maya Lin",
        image: null,
      });

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assert.equal(result.created, true);
      assert.equal(result.onboardingCompletedAt, null);
      createdUserIds.push(result.userId);
      createdWorkspaceIds.push(result.workspaceId);

      const workspace = await prisma.workspace.findUniqueOrThrow({
        where: { id: result.workspaceId },
        select: {
          name: true,
          ownerId: true,
          memberships: { select: { userId: true, role: true } },
          creditAccount: {
            select: { availableBalance: true, lifetimeGranted: true },
          },
          usagePeriods: { select: { status: true, planTier: true } },
        },
      });

      assert.equal(workspace.ownerId, result.userId);
      assert.equal(workspace.name, "Maya's Workspace");
      assert.deepEqual(workspace.memberships, [
        { userId: result.userId, role: "OWNER" },
      ]);
      assert.equal(workspace.usagePeriods.length, 1);
      assert.equal(workspace.usagePeriods[0]?.status, "OPEN");
      assert.equal(workspace.creditAccount?.availableBalance ?? 0, 60);
      assert.equal(workspace.creditAccount?.lifetimeGranted ?? 0, 60);

      const account = await prisma.account.findUnique({
        where: {
          provider_providerAccountId: {
            provider: "google",
            providerAccountId: accountFor("new"),
          },
        },
        select: { userId: true },
      });
      assert.equal(account?.userId, result.userId);

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: result.userId },
        select: { emailVerified: true, passwordHash: true },
      });
      assert.notEqual(user.emailVerified, null);
      assert.equal(user.passwordHash, null);
    });

    it("reuses the same account on a repeat sign-in", async () => {
      const email = emailFor("repeat");
      const profile = {
        providerAccountId: accountFor("repeat"),
        email,
        emailVerified: true,
        name: "Repeat Tester",
        image: null,
      };

      const first = await resolveGoogleAccount(profile);
      assert.equal(first.ok, true);
      if (!first.ok) {
        return;
      }
      createdUserIds.push(first.userId);
      createdWorkspaceIds.push(first.workspaceId);

      const second = await resolveGoogleAccount(profile);
      assert.equal(second.ok, true);
      if (!second.ok) {
        return;
      }

      assert.equal(second.created, false);
      assert.equal(second.userId, first.userId);
      assert.equal(second.workspaceId, first.workspaceId);

      const users = await prisma.user.count({ where: { email } });
      assert.equal(users, 1);
    });

    it("refuses a Google identity whose email is unverified", async () => {
      const email = emailFor("unverified");
      const result = await resolveGoogleAccount({
        providerAccountId: accountFor("unverified"),
        email,
        emailVerified: false,
        name: null,
        image: null,
      });

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "GOOGLE_EMAIL_NOT_VERIFIED");
      assert.equal(await prisma.user.count({ where: { email } }), 0);
    });

    it("refuses to link a password account that never verified its email", async () => {
      const email = emailFor("conflict");
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword("Password1!"),
          emailVerified: null,
        },
        select: { id: true },
      });
      createdUserIds.push(user.id);

      const result = await resolveGoogleAccount({
        providerAccountId: accountFor("conflict"),
        email,
        emailVerified: true,
        name: "Conflict Tester",
        image: null,
      });

      assert.equal(result.ok, false);
      if (result.ok) {
        return;
      }
      assert.equal(result.code, "GOOGLE_ACCOUNT_CONFLICT");

      const links = await prisma.account.count({
        where: { provider: "google", userId: user.id },
      });
      assert.equal(links, 0);
    });

    it("links a verified password account instead of creating a duplicate", async () => {
      const email = emailFor("linked");
      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword("Password1!"),
          emailVerified: new Date(),
        },
        select: { id: true },
      });
      createdUserIds.push(user.id);

      const workspace = await prisma.workspace.create({
        data: {
          name: "Linked Workspace",
          slug: `linked-${suffix}`,
          ownerId: user.id,
        },
        select: { id: true },
      });
      createdWorkspaceIds.push(workspace.id);

      await prisma.membership.create({
        data: { workspaceId: workspace.id, userId: user.id, role: "OWNER" },
      });

      const result = await resolveGoogleAccount({
        providerAccountId: accountFor("linked"),
        email,
        emailVerified: true,
        name: "Linked Tester",
        image: null,
      });

      assert.equal(result.ok, true);
      if (!result.ok) {
        return;
      }

      assert.equal(result.created, false);
      assert.equal(result.userId, user.id);
      assert.equal(result.workspaceId, workspace.id);

      const links = await prisma.account.count({
        where: { provider: "google", userId: user.id },
      });
      assert.equal(links, 1);
    });
  }
);
