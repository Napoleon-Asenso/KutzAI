import "server-only";
import { isPasswordResetTokenExpired } from "@/lib/auth/password-reset-policy";
import { prisma } from "@/lib/db/prisma";

export interface PasswordResetClaim {
  tokenHash: string;
  passwordHash: string;
  now: Date;
}

/**
 * Claims a reset token and changes the password in one transaction. Returns
 * null when the token is missing, expired, already used, or lost a race.
 */
export async function consumePasswordResetToken({
  tokenHash,
  passwordHash,
  now,
}: PasswordResetClaim): Promise<{ userId: string } | null> {
  const tokenRecord = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, usedAt: true },
  });

  if (
    !tokenRecord ||
    tokenRecord.usedAt !== null ||
    isPasswordResetTokenExpired(tokenRecord.expiresAt, now)
  ) {
    return null;
  }

  return prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: {
        id: tokenRecord.id,
        usedAt: null,
        expiresAt: { gt: now },
      },
      data: { usedAt: now },
    });

    if (claimed.count === 0) {
      return null;
    }

    // A reset proves control of the inbox, but verification is a separate
    // product flow. Never mark the account verified from a password reset.
    await tx.user.update({
      where: { id: tokenRecord.userId },
      data: { passwordHash },
    });

    await tx.passwordResetToken.deleteMany({
      where: { userId: tokenRecord.userId },
    });
    await tx.session.deleteMany({ where: { userId: tokenRecord.userId } });

    return { userId: tokenRecord.userId };
  });
}
