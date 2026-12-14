import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import type { EmailMessage, EmailProvider } from "../../src/lib/providers/email/email-provider";

try {
  process.loadEnvFile(".env");
} catch {
  // The file is optional; CI supplies environment variables directly.
}

const databaseConfigured = Boolean(process.env.DATABASE_URL);

type PrismaModule = typeof import("../../src/lib/db/prisma");
type PasswordModule = typeof import("../../src/lib/auth/password");
type VerificationServiceModule = typeof import("../../src/server/services/email-verification-service");
type VerificationPolicyModule = typeof import("../../src/lib/auth/verification-policy");

function extractCodeFromMessage(message: EmailMessage | undefined): string {
  assert.ok(message, "expected a verification email message to be sent");
  const match = message.text.match(/\b(\d{4})\b/);
  assert.ok(match?.[1], "verification email must include a 4-digit code");
  return match[1];
}

describe(
  "email verification database lifecycle integration",
  { skip: databaseConfigured ? false : "DATABASE_URL is not configured" },
  () => {
    let prisma: PrismaModule["prisma"];
    let hashPassword: PasswordModule["hashPassword"];
    let prepareEmailVerificationCode: VerificationServiceModule["prepareEmailVerificationCode"];
    let resendVerificationEmail: VerificationServiceModule["resendVerificationEmail"];
    let verifyEmailCode: VerificationServiceModule["verifyEmailCode"];
    let EMAIL_VERIFICATION_CODE_TTL_MS: VerificationPolicyModule["EMAIL_VERIFICATION_CODE_TTL_MS"];
    let EMAIL_VERIFICATION_MAX_ATTEMPTS: VerificationPolicyModule["EMAIL_VERIFICATION_MAX_ATTEMPTS"];

    const suffix = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const createdUserIds: string[] = [];

    before(async () => {
      ({ prisma } = await import("../../src/lib/db/prisma"));
      ({ hashPassword } = await import("../../src/lib/auth/password"));
      ({
        prepareEmailVerificationCode,
        resendVerificationEmail,
        verifyEmailCode,
      } = await import("../../src/server/services/email-verification-service"));
      ({
        EMAIL_VERIFICATION_CODE_TTL_MS,
        EMAIL_VERIFICATION_MAX_ATTEMPTS,
      } = await import("../../src/lib/auth/verification-policy"));
    });

    after(async () => {
      if (!prisma) {
        return;
      }
      if (createdUserIds.length > 0) {
        await prisma.emailVerification.deleteMany({
          where: { userId: { in: createdUserIds } },
        });
        await prisma.user.deleteMany({
          where: { id: { in: createdUserIds } },
        });
      }
      await prisma.$disconnect();
    });

    async function createUnverifiedUser(tag: string) {
      const user = await prisma.user.create({
        data: {
          email: `verify-${tag}-${suffix}@example.test`,
          name: "Verify Test User",
          passwordHash: await hashPassword("ValidPass123!"),
        },
        select: { id: true, email: true },
      });
      createdUserIds.push(user.id);
      return user;
    }

    it("stores a temporary verification record with expiry, verifies within TTL, and deletes temporary details after verification", async () => {
      const user = await createUnverifiedUser("happy");
      const sentMessages: EmailMessage[] = [];
      const captureProvider: EmailProvider = {
        async send(message) {
          sentMessages.push(message);
        },
      };

      const sendResult = await resendVerificationEmail(user.id, captureProvider);
      assert.equal(sendResult.ok, true);
      assert.equal(sentMessages.length, 1);

      const sentCode = extractCodeFromMessage(sentMessages[0]);

      const tempRow = await prisma.emailVerification.findUnique({
        where: { userId: user.id },
      });
      assert.ok(tempRow, "temporary row must exist in EmailVerification");
      assert.notEqual(tempRow.codeHash, sentCode, "code must be hashed at rest");
      assert.equal(tempRow.attempts, 0);
      assert.ok(tempRow.sentAt instanceof Date);

      const ttlMs = tempRow.expiresAt.getTime() - tempRow.createdAt.getTime();
      assert.ok(
        ttlMs >= EMAIL_VERIFICATION_CODE_TTL_MS - 5_000 &&
          ttlMs <= EMAIL_VERIFICATION_CODE_TTL_MS + 5_000,
        "verification code must be valid for the configured TTL window"
      );

      const verifyResult = await verifyEmailCode(user.id, sentCode);
      assert.deepEqual(verifyResult, { ok: true, data: { verified: true } });

      const verifiedUser = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { emailVerified: true },
      });
      assert.ok(
        verifiedUser.emailVerified instanceof Date,
        "User.emailVerified must be set after verification"
      );

      const remainingTempRows = await prisma.emailVerification.count({
        where: { userId: user.id },
      });
      assert.equal(
        remainingTempRows,
        0,
        "temporary EmailVerification details must be deleted after email is verified"
      );

      const resendAfterVerify = await resendVerificationEmail(
        user.id,
        captureProvider
      );
      assert.equal(resendAfterVerify.ok, false);
      if (!resendAfterVerify.ok) {
        assert.equal(resendAfterVerify.error.code, "EMAIL_ALREADY_VERIFIED");
      }
      assert.equal(
        await prisma.emailVerification.count({ where: { userId: user.id } }),
        0
      );
    });

    it("rejects an expired code and deletes the expired temporary verification row", async () => {
      const user = await createUnverifiedUser("expired");
      const prepared = await prepareEmailVerificationCode(
        new Date(Date.now() - EMAIL_VERIFICATION_CODE_TTL_MS - 1_000)
      );

      await prisma.emailVerification.create({
        data: {
          userId: user.id,
          codeHash: prepared.codeHash,
          expiresAt: prepared.expiresAt,
          attempts: 0,
        },
      });

      const result = await verifyEmailCode(user.id, prepared.code);
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "EMAIL_VERIFICATION_CODE_EXPIRED");
      }

      const afterUser = await prisma.user.findUniqueOrThrow({
        where: { id: user.id },
        select: { emailVerified: true },
      });
      assert.equal(afterUser.emailVerified, null);

      const remainingTempRows = await prisma.emailVerification.count({
        where: { userId: user.id },
      });
      assert.equal(
        remainingTempRows,
        0,
        "expired temporary verification row must be removed"
      );
    });

    it("enforces attempt limits on wrong codes and clears temporary row once a new code succeeds", async () => {
      const user = await createUnverifiedUser("attempts");
      const sentMessages: EmailMessage[] = [];
      const captureProvider: EmailProvider = {
        async send(message) {
          sentMessages.push(message);
        },
      };

      const firstSend = await resendVerificationEmail(user.id, captureProvider);
      assert.equal(firstSend.ok, true);
      const firstCode = extractCodeFromMessage(sentMessages[0]);
      const wrongCode = firstCode === "0000" ? "9999" : "0000";

      for (let attempt = 1; attempt <= EMAIL_VERIFICATION_MAX_ATTEMPTS; attempt += 1) {
        const res = await verifyEmailCode(user.id, wrongCode);
        assert.equal(res.ok, false);
        if (!res.ok) {
          if (attempt < EMAIL_VERIFICATION_MAX_ATTEMPTS) {
            assert.equal(res.error.code, "EMAIL_VERIFICATION_INVALID_CODE");
          } else {
            assert.equal(
              res.error.code,
              "EMAIL_VERIFICATION_TOO_MANY_ATTEMPTS"
            );
          }
        }
      }

      // Even if the correct first code is supplied after hitting the attempt limit,
      // it must remain blocked until a new code is issued.
      const blockedCorrect = await verifyEmailCode(user.id, firstCode);
      assert.equal(blockedCorrect.ok, false);
      if (!blockedCorrect.ok) {
        assert.equal(
          blockedCorrect.error.code,
          "EMAIL_VERIFICATION_TOO_MANY_ATTEMPTS"
        );
      }

      // Simulate cooldown elapsed by clearing sentAt, then resend a fresh code.
      await prisma.emailVerification.update({
        where: { userId: user.id },
        data: { sentAt: new Date(Date.now() - 120_000) },
      });

      const secondSend = await resendVerificationEmail(user.id, captureProvider);
      assert.equal(secondSend.ok, true);
      const secondCode = extractCodeFromMessage(sentMessages[1]);

      const resetRow = await prisma.emailVerification.findUniqueOrThrow({
        where: { userId: user.id },
      });
      assert.equal(resetRow.attempts, 0);

      const finalVerify = await verifyEmailCode(user.id, secondCode);
      assert.deepEqual(finalVerify, { ok: true, data: { verified: true } });
      assert.equal(
        await prisma.emailVerification.count({ where: { userId: user.id } }),
        0
      );
    });
  }
);
