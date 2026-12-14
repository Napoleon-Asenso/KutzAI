import "server-only";
import { randomUUID } from "node:crypto";
import {
  Prisma,
  SignupRequestStatus,
} from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { isUniqueConstraintError } from "@/lib/db/prisma-errors";

/**
 * A PENDING claim older than this is considered abandoned. The create path is
 * expected to finish in seconds; the window only exists so a crashed process
 * cannot block the same idempotency key forever.
 */
const PENDING_CLAIM_TTL_MS = 5 * 60 * 1000;
const ABANDONED_CLAIM_RETENTION_MS = 24 * 60 * 60 * 1000;

export interface SignupRequestRecord {
  status: SignupRequestStatus;
  email: string;
  userId: string | null;
  workspaceId: string | null;
  createdAt: Date;
}

export type SignupRequestClaim =
  | { kind: "claimed"; claimToken: string }
  | { kind: "existing"; request: SignupRequestRecord };

export class SignupClaimLostError extends Error {
  constructor() {
    super("Signup claim was taken over before the account transaction");
    this.name = "SignupClaimLostError";
  }
}

const SIGNUP_REQUEST_SELECT = {
  status: true,
  email: true,
  userId: true,
  workspaceId: true,
  createdAt: true,
} satisfies Prisma.SignupRequestSelect;

export async function findSignupRequest(
  idempotencyKey: string
): Promise<SignupRequestRecord | null> {
  return prisma.signupRequest.findUnique({
    where: { idempotencyKey },
    select: SIGNUP_REQUEST_SELECT,
  });
}

export async function claimSignupRequest(
  idempotencyKey: string,
  email: string,
  now: Date
): Promise<SignupRequestClaim> {
  const staleBefore = new Date(now.getTime() - PENDING_CLAIM_TTL_MS);
  const existing = await findSignupRequest(idempotencyKey);

  if (existing) {
    if (
      existing.status === SignupRequestStatus.PENDING &&
      existing.createdAt.getTime() <= staleBefore.getTime()
    ) {
      // Exactly one caller can take over an abandoned claim. Everyone else
      // observes the fresh claim and reports that creation is in progress.
      const claimToken = randomUUID();
      const takeover = await prisma.signupRequest.updateMany({
        where: {
          idempotencyKey,
          status: SignupRequestStatus.PENDING,
          createdAt: { lte: staleBefore },
        },
        data: { email, createdAt: now, claimToken },
      });

      if (takeover.count === 1) {
        return { kind: "claimed", claimToken };
      }

      const raced = await findSignupRequest(idempotencyKey);
      if (raced) {
        return { kind: "existing", request: raced };
      }
    }

    return { kind: "existing", request: existing };
  }

  // Keep abandoned claims from accumulating. A claim that was never retried
  // is useless after a day and must not retain the email forever.
  await prisma.signupRequest.deleteMany({
    where: {
      status: SignupRequestStatus.PENDING,
      createdAt: {
        lte: new Date(now.getTime() - ABANDONED_CLAIM_RETENTION_MS),
      },
    },
  });

  try {
    const claimToken = randomUUID();
    await prisma.signupRequest.create({
      data: { idempotencyKey, email, claimToken },
    });
    return { kind: "claimed", claimToken };
  } catch (err) {
    if (!isUniqueConstraintError(err, "idempotencyKey")) {
      throw err;
    }

    const raced = await findSignupRequest(idempotencyKey);
    if (raced) {
      return { kind: "existing", request: raced };
    }
    throw err;
  }
}

export async function markSignupRequestSucceeded(
  tx: Prisma.TransactionClient,
  idempotencyKey: string,
  claimToken: string,
  userId: string,
  workspaceId: string
): Promise<void> {
  const updated = await tx.signupRequest.updateMany({
    where: {
      idempotencyKey,
      status: SignupRequestStatus.PENDING,
      claimToken,
    },
    data: {
      status: SignupRequestStatus.SUCCEEDED,
      userId,
      workspaceId,
    },
  });

  if (updated.count !== 1) {
    // A newer claim owns the key. Roll back this account instead of creating
    // a second account for an abandoned request.
    throw new SignupClaimLostError();
  }
}

export async function releaseSignupRequest(
  idempotencyKey: string,
  claimToken: string
): Promise<void> {
  // A completed request is never released. Only this exact unfinished claim
  // is removed so a newer claim is never deleted by a stale caller.
  await prisma.signupRequest.deleteMany({
    where: {
      idempotencyKey,
      claimToken,
      status: SignupRequestStatus.PENDING,
    },
  });
}
