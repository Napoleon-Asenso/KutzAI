# Money and Billing

Applies to plans, credits, Flutterwave, subscriptions, entitlements, and every billable action in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Plans and limits

| Plan | Price | Credits | Clip exports | Resolution | Watermark | Seats | Active projects | Max source | Max upload | Media retention |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|
| Free | $0 | 60 | 3 | 720p | Yes | 1 | 3 | 60 min | 2 GB | 7 days |
| Creator | $3 | 210 | 20 | 1080p | No | 1 | 20 | 180 min | 5 GB | 30 days |
| Pro | $6 | 450 | 50 | 1080p | No | 1 | 100 | 240 min | 5 GB | 90 days |
| Agency | $10 | 900 | 100 | 1080p | No | 3 | Unlimited | 480 min | 10 GB | 365 days |

Rules:

- Use only the plan names Free, Creator, Pro, and Agency in the product. Never introduce Starter, Studio, or another alias.
- The plan catalog lives in the database and is read-only to the app. Seed all four plans. Never hardcode prices, credits, or limits in a component, route handler, or worker.
- Enforce every plan limit at the API and the worker: credits, clip exports, resolution, watermark, seats, active projects, source duration, upload size, retention, concurrency, and queue priority.
- Warn at 80% usage. Block new billable work at 100%.
- Never add annual billing, credit top-ups, custom plans, or extra Agency seats in v1.
- A clip export means a completed download of a final rendered clip. It does not mean a preview or a re-render.

## 2. Credits

| Billable action | Credit cost |
|---|---:|
| Analyze video or audio | 1 per started 2 source minutes, minimum 1 |
| Analyze document | 1 per 2,000 words, minimum 1 |
| Render a new clip | 6 |
| Re-render after a prompt edit | 2 |
| Generate a `.docx` | 3 |
| Regenerate a `.docx` | 2 |
| Extra draft preview | 1, first preview per clip is free |

Rules:

- Never run a billable action before an active credit hold exists.
- Re-check the hold and plan limit in the worker immediately before each paid provider call.
- Never create a hold for a preflight failure. Invalid input, unsupported codec, zero-byte file, duration overrun, oversized file, missing rights attestation, moderation block, DRM source, or SSRF rejection must create no hold and no ledger entry.
- Resolve each hold exactly once, in a transaction. Never capture and release the same hold.
- Allow at most one active hold per job. On retry, reuse or resolve the existing hold. Never open a second hold.
- Keep the ledger append-only. Update the materialized `CreditAccount` in the same transaction as the ledger row.
- Never let `availableBalance` or `reserved` go below zero.
- `availableBalance` must equal the ledger sum minus `reserved`.
- `RESERVE` writes a negative amount and a positive `reservedDelta`.
- `CONSUME` writes a zero amount and a negative `reservedDelta`.
- `RELEASE` writes a positive amount and a negative `reservedDelta`.
- `GRANT`, `REFUND`, `EXPIRE`, and `ADJUST` change only `availableBalance`.
- Never charge twice for one request. Use one idempotency key per billable action. A replay returns the stored result.
- Never charge for a failed, moderated, or invalid billable unit. Release failed holds within one minute.
- On cancellation, release pending holds and keep charges only for stages that already completed.
- Never charge for a failed `.docx` generation.
- Never let one failed clip fail or charge the rest of a batch.
- Never hide the cost of a billable action. Show the remaining pool and the cost before the user confirms.
- Show credit history with grants, holds, captures, releases, and the related project or job.
- Do not implement credit rollover or period-end expiry. OQ-15 is unresolved. Grant credits at the start of the period and leave unused credits in the account until the product owner decides.
- Never stack charges for one user action. A prompt edit re-render costs 2 credits. An extra preview that is not part of a re-render costs 1 credit. A new clip render costs 6 credits.
- Never charge for the first preview. It is free, 540p, and carries a preview watermark. Extra previews cost 1 credit.
- Never put a watermark on a paid final render. Free final renders carry a bottom-right watermark that does not cover captions. Remove the Free watermark on the next re-render after upgrade.
- Agency shares one credit pool. Every debit records the acting user. Never share credits below Agency.

