---
name: enforce-flutterwave-billing
description: Implements and reviews fluxAi Flutterwave USD subscriptions, checkout, webhook verification, subscription states, plan limits, credits, and entitlement checks. Use when changing billing, plans, checkout, webhooks, invoices, dunning, upgrades, downgrades, credit grants, or payment-related access control.
compatibility: Designed for Antigravity with Next.js App Router, TypeScript, Prisma, PostgreSQL, Auth.js, and Flutterwave.
metadata:
  version: "1.0"
  owner: fluxAi
---

# Enforce Flutterwave Billing

## Read first

- `AGENTS.md` sections 2.2, 2.3, 3.2, and 3.3.
- `docs/fluxAi-PRD.md` sections 5.2, 5.9, and 8.4, and FR-010 through FR-018 and FR-110 through FR-118.
- `.agents/rules/money-and-billing.md`
- `.agents/rules/security.md`
- `.agents/rules/database-schema.md`

If these sources conflict, stop and ask. Do not invent a price, state, or entitlement.

## Workflow

1. Resolve the workspace, membership, and role from the server session. For signup, create the personal Free workspace, Owner membership, CreditAccount, and first UsagePeriod in one transaction.
2. Identify the plan, price, credits, and limits from the `Plan` table.
3. For checkout, confirm the Owner role and use Flutterwave hosted checkout in USD.
4. For a webhook, verify the signature, persist the event, re-query Flutterwave, and process idempotently.
5. Update the subscription state and grant credits only after verified payment.
6. Enforce plan limits and credit holds before any paid work.
7. Handle grace, downgrade, cancellation, and chargeback states explicitly.
8. Write an audit record for every billing and credit change.
9. Add tests for invalid signatures, duplicate events, amount mismatch, and cross-workspace access.

## Hard rules

- ALWAYS use Flutterwave hosted checkout in USD.
- ALWAYS keep the plan catalog in the database and seed Free, Creator, Pro, and Agency.
- ALWAYS read prices, credits, seats, and limits from the `Plan` table. NEVER hardcode a price, credit, seat, or limit.
- NEVER change a price, credit allowance, seat count, duration, upload size, or retention period without approval.
- ALWAYS use the plan names Free, Creator, Pro, and Agency. NEVER introduce Starter, Studio, or another alias.
- ALWAYS keep Free at $0 with no payment method and no checkout redirect.
- ALWAYS create a Free workspace with 60 credits on signup.
- ALWAYS grant monthly credits at the start of each subscription period.
- ALWAYS charge Creator $3, Pro $6, and Agency $10 per month.
- ALWAYS use `FLUTTERWAVE_PLAN_CREATOR`, `FLUTTERWAVE_PLAN_PRO`, and `FLUTTERWAVE_PLAN_AGENCY`.
- ALWAYS map each Flutterwave plan ID by price and tier. NEVER reuse an old plan ID for a different price.
- ALWAYS treat listed prices as tax-exclusive and show tax at checkout where Flutterwave supports it.
- ALWAYS verify the `verif-hash` header in constant time against `FLUTTERWAVE_WEBHOOK_HASH`.
- ALWAYS return 401 for an invalid webhook hash.
- ALWAYS re-query Flutterwave for amount, currency, status, and customer before granting entitlement.
- ALWAYS persist the webhook event before processing it.
- ALWAYS use a stable `providerEventId` with a unique constraint per provider.
- ALWAYS make webhook processing idempotent.
- ALWAYS activate a verified paid plan within 30 seconds of webhook processing.
- ALWAYS keep the six states: `INCOMPLETE`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`, and `PAUSED`.
- ALWAYS require `currentPeriodStart` and `currentPeriodEnd` before treating a subscription as current.
- ALWAYS apply the `PAST_DUE` 3-day grace and the `CANCELED` period-end rules exactly.
- ALWAYS make upgrades immediate and prorated.
- ALWAYS grant the credit difference on a mid-cycle upgrade.
- ALWAYS create a new subscription for the target plan on a mid-cycle upgrade, charge the prorated difference as a one-time payment, and cancel the old subscription at period end.
- ALWAYS make downgrades and cancellations effective at period end.
- ALWAYS send retry links on day 0, day 1, and day 3 of a failed payment.
- ALWAYS downgrade to Free after the grace period.
- ALWAYS allow checkout and cancellation only for the Owner. Admin can view invoices but cannot change billing.
- ALWAYS share one credit pool across Agency members. Record the acting user on every debit.
- ALWAYS keep team features on Agency only. NEVER add team features below Agency.
- NEVER share credits below Agency.
- ALWAYS suspend paid features immediately on a chargeback, pending review.
- ALWAYS show the Flutterwave reference and applied plan period on invoices and receipts.
- ALWAYS make the checkout total match the Flutterwave charge and the receipt.
- ALWAYS audit billing changes, entitlement changes, and credit adjustments.
- ALWAYS keep all Flutterwave secrets on the server.
- ALWAYS require an active credit hold before a billable job.
- ALWAYS warn at 80% usage and block new billable work at 100%.
- ALWAYS show credit history with grants, holds, captures, releases, and the related project or job.
- ALWAYS keep the Free final-render watermark and remove it on the next re-render after upgrade.
- ALWAYS resolve each hold exactly once.
- ALWAYS release a failed or canceled hold within one minute.
- NEVER store card data. Store only provider references and subscription state.
- NEVER grant entitlement from the webhook body alone.
- NEVER activate a plan on an invalid signature, amount mismatch, currency mismatch, unknown reference, or failed status.
- NEVER duplicate a payment, credit grant, or subscription change on replay.
- NEVER let `availableBalance` or `reserved` go below zero.
- NEVER edit `CreditAccount` without a matching ledger row.
- NEVER capture and release the same hold.
- NEVER allow new billable work at 100% usage.
- NEVER hide the cost of a billable action.
- NEVER charge for a failed, moderated, invalid, or canceled unit.
- NEVER put a watermark on a paid final render.
- NEVER add annual billing, credit top-ups, custom plans, or extra Agency seats in v1.
- NEVER implement credit rollover or period-end expiry while OQ-15 is unresolved.
- NEVER build refund automation unless the task explicitly asks for P1 refunds.
- NEVER change a plan price without grandfathering existing subscribers for at least one billing cycle.
- NEVER expose `FLUTTERWAVE_SECRET_KEY`, `FLUTTERWAVE_WEBHOOK_HASH`, or any payment credential to the client.
- NEVER use a second payment provider.

## Required webhook flow

1. Read the raw request body.
2. Compare `verif-hash` to `FLUTTERWAVE_WEBHOOK_HASH` in constant time.
3. Return 401 on failure.
4. Persist `WebhookEvent` with `providerEventId`, payload, and signature status.
5. Re-query Flutterwave for the transaction.
6. Reject mismatched amount, currency, status, customer, or unknown reference.
7. Process the state change in a transaction.
8. Grant credits only after verified activation.
9. Mark the event processed.
10. Return 200.

## Stop conditions

- Stop if the plan ID does not match the price and tier.
- Stop if a webhook has no stable event ID.
- Stop if a payment cannot be re-queried.
- Stop if an entitlement change would happen before verification.
- Stop if a credit or subscription change would cross a workspace boundary.
- Stop if a task asks to add a new payment provider.

## Done when

- The plan catalog and limits match the PRD.
- Checkout, webhook, and entitlement flows are tested.
- Duplicate webhooks do not duplicate payment or credits.
- Failed units release holds.
- Billing actions are audited.
- The final report lists tests, state changes, and any unverified Flutterwave path.
