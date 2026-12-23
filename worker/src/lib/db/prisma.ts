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

  let pool: Pool;
  let schema: string | undefined;

  if (globalForPrisma.prismaPool) {
    pool = globalForPrisma.prismaPool;
    schema = globalForPrisma.prismaPoolSchema;
  } else {
    pool = createDatabasePool(env.DATABASE_URL);
  }

  globalForPrisma.prismaPool = pool;
  globalForPrisma.prismaPoolSchema = schema;

  const adapter = new PrismaPg(
    pool,
    schema ? { schema } : undefined
  );

  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

globalForPrisma.prisma = prisma;
