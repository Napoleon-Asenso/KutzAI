import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import type { Pool } from "pg";
import { getServerEnv } from "@/lib/config/env";
import { createDatabasePool } from "@/lib/db/pool";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  prismaPool: Pool | undefined;
  prismaPoolSchema: string | undefined;
};

function createPrismaClient(): PrismaClient {
  const env = getServerEnv();

  // Reuse the pool across Next.js hot reloads so development does not open a
  // new set of connections every time a server module changes.
  const poolBundle = globalForPrisma.prismaPool
    ? {
        pool: globalForPrisma.prismaPool,
        schema: globalForPrisma.prismaPoolSchema,
      }
    : createDatabasePool(env.DATABASE_URL);

  globalForPrisma.prismaPool = poolBundle.pool;
  globalForPrisma.prismaPoolSchema = poolBundle.schema;

  const adapter = new PrismaPg(
    poolBundle.pool,
    poolBundle.schema ? { schema: poolBundle.schema } : undefined
  );

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;