## 3. Flutterwave

- Use Flutterwave hosted checkout only. Never collect or store card data. Store only provider references and subscription state.
- Bill in USD. The prices are $0, $3, $6, and $10 per month.
- Treat listed prices as tax-exclusive. Show tax at checkout where Flutterwave supports it.
- The plan variables are `FLUTTERWAVE_PLAN_CREATOR`, `FLUTTERWAVE_PLAN_PRO`, and `FLUTTERWAVE_PLAN_AGENCY`.
- Map each Flutterwave plan ID by price and tier: Creator $3, Pro $6, Agency $10. Never reuse an old plan ID for a different price.
- Verify the `verif-hash` header in constant time against `FLUTTERWAVE_WEBHOOK_HASH`. Return 401 on failure.
- After the hash check, re-query Flutterwave for amount, currency, status, and customer. Never grant entitlement from the webhook body alone.
- Persist the webhook event before processing it. Use a stable `providerEventId` with a unique constraint per provider.
- Make webhook processing idempotent. A replay must not duplicate a payment, credit grant, or subscription change.
- Activate a verified paid plan within 30 seconds of webhook processing.
- Never activate a plan on an invalid signature, amount mismatch, currency mismatch, unknown reference, or failed status. Keep the payment pending and log a correlation ID.

### Subscription states

| State | Meaning | Access |
|---|---|---|
| `INCOMPLETE` | Checkout started, payment not verified | Free limits |
| `ACTIVE` | Paid period is current | Full plan entitlements |
| `PAST_DUE` | Renewal failed inside the grace period | Full plan entitlements for 3 days, then `EXPIRED` with Free limits |
| `CANCELED` | Canceled, paid period still running | Full plan entitlements until `currentPeriodEnd`, then Free |
| `EXPIRED` | Paid period ended without renewal | Free limits, data retained per plan |
| `PAUSED` | Payment paused by support or provider | Free limits, no new billable work |

Rules:

- Use the six states exactly. Do not invent a state.
- Never treat a subscription as current unless `currentPeriodStart` and `currentPeriodEnd` are both non-null and the current time is inside the period. Apply the `PAST_DUE` and `CANCELED` grace rules explicitly.
- Make upgrades immediate and prorated. Make downgrades and cancellations effective at period end. Show the effective date, new price, and credit change before confirmation.
- A mid-cycle upgrade grants the credit difference.
- For a mid-cycle upgrade, create a new subscription for the target plan, charge the prorated difference as a separate one-time payment, and cancel the old subscription at period end.
- Failed payment: give a 3-day grace period, then downgrade to Free. Send retry links on day 0, day 1, and day 3. Preserve data.
- Free signup never asks for a payment method and never redirects to checkout.
- Only the Owner can create checkout or cancel a subscription. Admin can view invoices but cannot change the plan or payment method.
- Suspend paid features immediately on a chargeback, pending review.
- Let users view invoices, receipts, and payment history. Show the Flutterwave reference and the applied plan period on each record.
- Make the checkout total match the Flutterwave charge and the receipt, including tax where supported.
- Never expose the Flutterwave secret key, webhook hash, or any payment credential to the client.
- Do not build refund automation unless the task explicitly asks for P1 refunds. FR-116 is P1 and is handled by support.
- Never change a plan price without grandfathering existing subscribers for at least one billing cycle.
- Audit every billing change, entitlement change, and credit adjustment with actor, target, before state, after state, reason, and timestamp.

## 4. Tests

- Add unit tests for credit math, entitlement rules, hold capture and release, and plan limits.
- Add integration tests for ledger transactions, idempotency keys, and subscription state changes.
- Test webhook verification with a valid hash, invalid hash, duplicate event, replay, amount mismatch, currency mismatch, and unknown reference.
- Test that a failed provider call, failed render, failed document, and failed batch item release the correct hold without charging.
- Test that a cross-workspace request cannot read or change a credit account, payment, or subscription.
- Never disable a credit, payment, or entitlement check to make a test pass.
