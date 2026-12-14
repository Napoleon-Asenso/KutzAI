import { Prisma } from "@prisma/client";

/**
 * Prisma raises P2002 when PostgreSQL rejects a duplicate unique key. The
 * signup flow uses unique constraints for User.email and
 * SignupRequest.idempotencyKey, so the caller must know which one won.
 */
export function isUniqueConstraintError(
  err: unknown,
  field?: string
): boolean {
  if (
    !(err instanceof Prisma.PrismaClientKnownRequestError) ||
    err.code !== "P2002"
  ) {
    return false;
  }

  if (!field) {
    return true;
  }

  const target = err.meta?.target;
  const targets = Array.isArray(target)
    ? target.map(String)
    : typeof target === "string"
      ? [target]
      : [];

  return targets.some(
    (targetValue) =>
      targetValue === field || targetValue.includes(field)
  );
}
