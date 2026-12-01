# Database Schema

Applies to Prisma, PostgreSQL, migrations, and every query in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. The Prisma schema in PRD section 10 is canonical. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Canonical schema

- Do not rename models, fields, enums, or relations. Do not change enum values.
- Do not change credit ledger semantics.
- Every tenant-owned table carries `workspaceId`.
- IDs are CUIDs. Money is integer cents. Timestamps are UTC. Durations are milliseconds.
- Use PostgreSQL 15 or newer.
- Do not add a new database, ORM, or query layer.

## 2. Migrations

- Use Prisma migrations. Commit every migration.
- Never use `prisma db push` against a shared or production database.
- Run `prisma format` and `prisma validate` before finishing schema work.
- Run the migration check in CI before deploy.
- Use expand-and-contract for destructive changes.
- Never edit a migration that has already been applied or merged. Add a new migration.
- Every schema change needs a short explanation in the task report.
- Use the managed PostgreSQL pooler or PgBouncer in production.

## 3. Tenant isolation

- Include `workspaceId` in the `where` clause of every read and write of tenant-owned data.
- Never trust a client-supplied workspace ID. Resolve it from the session and membership.
- Use explicit `select` or `include` fields. Never return a full Prisma record to the client.
- Use raw SQL only for reviewed migration DDL, the reviewed queue claim query, or a case Prisma cannot express. Parameterize every value and get it reviewed.
- Never run an external provider call inside a database transaction.
- Use `prisma.$transaction` for credit, membership, subscription, and ownership changes.

## 4. Money and credits

- Keep the credit ledger append-only.
- `CreditAccount` is a materialized balance. Update it in the same transaction as the ledger row.
- `availableBalance` must equal the ledger sum minus `reserved`. Reconciliation must prove it.
- `RESERVE` writes a negative amount and a positive `reservedDelta`.
- `CONSUME` writes a zero amount and a negative `reservedDelta`.
- `RELEASE` writes a positive amount and a negative `reservedDelta`.
- `GRANT`, `REFUND`, `EXPIRE`, and `ADJUST` change only `availableBalance`.
- A billable job has at most one active credit hold. Resolve each hold exactly once.
- Never let `availableBalance` or `reserved` go below zero.
- Store money in integer cents. Never use floats for money.

## 5. Required invariants

- Exactly one `OWNER` per workspace. Enforce it in a transaction and a partial unique index.
- One current `AnalysisRun` per project. Clear the previous `isCurrent` run in a transaction and enforce a partial unique index.
- Create a clip version first, then update `Clip.currentVersionId` in a transaction.
- `CutListItem` keeps its candidate reference so score, quote, and rationale stay traceable.
- `Subscription.currentPeriodStart` and `currentPeriodEnd` are null until the first verified payment activates the subscription.
- `WebhookEvent.providerEventId` is unique per provider. Store the event before processing.
- `WebhookEvent.workspaceId` may be null until the event is matched to a workspace.
- `Job.input` and `Job.output` are JSON validated by Zod at the worker boundary. Never store secrets in them.
- Use soft delete only for projects and workspaces where recovery or audit requires it. Media purge is a hard delete from storage.
- Keep the audit log append-only. Audit records survive customer deletion where the law permits.

## 6. Indexes and queries

- Add indexes for workspace, project, status, job lease, credit ledger, and webhook lookups.
- Paginate expensive lists and filter on the server.
- Do not add a derived column without a reconciliation rule.
- Do not add row-level security in v1 unless approved. Application authorization is the launch model.
- Do not store secrets or payment credentials in any column. Raw webhook payloads belong only in the audited `WebhookEvent.payload`.
