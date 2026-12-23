import { prisma } from "@/lib/db/prisma";
import { logEvent } from "@/lib/logger";

/**
 * Claim the next available job using PostgreSQL FOR UPDATE SKIP LOCKED.
 * Only one worker can claim a job at a time. Stale leases are reclaimed
 * after the configured timeout.
 */
export async function claimJob(leaseSeconds: number = 300) {
  const staleAt = new Date(Date.now() - leaseSeconds * 1000);

  const job = await prisma.$queryRawUnsafe<any[]>(
    `
    WITH claimed AS (
      UPDATE "Job"
      SET status = 'RUNNING',
          "lockedAt" = now(),
          attempts = attempts + 1,
          "updatedAt" = now()
      WHERE id = (
        SELECT id FROM "Job"
        WHERE status = 'QUEUED'
          AND ("lockedAt" IS NULL OR "lockedAt" < $1)
        ORDER BY "priority" DESC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      )
      RETURNING *
    )
    SELECT * FROM claimed;
    `,
    [staleAt]
  );

  if (job.length === 0) {
    return null;
  }

  const row = job[0];
  logEvent("info", "Job claimed", {
    jobId: row.id,
    type: row.type,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    attempts: row.attempts,
  });

  return {
    id: row.id,
    workspaceId: row.workspaceId,
    projectId: row.projectId,
    type: row.type,
    status: row.status,
    input: row.input,
    output: row.output,
    attempts: row.attempts,
    maxAttempts: row.maxAttempts,
    idempotencyKey: row.idempotencyKey,
    lockedAt: row.lockedAt,
  };
}
