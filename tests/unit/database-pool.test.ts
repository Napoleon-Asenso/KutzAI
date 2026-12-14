import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Prisma } from "@prisma/client";
import {
  DATABASE_POOL_SIZE,
  createDatabasePool,
} from "../../src/lib/db/pool";
import { isUniqueConstraintError } from "../../src/lib/db/prisma-errors";

describe("database pool", () => {
  it("uses exactly 10 connections per server process", async () => {
    assert.equal(DATABASE_POOL_SIZE, 10);

    const bundle = createDatabasePool(
      "postgresql://user:pass@localhost:5432/fluxai?schema=public&connection_limit=99&pool_timeout=20&pgbouncer=true&statement_cache_size=50"
    );

    assert.equal(bundle.pool.options.max, 10);
    assert.equal(bundle.schema, "public");
    const pgUrl = new URL(bundle.pool.options.connectionString ?? "");
    assert.equal(pgUrl.searchParams.has("schema"), false);
    assert.equal(pgUrl.searchParams.has("connection_limit"), false);
    assert.equal(pgUrl.searchParams.has("pgbouncer"), false);

    await bundle.pool.end();
  });
});

describe("prisma unique constraint errors", () => {
  function uniqueError(target: string[]): Prisma.PrismaClientKnownRequestError {
    return new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "6.19.3",
      meta: { target },
    });
  }

  it("matches only the requested unique field", () => {
    const error = uniqueError(["email"]);
    assert.equal(isUniqueConstraintError(error, "email"), true);
    assert.equal(isUniqueConstraintError(error, "idempotencyKey"), false);
  });

  it("ignores non-unique errors", () => {
    assert.equal(isUniqueConstraintError(new Error("boom"), "email"), false);
  });
});
