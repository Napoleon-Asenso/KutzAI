---
name: manage-prisma-migrations
description: Authors safe fluxAi Prisma schema changes and PostgreSQL migrations, including relations, indexes, partial unique indexes, enum changes, backfills, and expand-and-contract rollouts. Use when changing prisma/schema.prisma, adding migrations, altering enums, adding indexes, reconciling usage counters, or reviewing destructive database changes.
compatibility: Designed for Antigravity with Prisma, PostgreSQL 15 or newer, and the Next.js App Router codebase.
metadata:
  version: "1.0"
  owner: fluxAi
---

# Manage Prisma Migrations

## Read first

- `AGENTS.md` sections 2.5, 3.4, and 5.4.
- `docs/fluxAi-PRD.md` section 10 and its schema notes.
- `.agents/rules/database-schema.md`
- `.agents/rules/security.md`
- `.agents/rules/money-and-billing.md`

If these sources conflict, stop and ask. The PRD schema is canonical.

## Workflow

1. Read the current `prisma/schema.prisma` and the PRD schema notes.
2. Classify the change as additive, destructive, enum, relation, index, backfill, or data correction.
3. For a destructive change, write an expand-and-contract plan.
4. Add a new migration. Never edit a migration that has already been applied or merged.
5. Add required SQL partial unique indexes for one Owner per workspace and one current AnalysisRun per project.
6. Backfill existing rows in bounded batches.
7. Update seed data for all four plans when plan fields change.
8. Run `prisma format` and `prisma validate`.
9. Apply the migration to a test database and test the rollback or roll-forward path.
10. Update application code, tests, and usage-counter reconciliation.
11. Report the migration name, data impact, and rollback plan.

## Hard rules

- ALWAYS treat the PRD schema as the canonical data model.
- ALWAYS use Prisma migrations. NEVER use `prisma db push` against a shared or production database.
- ALWAYS commit the migration and schema change together.
- ALWAYS run `prisma format` and `prisma validate`.
- ALWAYS run the migration check in CI before deploy.
- ALWAYS use expand-and-contract for destructive changes.
- ALWAYS add a new migration instead of editing an applied migration.
- ALWAYS preserve `workspaceId` on every tenant-owned table.
- ALWAYS verify the `onDelete` behavior of every relation before changing it.
- NEVER let a user deletion cascade-delete another member's work. Reassign or anonymize creator references.
- ALWAYS keep IDs as CUIDs, money as integer cents, timestamps as UTC, and durations as milliseconds.
- ALWAYS add the partial unique index for exactly one `OWNER` per workspace.
- ALWAYS add the partial unique index for one current `AnalysisRun` per project.
- ALWAYS create a clip version before updating `Clip.currentVersionId` in a transaction.
- ALWAYS keep `CutListItem.candidateId` traceable after edits.
- ALWAYS keep `CreditAccount.availableBalance` consistent with the credit ledger.
- ALWAYS keep usage counters consistent with ledger and asset tables.
- ALWAYS backfill in bounded batches with progress logging.
- ALWAYS add a non-null column with a default or a staged backfill.
- ALWAYS test the migration against a copy of production-shaped data.
- ALWAYS use a managed PostgreSQL pooler or PgBouncer in production.
- NEVER rename or remove a model, field, enum, or relation in one step.
- NEVER change an enum value in place. Add the new value, migrate data, then remove the old value in a later release.
- NEVER drop a column before all deployed code stops reading and writing it.
- NEVER add a required relation without a backfill plan.
- NEVER add a derived column without a reconciliation rule.
- NEVER use floats for money.
- NEVER store secrets or payment credentials in a column.
- NEVER add row-level security in v1 without approval.
- NEVER skip the migration test because the schema validates.
- NEVER let a migration block production during deploy.

## Critical invariants

- ALWAYS keep `WebhookEvent.providerEventId` unique per provider.
- ALWAYS allow `WebhookEvent.workspaceId` to be null until the event is matched.
- ALWAYS keep `Subscription.currentPeriodStart` and `currentPeriodEnd` null until the first verified payment.
- ALWAYS allow at most one active credit hold per job.
- ALWAYS resolve each hold exactly once.
- NEVER let `availableBalance` or `reserved` go below zero.
- ALWAYS validate `Job.input` and `Job.output` with Zod at the worker boundary. NEVER store secrets in them.
- ALWAYS keep the audit log append-only.
- ALWAYS use soft delete only for projects and workspaces. Media purge is a hard delete.
- ALWAYS seed all four plans when plan fields change.

## Expand-and-contract pattern

1. Expand: add the new nullable column, table, or enum value.
2. Dual write: write both old and new shapes while old code still runs.
3. Backfill: fill existing rows in batches.
4. Switch reads: move application reads to the new shape.
5. Contract: remove the old column, table, or enum value in a later migration.

Do not combine all five steps in one deploy.

## Stop conditions

- Stop if the migration would lock a large table for an unbounded time.
- Stop if the change would break a deployed worker or web version.
- Stop if a required backfill has no batching plan.
- Stop if a partial unique index would fail on existing data.
- Stop if a plan seed change would alter a live price without grandfathering.
- Stop if the change would cross a workspace boundary.

## Done when

- The schema and migration are committed.
- `prisma format` and `prisma validate` pass.
- The migration applies to a test database.
- The backfill and rollback paths are tested.
- Usage counters and credit balances are reconciled.
- The final report lists the migration, data impact, tests, and rollback plan.
