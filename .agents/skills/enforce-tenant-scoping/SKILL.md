---
name: enforce-tenant-scoping
description: Enforces tenant isolation for every fluxAi Prisma read, write, update, delete, credit check, and project, clip, document, job, or billing lookup. Use when adding or reviewing server actions, route handlers, data access helpers, workspace membership checks, credit queries, or any code that touches workspace-owned records.
compatibility: Designed for Antigravity with Next.js App Router, TypeScript, Prisma, PostgreSQL, and Auth.js.
metadata:
  version: "1.0"
  owner: fluxAi
---

# Enforce Tenant Scoping

## Read first

- `AGENTS.md` sections 3.4 and 5.4.
- `docs/fluxAi-PRD.md` FR-004, FR-015, FR-121, FR-123, FR-124, and FR-150.
- `.agents/rules/security.md`
- `.agents/rules/database-schema.md`

If these sources conflict, stop and ask. Do not choose a side on your own.

## Workflow

1. Resolve the authenticated `userId` from the server session.
2. Resolve the active `workspaceId` and membership from the database. Never take either value from the client.
3. Resolve the role with the central `requireWorkspaceRole` helper.
4. Add `workspaceId` to every tenant-owned query.
5. Add `userId` or `createdById` when the record is personal or creator-owned.
6. For child records, join through the parent record and check the parent workspace.
7. For credit, membership, subscription, or ownership changes, use `prisma.$transaction`.
8. Add a cross-workspace test that proves the request fails closed.
9. Report the entities changed and the tests added.

## Hard rules

- ALWAYS scope every tenant-owned read by `workspaceId`.
- ALWAYS scope credit account, ledger, payment, and subscription reads by `workspaceId`. NEVER return another workspace's billing record.
- ALWAYS include `userId` or `createdById` when the query is personal or creator-owned.
- ALWAYS use `createdById` for attribution and for resources that are explicitly personal. NEVER use it as a substitute for workspace membership. Agency members share workspace records subject to role.
- ALWAYS use a query shape that includes the workspace scope. Use `findFirst` with `{ id, workspaceId }` when the record is identified by a non-unique id.
- ALWAYS use `findUnique({ where: { workspaceId } })` only when `workspaceId` is the unique key, such as `CreditAccount`.
- ALWAYS join child records through a parent that is scoped by `workspaceId`.
- ALWAYS call `requireWorkspaceRole` on every workspace-owned read or mutation.
- ALWAYS use the signed invite token for invite acceptance. ALWAYS use signature verification for webhooks. ALWAYS use the separate admin authentication for admin routes.
- ALWAYS return 403 when the membership or role check fails.
- ALWAYS use `prisma.$transaction` for credit, membership, subscription, and ownership changes.
- ALWAYS keep customer-facing queries inside one workspace.
- ALWAYS allow cross-workspace reads only through the separate admin surface with MFA, an allowlist, and an audit record.
- ALWAYS audit billing, role, invite, removal, deletion, credit adjustment, export, and admin actions.
- ALWAYS add a test that a second workspace cannot read, update, delete, or export the record.
- NEVER query a tenant-owned record by bare `id` with `findUnique`.
- NEVER trust a client-supplied `workspaceId`, `userId`, role, plan, price, or credit balance.
- NEVER rely on hidden UI or client-side checks for authorization.
- NEVER return a full Prisma record to the client. Select fields and map to a DTO.
- NEVER use raw SQL without a `workspaceId` filter and a review.
- NEVER expose an admin cross-workspace query to a customer session.
- NEVER cache tenant data in a way that can serve another workspace.
- NEVER use row-level security as the only defense in v1. Application authorization is the launch model.
- NEVER skip the cross-workspace test because the feature works in the happy path.

## Required query shapes

Use the narrowest safe shape:

```ts
// Tenant-owned record
await prisma.project.findFirst({
  where: { id: projectId, workspaceId },
  select: { id: true, title: true, status: true },
});

// Child record
await prisma.clip.findFirst({
  where: { id: clipId, workspaceId },
  select: { id: true, projectId: true, status: true },
});

// Personal or creator-owned record
await prisma.clip.findFirst({
  where: { id: clipId, workspaceId, createdById: userId },
  select: { id: true, status: true },
});
```

Do not use `findUnique({ where: { id } })` for tenant-owned records.

## Stop conditions

- Stop if the active workspace cannot be resolved from the session.
- Stop if a child table has no path to `workspaceId`.
- Stop if a task asks for a global query across workspaces without admin authentication and an audit record.
- Stop if the role matrix does not cover the action.
- Stop if a credit or billing query would expose another workspace.

## Done when

- Every changed query is scoped by `workspaceId`.
- Every mutation has a server-side role check.
- Every changed entity has a cross-workspace test.
- Every sensitive action writes an audit record.
- The final report lists the scoped queries, role checks, and tests.
