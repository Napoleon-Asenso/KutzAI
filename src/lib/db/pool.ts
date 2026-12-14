import "server-only";
import { Pool } from "pg";
import { logEvent } from "@/lib/observability/logger";

/**
 * Ten connections per server process. Each Next.js server instance owns one
 * pool; creating a pool per request would leak connections and exhaust
 * PostgreSQL under load.
 */
export const DATABASE_POOL_SIZE = 10;

const PRISMA_ONLY_URL_PARAMS = [
  "schema",
  "connection_limit",
  "pool_timeout",
  "pgbouncer",
  "statement_cache_size",
] as const;

export interface DatabasePoolBundle {
  pool: Pool;
  schema?: string;
}

export function createDatabasePool(databaseUrl: string): DatabasePoolBundle {
  const parsed = new URL(databaseUrl);
  const schema = parsed.searchParams.get("schema") ?? undefined;

  // `pg` does not understand Prisma's connection-pool parameters. Strip them
  // so pg never treats them as PostgreSQL server options.
  for (const param of PRISMA_ONLY_URL_PARAMS) {
    parsed.searchParams.delete(param);
  }

  const pool = new Pool({
    connectionString: parsed.toString(),
    max: DATABASE_POOL_SIZE,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  pool.on("error", (err) => {
    logEvent("error", "Database pool error", {
      detail: err.name,
    });
  });

  return { pool, schema };
}
