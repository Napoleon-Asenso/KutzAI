import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type ResetStoreModule = typeof import("../../src/server/services/password-reset-store");
type PasswordModule = typeof import("../../src/lib/auth/password");
type ResetModule = typeof import("../../src/lib/auth/password-reset");
type ThrottleServiceModule = typeof import("../../src/server/services/auth-throttle-service");

describe(
  "auth security integration",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let consumePasswordResetToken: ResetStoreModule["consumePasswordResetToken"];
    let hashPassword: PasswordModule["hashPassword"];
    let verifyPassword: PasswordModule["verifyPassword"];
    let generatePasswordResetToken: ResetModule["generatePasswordResetToken"];
    let hashPasswordResetToken: ResetModule["hashPasswordResetToken"];
    let getPasswordResetExpiry: ResetModule["getPasswordResetExpiry"];
    let recordSignupFailure: ThrottleServiceModule["recordSignupFailure"];
    let recordPasswordResetCompletionFailure: ThrottleServiceModule["recordPasswordResetCompletionFailure"];
    let checkSignupThrottle: ThrottleServiceModule["checkSignupThrottle"];
    let hashThrottleValue: ThrottleServiceModule["hashThrottleValue"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const email = `auth-it-${suffix}@example.test`;
    const signupEmail = `signup-it-${suffix}@example.test`;
    const signupIp = "198.51.100.77";
    const resetEmail = `reset-it-${suffix}@example.test`;
    const resetIp = "198.51.100.88";
    const correlationId = `auth-it-${suffix}`;
    let userId = "";

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ consumePasswordResetToken } = await import(
        "../../src/server/services/password-reset-store"
      ));
      ({ hashPassword, verifyPassword } = await import(
        "../../src/lib/auth/password"
      ));
      ({
        generatePasswordResetToken,
        hashPasswordResetToken,
        getPasswordResetExpiry,
      } = await import("../../src/lib/auth/password-reset"));
      ({
        recordSignupFailure,
        recordPasswordResetCompletionFailure,
        checkSignupThrottle,
        hashThrottleValue,
      } = await import("../../src/server/services/auth-throttle-service"));

      const user = await prisma.user.create({
        data: {
          email,
          passwordHash: await hashPassword("OldPassword1!"),
        },
        select: { id: true },
      });
      userId = user.id;

      await prisma.session.create({
        data: {
          sessionToken: `auth-it-session-${suffix}`,
          userId,
          expires: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
    });

    after(async () => {
      if (!prisma) {
        return;
      }
      if (hashThrottleValue) {
        await prisma.authThrottle.deleteMany({
          where: {
            keyHash: {
              in: [
                hashThrottleValue(signupEmail),
                hashThrottleValue(signupIp),
                hashThrottleValue(resetEmail),
                hashThrottleValue(resetIp),
              ],
            },
          },
        });
      }
      if (userId) {
        await prisma.user.deleteMany({ where: { id: userId } });
      }
      await prisma.$disconnect();
    });

    function issueToken(expiresAt: Date = getPasswordResetExpiry()) {
      const token = generatePasswordResetToken();
      return {
        token,
        tokenHash: hashPasswordResetToken(token),
        expiresAt,
      };
    }

    it("consumes a reset token once, rotates the password, and revokes sessions", async () => {
      const issued = issueToken();
      await prisma.passwordResetToken.create({
        data: {
          userId,
          tokenHash: issued.tokenHash,
          expiresAt: issued.expiresAt,
        },
      });

      const newPasswordHash = await hashPassword("NewPassword1!");
      const reset = await consumePasswordResetToken({
        tokenHash: issued.tokenHash,
        passwordHash: newPasswordHash,
        now: new Date(),
      });

      assert.deepEqual(reset, { userId });

      const user = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true, emailVerified: true },
      });
      assert.equal(user.passwordHash, newPasswordHash);
      assert.equal(await verifyPassword("NewPassword1!", newPasswordHash), true);
      assert.equal(await verifyPassword("OldPassword1!", newPasswordHash), false);
      assert.equal(
        user.emailVerified,
        null,
        "a password reset must not mark the email verified"
      );

      assert.equal(
        await prisma.session.count({ where: { userId } }),
        0,
        "all sessions must be revoked"
      );
      assert.equal(
        await prisma.passwordResetToken.count({ where: { userId } }),
        0,
        "all reset tokens must be revoked"
      );

      const replay = await consumePasswordResetToken({
        tokenHash: issued.tokenHash,
        passwordHash: await hashPassword("ReplayPassword1!"),
        now: new Date(),
      });
      assert.equal(replay, null);
    });

    it("rejects an expired token without changing the password", async () => {
      const issued = issueToken(new Date(Date.now() - 1_000));
      await prisma.passwordResetToken.create({
        data: {
          userId,
          tokenHash: issued.tokenHash,
          expiresAt: issued.expiresAt,
        },
      });

      const current = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true },
      });

      const reset = await consumePasswordResetToken({
        tokenHash: issued.tokenHash,
        passwordHash: await hashPassword("ExpiredPassword1!"),
        now: new Date(),
      });
      assert.equal(reset, null);

      const after = await prisma.user.findUniqueOrThrow({
        where: { id: userId },
        select: { passwordHash: true },
      });
      assert.equal(after.passwordHash, current.passwordHash);
    });

    it("charges signup failures per hashed email and IP until blocked", async () => {
      for (let attempt = 1; attempt <= 4; attempt += 1) {
        await recordSignupFailure(signupEmail, signupIp, correlationId);
        const decision = await checkSignupThrottle(
          signupEmail,
          signupIp,
          correlationId
        );
        assert.equal(decision.blocked, false, `attempt ${attempt} must pass`);
      }

      await recordSignupFailure(signupEmail, signupIp, correlationId);
      const blocked = await checkSignupThrottle(
        signupEmail,
        signupIp,
        correlationId
      );
      assert.equal(blocked.blocked, true);
      assert.ok(blocked.retryAfterSeconds > 0);

      const emailHash = hashThrottleValue(signupEmail);
      const ipHash = hashThrottleValue(signupIp);
      const rows = await prisma.authThrottle.findMany({
        where: { keyHash: { in: [emailHash, ipHash] } },
        select: { keyHash: true, attempts: true, blockedUntil: true },
      });
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.equal(row.keyHash.length, 64);
        assert.notEqual(row.keyHash, signupEmail);
        assert.notEqual(row.keyHash, signupIp);
        assert.equal(row.attempts, 5);
      }

      const emailRow = rows.find((row) => row.keyHash === emailHash);
      const ipRow = rows.find((row) => row.keyHash === ipHash);
      assert.ok(emailRow?.blockedUntil, "the email scope must block");
      assert.equal(
        ipRow?.blockedUntil,
        null,
        "the IP scope has a higher threshold"
      );
    });

    it("charges reset token failures per email and IP", async () => {
      await recordPasswordResetCompletionFailure(
        resetEmail,
        resetIp,
        correlationId
      );

      const emailHash = hashThrottleValue(resetEmail);
      const ipHash = hashThrottleValue(resetIp);
      let rows = await prisma.authThrottle.findMany({
        where: { keyHash: { in: [emailHash, ipHash] } },
        select: { keyHash: true, attempts: true },
      });
      assert.equal(rows.length, 2);
      for (const row of rows) {
        assert.equal(row.attempts, 1);
      }

      // A token that does not resolve to an account can only charge the IP.
      await recordPasswordResetCompletionFailure(null, resetIp, correlationId);
      rows = await prisma.authThrottle.findMany({
        where: { keyHash: { in: [emailHash, ipHash] } },
        select: { keyHash: true, attempts: true },
      });
      assert.equal(
        rows.find((row) => row.keyHash === emailHash)?.attempts,
        1
      );
      assert.equal(rows.find((row) => row.keyHash === ipHash)?.attempts, 2);
    });
  }
);
