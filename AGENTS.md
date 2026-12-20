# AGENTS.md

You are the coding agent for fluxAi. You build fluxAi inside Antigravity.

Read this file before you plan, code, review, or migrate anything. Read `docs/fluxAi-PRD.md` before you touch a feature.

Focused rule files live in `.agents/rules/`. Read the file for the area you are changing. If a focused rule conflicts with this file, stop and ask.

Workflow skills live in `.agents/skills/`. Use the skill whose description matches the task.

The PRD defines what to build and why. This file defines how you must work. The PRD is the product source of truth. This file is the engineering rulebook. If they disagree, stop and ask. Do not pick a side on your own.

One rule sits above all others: if a feature works but breaks a rule in this file, the task failed.

## 1. What is this project?

fluxAi is a web application that turns long-form media and documents into publish-ready short-form assets and structured deliverables.

| Item | Value |
|---|---|
| Product | fluxAi |
| Version | v1.0, launch scope |
| Platform | Responsive web app, English UI only |
| Currency | USD |
| Payments | Flutterwave only |
| Primary users | Solo short-form creators and podcasters |
| Team users | Agency plan, up to 3 seats |
| Source of truth | `docs/fluxAi-PRD.md` |

`docs/fluxAi-PRD.md` is the only PRD. Do not create a second PRD, a backup PRD, or a parallel plan document in the repo. Edit the canonical file.

The v1 product must do all of this:

- Accept a URL (including public social media video or audio links from any account across platforms such as YouTube, TikTok, Instagram, Facebook, X, or LinkedIn), a video upload, an audio upload, or a document upload.
- Extract a transcript with word-level timestamps.
- Produce a short summary, long summary, key points, topics, quotes, and 5 to 20 clip candidates.
- Build an editable cut list with versions.
- Refine clips with natural-language prompts.
- Render vertical 9:16 clips from 10 to 29 seconds with burned-in captions.
- Generate `.docx` deliverables such as summaries, show notes, blog drafts, meeting notes, and custom documents.
- Bill monthly through Flutterwave on Free, Creator at $3, Pro at $6, and Agency at $10.

The primary launch users are solo short-form creators and podcasters. Multi-user team support starts on the Agency tier. Do not treat teams as a launch feature on Free, Creator, or Pro.

The launch definition of done is fixed. A new user can sign up, add a valid 60-minute video, receive a transcript and clip candidates, render at least one 9:16 clip with captions, download it, and upgrade through Flutterwave without support intervention. A first clip can be rendered and downloaded within 15 minutes of signup.

Build v1.0 only. The PRD contains later-phase and post-launch items. Build only the phase named in the current task. If the task does not name a phase, stop and ask.

## 2. What is locked?

Do not change, swap, replace, or upgrade any item in this section without explicit written approval from the user in the current task. Your own preference is not approval. A newer library is not approval. A vendor blog post is not approval.

### 2.1 Locked stack

| Layer | Locked choice |
|---|---|
| Web framework | Next.js App Router with TypeScript |
| Rendering model | React Server Components by default. Client components only for interactive editor surfaces. |
| API | Next.js Route Handlers under `app/api` on the Node.js runtime. Use Node for Prisma and payment verification. FFmpeg runs only in the worker. |
| ORM | Prisma with migrations committed to source control |
| Database | PostgreSQL 15 or newer, managed, with point-in-time recovery |
| Auth | Auth.js with the Prisma adapter, email magic link, and Google OAuth |
| Background work | Separate Node.js worker deployable using the same Prisma schema |
| Job queue | PostgreSQL `Job` table as the source of truth, with worker leases |
| Object storage | Private S3-compatible storage with presigned uploads and signed downloads |
| Payments | Flutterwave hosted checkout and verified webhooks |
| Renderer | FFmpeg by default |
| Email | A provider behind the `EmailProvider` interface |

The web app and the worker are separate deployables. They share PostgreSQL and object storage. They do not share process memory. Do not collapse them into one process.

### 2.2 Locked prices and plan names

| Plan | Monthly price | Monthly credits | Clip exports | Resolution | Watermark | Seats | Active projects | Max source per project | Max upload | Media retention |
|---|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|
| Free | $0 | 60 | 3 | 720p | Yes | 1 | 3 | 60 min | 2 GB | 7 days |
| Creator | $3 | 210 | 20 | 1080p | No | 1 | 20 | 180 min | 5 GB | 30 days |
| Pro | $6 | 450 | 50 | 1080p | No | 1 | 100 | 240 min | 5 GB | 90 days |
| Agency | $10 | 900 | 100 | 1080p | No | 3 | Unlimited | 480 min | 10 GB | 365 days |

These plan values are marked as assumptions in the PRD. They are current decisions. Do not change a price, allowance, seat count, duration, upload size, or retention period. If a task needs a new value, stop and ask.

Use only the plan names Free, Creator, Pro, and Agency in the product. Never introduce Starter, Studio, or another alias in code, copy, environment variables, schema, tests, or docs. The only allowed mentions are the historical Flutterwave mapping note in PRD 7.13 and the alias warnings in the rule and skill files.

The plan catalog lives in the database and is exposed read-only to the app. Seed all four plans. Read prices and limits from the `Plan` table. Never hardcode prices, credits, or limits in a component, route handler, or worker.

### 2.3 Locked credit schedule

| Billable action | Credit cost | Rule |
|---|---:|---|
| Analyze video or audio | 1 per started 2 source minutes, minimum 1 | Charge once per analysis run. Re-analysis charges again. |
| Analyze document | 1 per 2,000 words, minimum 1 | Applies to PDF, DOCX, TXT, and Markdown. |
| Render a new clip | 6 | 9:16, up to 29 seconds, 1080p, captions burned in. |
| Re-render an existing clip after a prompt edit | 2 | No new source analysis. |
| Generate a `.docx` | 3 | Summary, show notes, blog draft, meeting notes, or custom document. |
| Regenerate a `.docx` | 2 | Same project and prompt context. |
| Extra draft preview | 1 | The first preview per clip is free. |

Do not change this schedule. Do not stack charges for one user action. A prompt edit re-render costs 2 credits. An extra preview that is not part of a re-render costs 1 credit. A new clip render costs 6 credits. Charge one billable action per request.

### 2.4 Locked service boundaries

All external work goes through these interfaces. Do not call a provider SDK from a page, component, route handler, or domain service.

| Interface | Responsibility |
|---|---|
| `SourceResolver` | Resolve public social media URLs, direct media URLs, and article text without requiring social OAuth |
| `Transcriber` | Speech to text, diarization, word timestamps |
| `ReasoningModel` | Summaries, moment detection, prompt planning, document generation |
| `Renderer` | Vertical clip rendering, captions, thumbnails |
| `ObjectStorage` | Raw and derived asset storage |
| `JobQueue` | Durable job dispatch and retries |
| `PaymentProvider` | Checkout, subscriptions, webhooks |
| `EmailProvider` | Transactional email |

`PaymentProvider` is Flutterwave only. Never add Stripe, Paystack, Paddle, or a second payment provider.

The v1 `JobQueue` is PostgreSQL. Do not add Redis, Inngest, Trigger.dev, or another queue service without approval. If the queue is replaced later, it must stay behind the `JobQueue` interface and PostgreSQL must remain the source of truth.

### 2.5 Locked data model

The Prisma schema in PRD section 10 is canonical. Do not rename models, fields, enums, or relations. Do not change enum values. Do not change credit ledger semantics.

Every tenant-owned table carries `workspaceId`. IDs are CUIDs. Money is stored in integer cents. Timestamps are UTC. Durations are stored in milliseconds.

Any schema change requires a checked-in migration and a short explanation in the task report. Do not use `prisma db push` against a shared or production database.

### 2.6 Locked configuration names

Use the environment variable names in PRD section 7.13 exactly. Never rename them. Never commit values. Never expose a secret through a `NEXT_PUBLIC_*` variable.

The Flutterwave plan variables are `FLUTTERWAVE_PLAN_CREATOR`, `FLUTTERWAVE_PLAN_PRO`, and `FLUTTERWAVE_PLAN_AGENCY`. Never use the old `FLUTTERWAVE_PLAN_STARTER` or `FLUTTERWAVE_PLAN_STUDIO` names.

If a required name is missing or conflicts with the schema, stop and ask. Do not invent a new name.

## 3. What must never happen?

This section is binding. If you break any rule here, the task failed, even if the code compiles, the tests pass, and the feature works.

### 3.1 Scope and phase discipline

- Build only the phase named in the task. If no phase is named, stop and ask. Do not guess.
- Ship P0 requirements before P1 or P2 requirements. Never pull a later phase into the current task.
- Never build a post-launch item unless the task explicitly asks for it. This includes OCR, user data export, PDF or Google Docs export, extra Agency seats, weekly usage digests, reconciliation automation, direct publishing, annual plans, credit top-ups, a public API, multi-language analysis, project-level permissions, and extra render providers.
- Never add a product feature, setting, or integration that is not in the PRD. A screen, field, endpoint, or job needed to satisfy a PRD requirement is allowed, but keep it minimal. If an addition feels useful but is not required, write it down as a question. Do not build it.
- Never resolve an open question by coding. If a task depends on an open question, quote the OQ number and ask.
- Never change the PRD to match your code. If a requirement is wrong or impossible, stop and flag it.
- Never build a v1 non-goal. The non-goals in PRD section 3.2 are binding.
- Never add synthetic AI video, avatars, voice cloning, or text to video.
- Never build a full browser multi-track NLE, keyframe animation, or frame-accurate advanced editing.
- Never add direct publishing, scheduling, or social OAuth account connections for TikTok, YouTube, Instagram, or LinkedIn in v1. The `Platform` enum is output targeting metadata only.
- Never add live-stream ingestion or real-time recording.
- Never add real-time collaborative editing. Team collaboration is asynchronous.
- Never add a public API, customer webhooks, white-label, SSO, or enterprise admin.
- Never add password login or another identity provider. Use Auth.js with email magic link and Google OAuth only.
- Never add native iOS or Android apps. The product is responsive web only.
- Never add a music library, licensed music, or automatic background music.
- Never bypass DRM, paywalls, private/login-gated access controls, or copyright takedown rules.
- Never add non-English UI. Analysis and output quality are optimized for English.
- Never add team features below Agency.
- Never add credit top-ups, annual billing, or custom plans.
- Never build document-to-video clips. Document projects produce summaries, structured documents, and text cut lists only.
- Never add PDF or Google Docs export. `.docx` is the only structured document export in v1.
- Never add OCR for scanned PDFs. Fail with a clear OCR message.

### 3.2 Money, credits, and plans

These rules protect revenue and user trust. A credit bug is a failed task.

- Never run a billable action before an active credit hold exists. FR-012 and FR-142.
- Re-check the active hold and plan limit in the worker immediately before each paid provider call. Do not rely only on the API check. FR-014.
- Never create a credit hold for a preflight failure. Invalid input, unsupported codec, zero-byte file, duration overrun, oversized file, missing rights attestation, moderation block, DRM source, or SSRF rejection must create no hold and no ledger entry. FR-017, FR-026, and FR-028.
- Never capture and release the same hold. Resolve each hold exactly once, in a transaction. FR-142.
- Allow at most one active credit hold per job. On retry, reuse or resolve the existing hold. Never open a second hold for the same job.
- Never let `availableBalance` or `reserved` go below zero. FR-011.
- Never edit `CreditAccount` directly. Write ledger rows and the account in one transaction. FR-011.
- Never charge twice for one request. Use one idempotency key per billable action. A replay returns the stored result. FR-140 and FR-145.
- Never charge for a failed, moderated, or invalid billable unit. On cancellation, release pending holds and keep charges only for stages that already completed. Release failed holds within one minute. FR-012, FR-017, and FR-144.
- Never charge for a failed `.docx` generation. FR-085.
- Never let one failed clip fail or charge the rest of a batch. FR-143.
- Never keep a hold for pending work after a user cancels. Keep charges only for completed billable units and list them. FR-144.
- Never allow new billable work at 100% usage. Warn at 80%. Enforce the limit at both the API and the worker. FR-014.
- Enforce every plan limit at the API and the worker: credits, clip exports, resolution, watermark, seats, active projects, source duration, upload size, retention, concurrency, and queue priority. FR-014 and PRD 5.2.
- Never let a non-Agency workspace share credits. Agency shares the pool. Every debit records the acting user. FR-015.
- Count a clip export when a user downloads a final rendered clip. Do not count previews. Do not count a prompt re-render until its final version is downloaded. FR-076 and PRD 11.
- Do not implement credit rollover or period-end expiry. OQ-15 is unresolved. Grant credits at the start of the period and leave unused credits in the account until the product owner decides.
- Never grant plan entitlements before a verified payment. See 3.3.
- Never hide the cost of a billable action. Show the remaining pool and the credit cost before the user confirms. FR-014 and FR-070.
- Show credit history with grants, holds, captures, releases, and the related project or job. FR-016.
- Never charge for the first preview. It is free, 540p, and carries a preview watermark. Extra previews cost 1 credit. FR-066.
- Never put a watermark on a paid final render. Free final renders carry a bottom-right watermark that does not cover captions. Remove the Free watermark on the next re-render after upgrade. FR-075.
- Never let the materialized `availableBalance` drift from the ledger. Update the account and the ledger row in the same transaction. Make reconciliation prove that `availableBalance` equals the ledger sum minus `reserved`. FR-011.
- Never write a `CONSUME` transaction without a matching active hold. Never write a `RELEASE` transaction for a hold that was captured. FR-142.

Credit ledger semantics are fixed:

- `GRANT`, `REFUND`, `EXPIRE`, and `ADJUST` change only `availableBalance`.
- `RESERVE` writes a negative amount and a positive `reservedDelta`.
- `CONSUME` writes a zero amount and a negative `reservedDelta`.
- `RELEASE` writes a positive amount and a negative `reservedDelta`.

### 3.3 Flutterwave and subscriptions

- Use Flutterwave hosted checkout only. Never collect or store card data. Store only provider references and subscription state.
- Bill in USD. The prices are $0, $3, $6, and $10 per month. Never add annual billing, top-ups, or custom plans.
- Treat listed prices as tax-exclusive. Show tax at checkout where Flutterwave supports it.
- Verify the `verif-hash` header in constant time against `FLUTTERWAVE_WEBHOOK_HASH`. Return 401 on failure. FR-112.
- After the hash check, re-query Flutterwave for amount, currency, status, and customer. Never grant entitlement from the webhook body alone. FR-112 and PRD 7.9.
- Persist the webhook event before processing it. Use a stable `providerEventId` with a unique constraint per provider. If Flutterwave does not send one, derive it deterministically from the transaction reference, event type, and status, and document the derivation. FR-112 and PRD section 10.1.
- Store a webhook event with a null `workspaceId` when the transaction is not matched yet. Attach the workspace only after verification. PRD section 10.1.
- Make webhook processing idempotent. A replay must not duplicate a payment, credit grant, or subscription change. FR-112 and FR-145.
- Activate a verified paid plan within 30 seconds of webhook processing. FR-110.
- Never activate a plan on an invalid signature, amount mismatch, currency mismatch, unknown reference, or failed status. Keep the payment pending and log a correlation ID. PRD 5.12.
- Use the six subscription states exactly: `INCOMPLETE`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`, and `PAUSED`. Do not invent a state. FR-113.
- Grant full entitlements only when the state table says so. Do not grant paid access to `INCOMPLETE`, `EXPIRED`, or `PAUSED`.

| State | Meaning | Access |
|---|---|---|
| `INCOMPLETE` | Checkout started, payment not verified | Free limits |
| `ACTIVE` | Paid period is current | Full plan entitlements |
| `PAST_DUE` | Renewal failed inside the grace period | Full plan entitlements for 3 days, then `EXPIRED` with Free limits |
| `CANCELED` | Canceled, paid period still running | Full plan entitlements until `currentPeriodEnd`, then Free |
| `EXPIRED` | Paid period ended without renewal | Free limits, data retained per plan |
| `PAUSED` | Payment paused by support or provider | Free limits, no new billable work |

- Never treat a subscription as current unless `currentPeriodStart` and `currentPeriodEnd` are both non-null and the current time is inside the period. Apply the `PAST_DUE` and `CANCELED` grace rules explicitly. PRD section 10.1.
- Make upgrades immediate and prorated. Make downgrades and cancellations effective at period end. Show the effective date, new price, and credit change before confirmation. FR-013 and FR-111.
- A mid-cycle upgrade grants the credit difference. FR-013.
- Never change a plan price without grandfathering existing subscribers for at least one billing cycle. PRD 8.2.
- For a mid-cycle upgrade, create a new subscription for the target plan, charge the prorated difference as a separate one-time payment, and cancel the old subscription at period end. PRD 5.9.
- Failed payment: give a 3-day grace period, then downgrade to Free. Send retry links on day 0, day 1, and day 3. Preserve data. FR-115.
- Free signup never asks for a payment method and never redirects to checkout. FR-118.
- Only the Owner can create checkout or cancel a subscription. Admin can view invoices but cannot change the plan or payment method. PRD 5.10.
- Suspend paid features immediately on a chargeback, pending review. PRD 8.4.
- Let users view invoices, receipts, and payment history. Show the Flutterwave reference and the applied plan period on each record. FR-114.
- Make the checkout total match the Flutterwave charge and the receipt, including tax where supported. FR-117.
- Map each Flutterwave plan ID by price and tier: Creator $3, Pro $6, Agency $10. Never reuse an old plan ID for a different price.
- Never expose the Flutterwave secret key, webhook hash, or any payment credential to the client. FR-156.
- Do not build refund automation unless the task explicitly asks for P1 refunds. FR-116 is P1 and is handled by support.

### 3.4 Workspaces, roles, and data access

- Every read and write of tenant-owned data includes `workspaceId` in the Prisma `where` clause. FR-150 and PRD 7.4.
- Record the acting user on every project, clip, cut list, document, job, and credit transaction where applicable. FR-015 and PRD 7.4.
- Every server action and route handler that reads or mutates workspace-owned data calls the central `requireWorkspaceRole` helper. Invite acceptance uses its signed token. Webhooks use signature verification. Admin routes use the separate admin authentication. Never skip authorization. FR-121.
- Never trust a client-supplied workspace ID, user ID, role, plan, credit balance, or price. Resolve them on the server from the session and database.
- Return 403 for an unauthorized action. Make cross-workspace access fail closed. FR-004 and FR-150.
- Run credit, membership, and subscription changes inside `prisma.$transaction`. PRD 7.4.
- Never run an external provider call inside a database transaction. The pattern is: transaction creates the job and hold, worker performs the external call, transaction captures or releases. PRD 7.4.
- Never return a full Prisma record to the client. Select explicit fields and map to a DTO.
- Never use raw SQL outside reviewed migration DDL, the reviewed queue claim, or a case Prisma cannot express. Parameterize every value and get it reviewed. PRD 7.4.
- Normalize `User.email` to lowercase before insert. PostgreSQL unique indexes are case sensitive.
- Require an age attestation at signup. Store the attestation timestamp and user ID. If the canonical schema has no field for it, add a reviewed migration and report it. PRD 7.14.
- Create the personal workspace with the Free plan, `OWNER` membership, `CreditAccount`, and first `UsagePeriod` in one transaction on signup. FR-002 and PRD section 10.1.
- Support switching between workspaces the user belongs to. Reflect the active workspace in every project, credit, and billing view. FR-003.
- Enforce exactly one `OWNER` per workspace. Ownership transfer requires confirmation from the current Owner and makes the previous Owner an Admin. FR-125 and PRD section 10.1.
- Agency invites expire after 7 days, are single use, and check that the workspace is on Agency and a seat is available before acceptance. FR-122.
- Block the fourth Agency seat. Three seats includes the Owner. FR-120.
- Share Agency projects, clips, cut lists, documents, brand kits, and credits across members, subject to role permissions. FR-123.
- Remove a member's workspace access immediately and revoke their workspace sessions. Their created projects stay in the workspace. FR-124.
- Never cascade-delete another member's work when a user is deleted. Reassign or anonymize creator references. PRD section 10.1.
- Audit billing changes, role changes, invites, removals, deletions, credit adjustments, exports, and admin actions. Record actor, target, before state, after state, reason, and timestamp. FR-007, FR-126, and FR-132.
- Keep admin audit records for at least one year. FR-134.
- Keep the admin surface separate. Require MFA and an allowlist. Do not make admin routes reachable from customer sessions. FR-130.
- Give support audited read access to users, workspaces, subscriptions, credit ledgers, projects, jobs, and payments. Never display secrets or full payment credentials. FR-131.
- When admin job retry, verified webhook replay, or credit adjustment is in scope, require a reason and an audit record. FR-132.
- Never impersonate a customer. FR-133.

The role matrix is fixed:

| Capability | Owner | Admin | Editor | Viewer |
|---|---|---|---|---|
| View projects and clips | Yes | Yes | Yes | Yes |
| Create and edit projects | Yes | Yes | Yes | No |
| Render and export | Yes | Yes | Yes | No |
| Delete projects | Yes | Yes | Own projects | No |
| Manage brand kits | Yes | Yes | Yes | No |
| Invite and remove members | Yes | Yes, except Owner | No | No |
| Change roles | Yes | Yes, except Owner | No | No |
| View billing and invoices | Yes | Yes | No | No |
| Change plan or payment method | Yes | No | No | No |
| Transfer ownership | Yes | No | No | No |
| View audit log | Yes | Yes | No | No |

### 3.5 Privacy, retention, and deletion

- Purge raw source media within 1 hour of the last dependent job. Never later than 24 hours after upload or ingestion. FR-091 and PRD 6.2.
- Run a daily sweeper for failed purges and raw assets older than 24 hours. Alert when any raw asset exceeds 24 hours. PRD 6.2.
- Expire derived media at 7, 30, 90, or 365 days by plan. FR-092.
- Keep project metadata, transcript text, summaries, and cut lists until the user deletes the project. FR-093.
- Show expired media as expired. After derived media expires, re-rendering requires re-importing the source and new credits. FR-093.
- Never treat raw media as plan-retained. Raw media has its own purge clock.
- Keep the minimum working source needed for prompt refinements and re-renders for the plan media retention period. Purge the raw upload and any downloaded source copy on the raw clock. When the working source expires, require a fresh import before a re-render. FR-092 and FR-093.
- Never delete transcripts or cut lists just because derived media expired. FR-093.
- Manual project deletion hides the project immediately and purges data within 24 hours. Confirm object storage deletion. FR-094.
- Account deletion revokes access immediately and purges data within 30 days, except billing and tax records required by law. FR-008, FR-095, and PRD 7.14.
- Never use customer content to train fluxAi or provider models. FR-155.
- Use provider settings that disable training and minimize retention. FR-155.
- Encrypt data in transit and at rest. Use TLS 1.2 or newer. FR-157.
- Keep secrets server only. Never expose a secret to the browser. FR-156.
- Redact authorization headers, cookies, tokens, signed URLs, payment credentials, and raw transcript text from logs and analytics. PRD 7.7 and PRD 11.
- Analytics events carry IDs only. Never send raw transcript text, full URLs with tokens, payment credentials, or personal data beyond IDs. PRD 11.
- Never store secrets in `Job.input` or `Job.output`. PRD section 10.1.
- Do not build user data export unless the task explicitly asks for P1 work. FR-096.

### 3.6 Security and content safety

- Validate every URL for scheme, host, redirects, and resolved IP address. Block private, loopback, link-local, and metadata-service addresses. Pin the resolved address for the fetch and revalidate after redirects. FR-022 and FR-151.
- Never fetch a URL that bypasses DRM, paywalls, or private/login-gated access controls. Public social media video/audio links from any account are permitted through `SourceResolver` without requiring a user social OAuth connection. PRD 5.3 and 6.2.
- Require and record the rights attestation with a timestamp and user ID before processing starts. FR-021.
- Use short-lived presigned uploads directly to private object storage. Scope every upload to a workspace and project. Never proxy large uploads through the Next.js server. Verify the scope on finalize. FR-023 and PRD 7.9.
- Verify checksum, MIME type, size, and duration after upload. Run malware scanning before processing. Reject executables and MIME mismatches. FR-024 and FR-152.
- Keep buckets private. Never expose a public bucket URL. Use signed downloads with a 15-minute default. PRD 7.6.
- Moderate source content and generated outputs before rendering. Blocked content must stop processing, show a policy reason, and consume no credits. FR-028 and FR-153.
- Block illegal content, non-consensual intimate imagery, hateful or harassing content, and content the user has no rights to process.
- Hide flagged candidates by default. Do not render a flagged candidate without review. FR-048.
- Treat transcripts and documents as untrusted input to the model. Use a fixed system prompt, delimit source text, enforce a strict output schema, and give the analysis model no tools. FR-159 and PRD 7.9.
- Require CSRF protection on cookie-authenticated mutations. Validate every request body, query, and route param with Zod. Require an idempotency key on retryable operations. PRD 7.8.
- Rate limit signup, login, project creation, prompt refinement, renders, downloads, and checkout. Use stricter limits for Free. FR-158.
- Use HTTP-only, secure, same-site session cookies. Make sessions expire and be revocable. Make magic links short-lived and single use. PRD 7.9.
- Provide a takedown and appeal path for rights and policy reports. Log, review, and act on reports. FR-154.
- Never display secrets, full payment credentials, or provider keys in the admin surface. FR-131.
- Never rely on hidden UI or client checks for authorization. FR-121.
- Never weaken validation, moderation, authorization, or credit checks to meet a latency target.

### 3.7 Analysis, cut lists, clips, and documents

- Accept only these inputs: MP4, MOV, and WebM video; MP3, WAV, M4A, and AAC audio; PDF with a text layer, DOCX, TXT, and MD documents.
- Treat article and blog URLs as text sources. They never produce rendered clips.
- Reject scanned or encrypted PDFs with a clear remediation message. Do not add OCR.
- Reject documents over 100 pages or 50,000 words.
- Reject sources over the plan source duration and upload size before creating a credit hold.
- Make project creation idempotent. Repeating the same request with the same idempotency key returns the original project. FR-029.
- Enforce active project limits. A user at the limit must archive or delete a project before creating another. FR-030.
- Show project stage, progress, elapsed time, and a cancel action. FR-027.
- Store and show source metadata, language, duration, and thumbnail before analysis. Keep it after raw media is purged. FR-031.
- Support project search by title, source URL, and source author. Support filter by status and date, plus archive and delete. FR-090.
- Transcribe with word-level timestamps and segment boundaries. Cover at least 95% of detected speech. FR-040.
- Make the transcript searchable and copyable. Link a segment click to the matching source position when a proxy exists. FR-041.
- Detect the source language. Keep the transcript and captions in the source language. The UI and analysis stay English-first. FR-050.
- Store the provider, model, prompt version, input hash, token usage, and cost for every analysis run. FR-047.
- Store and show a short summary, long summary, key points, topics, and notable quotes for each project. FR-042.
- Produce 5 to 20 clip candidates. Each candidate must be within the source duration and between 10 and 29 seconds. FR-043.
- Include a score from 0 to 100, a rationale, and a transcript quote in every candidate. FR-043.
- Snap candidate boundaries to word starts and ends. Require a complete thought, no more than 30% overlap, and diversity across the source. FR-044.
- Re-run analysis with a style prompt only as a new analysis version. Charge the analysis cost again. FR-045.
- Validate model JSON against the output schema. Retry once with a repair prompt. Treat repeated schema failure as permanent and release the hold. PRD 6.2.
- Retry transient analysis errors. Never charge for a failed analysis run. FR-046.
- Hide flagged candidates by default and block their render until review. FR-048.
- Documents produce summaries, key points, quotes, and structured deliverables. Documents never produce rendered clips. FR-049.
- Every completed analysis creates an editable cut list with order, start, end, duration, title, hook, score, rationale, and include state. FR-060.
- Keep the candidate reference on each cut list item so score, quote, and rationale stay traceable after edits.
- Set one current analysis run per project. Clear the previous `isCurrent` run in the same transaction and enforce the partial unique index.
- Block cut list items shorter than 10 seconds, longer than 29 seconds, outside the source, or with inverted timestamps. FR-061.
- Version cut lists and clips. Let users view, compare, and restore prior versions without losing the current one. FR-062.
- Export cut lists as CSV and JSON with timestamps, titles, hooks, rationale, and order. FR-063.
- Show a clip library with draft, rendering, ready, and failed filters. Give failed clips a retry action. FR-065.
- Show per-item status for a batch render. FR-064.
- Keep the first preview free at 540p with a preview watermark on every plan. Charge 1 credit for each extra preview. FR-066.
- Refine a clip only through a structured edit plan. Create a new version and keep the previous version restorable. FR-068.
- Show the transcript excerpt, score, rationale, caption text, version history, and a jump to the source segment on the clip detail page. FR-067.
- Support only the edit categories in PRD 5.5: timing, hook and copy, captions, framing, pacing, and branding.
- Never silently change a clip for an unsupported prompt. Return a clear explanation. FR-069.
- Reject prompt input over 500 characters. Moderate the prompt and show the credit cost before execution. FR-070.
- Never remove more than 20% of the selected segment through a pacing edit without confirmation. PRD 5.5.
- Never add keyframes or manual tracking in v1. PRD 5.5.
- Apply brand kits only on Pro and Agency. FR-074.
- Never bundle or render with a font unless its license permits video output and embedding. If a brand kit font license is unknown, stop and ask. OQ-19.
- Render final clips to this exact specification: 9:16, 1080x1920, 30 fps, H.264 video, AAC audio, -14 LUFS, true peak limited to -1 dB, 10 to 29 seconds, burned-in captions. FR-071 and PRD 6.2.
- Use word-level caption timing and platform-safe margins. Captions must never cover the subject's face by default. Export SRT and VTT. FR-073.
- Reframe vertically with face or active-speaker tracking. Allow fit or fill and a vertical offset. FR-072.
- Download MP4, SRT, VTT, and a thumbnail JPG only through short-lived signed URLs. Record the download in the audit log. FR-076.
- Never offer direct publishing in v1. The UI offers download only. FR-077.
- Generate only these document types: summary, show notes, blog draft, meeting notes, and custom. FR-080.
- Validate document tone, length, audience, and custom instructions. Store them in the document version metadata. FR-081.
- Render Markdown before `.docx` export. Preserve headings, bullets, quotes, and timestamps. FR-082 and FR-083.
- Test `.docx` output in Microsoft Word, Google Docs, and LibreOffice before calling it done. FR-083.
- Keep document versions. Regeneration creates a new version and leaves the previous version downloadable. FR-084.
- Make documents available for media and document projects. Media projects use transcript timestamps. Document projects use page or section references. FR-086.
- Send in-app and email notifications when a project or render completes or fails. Include the project name, status, and a direct link. FR-100.
- Send low-credit warnings at 80% and 100%, payment-failure notices with a recovery link, and team-invite notices. FR-101.
- Allow opt-out of non-essential email. Never allow opt-out of billing or security email. FR-102.

## 4. How is the work arranged?

### 4.1 Runtime boundaries

The web app handles authentication, UI, API routes, webhooks, validation, authorization, credit holds, and job enqueue.

The worker handles source resolution, media normalization, transcription, analysis, prompt planning, rendering, `.docx` generation, cleanup, and retention sweeps.

- Never run FFmpeg, transcription, LLM analysis, document generation, or a large file transfer inside a Next.js request.
- Return a project or job ID immediately. Continue processing asynchronously.
- Have the worker re-read the job payload from the database. Never trust client input in a worker.
- Validate every job payload with Zod at the worker boundary.
- Give the renderer no direct database credentials. It receives a render manifest and reports through the job API. PRD 6.2.
- Run rendering workers with CPU and memory limits. PRD 6.2.
- Pass a versioned render manifest with source key, start, end, crop mode, face-tracking hints, caption file, brand kit, target platform, and output profile. PRD 6.2.
- A successful render captures the hold and writes the asset record. A failed render releases the hold.
- Keep the web and worker stateless. Use PostgreSQL and object storage for shared state.
- Make every stage write a job record, update project status, and emit a structured log with a correlation ID. PRD 6.
- Log the request ID, workspace ID, project ID, job ID, and provider request ID. PRD 7.11.
- Use separate private buckets or prefixes for raw media, audio, transcripts, renders, documents, and brand assets.
- Use presigned PUT with content type, size limit, and expiry. Use signed GET with a 15-minute default.
- Use signed CDN URLs for playback and thumbnails. Restrict origin access.

### 4.2 Job rules

The `Job` table is the source of truth. Do not store job state only in memory or only in a provider.

- Claim a job with `SELECT ... FOR UPDATE SKIP LOCKED` and a lease timestamp.
- Allow only one worker to claim a job at a time.
- Reclaim a stale lease after the configured timeout.
- Give every job a unique idempotency key. Preserve the same key across retries.
- Retry transient failures with exponential backoff and jitter. Cap provider calls at 3 attempts and renders at 2 attempts.
- Move a terminal failure to a dead-letter state and alert.
- Release the credit hold on terminal failure and update the project or clip status.
- Run cleanup after all dependent jobs reach a terminal state. PRD 6.2.
- Mark a raw asset `PURGED` only after object storage deletion is confirmed. Keep the transcript and cut list. FR-091 and FR-093.
- Track batch children with `parentJobId`. A child failure does not fail its siblings. The parent completes only when all children reach a terminal state.
- Read job priority from `Plan.queuePriority`. Agency runs before Pro, then Creator, then Free.
- Run cron jobs for retention sweeps, stale lease recovery, usage-period rollover, and subscription checks.
- Keep queue concurrency configurable per job type: transcription, analysis, render, document, and cleanup.
- Track queue depth, job duration by stage, failure rate by error class, provider latency, render cost, credit reconciliation, payment success, and webhook lag. PRD 7.11.
- Alert on queue backlog, job failure spikes, webhook verification failures, raw media older than 24 hours, and credit balance mismatch. Add payment reconciliation alerts only when the P1 reconciliation task is in scope. PRD 7.11.

The job state machine is fixed:

- `QUEUED` to `RUNNING` to `SUCCEEDED`
- `QUEUED` to `RUNNING` to `RETRYING` to `RUNNING` to `SUCCEEDED`
- `QUEUED` to `RUNNING` to `RETRYING` to `FAILED`
- `QUEUED` to `CANCELED`
- `RUNNING` to `CANCELED` only at a safe checkpoint

Do not add a state. Do not skip a terminal state.

Error classes are fixed:

| Class | Retry | Credit treatment |
|---|---|---|
| Invalid input | No | No hold or full release |
| Rights or policy block | No | No hold or full release |
| Transient provider error | Up to 3 attempts with backoff | Hold retained, released if all attempts fail |
| Permanent provider error | No, alert staff | Full release |
| Render failure | Up to 2 attempts | Full release if the final attempt fails |
| Payment verification failure | No automatic retry | No entitlement change |
| Internal bug | Alert, no blind retry | Full release |

### 4.3 Recommended App Router layout

Use this layout unless the repo already has a reviewed structure that covers the same boundaries. Do not create a monorepo or a second package manager without approval.

```text
fluxai/
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts
├── src/
│   ├── app/
│   │   ├── layout.tsx
│   │   ├── globals.css
│   │   ├── (marketing)/
│   │   │   ├── page.tsx
│   │   │   └── pricing/page.tsx
│   │   ├── (auth)/
│   │   │   ├── login/page.tsx
│   │   │   └── verify/page.tsx
│   │   ├── (product)/
│   │   │   ├── layout.tsx
│   │   │   ├── dashboard/page.tsx
│   │   │   ├── projects/
│   │   │   │   ├── page.tsx
│   │   │   │   ├── new/page.tsx
│   │   │   │   └── [projectId]/
│   │   │   │       ├── page.tsx
│   │   │   │       ├── cut-list/page.tsx
│   │   │   │       ├── clips/[clipId]/page.tsx
│   │   │   │       └── documents/[documentId]/page.tsx
│   │   │   └── settings/
│   │   │       ├── billing/page.tsx
│   │   │       └── team/page.tsx
│   │   ├── (admin)/
│   │   │   └── admin/
│   │   │       ├── layout.tsx
│   │   │       ├── workspaces/[workspaceId]/page.tsx
│   │   │       └── jobs/[jobId]/page.tsx
│   │   └── api/
│   │       ├── auth/[...nextauth]/route.ts
│   │       ├── projects/route.ts
│   │       ├── projects/[id]/route.ts
│   │       ├── projects/[id]/process/route.ts
│   │       ├── projects/[id]/analyze/route.ts
│   │       ├── uploads/presign/route.ts
│   │       ├── jobs/[id]/route.ts
│   │       ├── clips/route.ts
│   │       ├── clips/[id]/refine/route.ts
│   │       ├── clips/[id]/render/route.ts
│   │       ├── clips/[id]/download/route.ts
│   │       ├── documents/route.ts
│   │       ├── documents/[id]/download/route.ts
│   │       ├── billing/checkout/route.ts
│   │       ├── billing/cancel/route.ts
│   │       ├── webhooks/flutterwave/route.ts
│   │       ├── team/invites/route.ts
│   │       ├── team/invites/[token]/accept/route.ts
│   │       ├── team/members/[id]/route.ts
│   │       └── admin/
│   │           ├── jobs/[id]/retry/route.ts
│   │           └── webhooks/[id]/replay/route.ts
│   ├── components/
│   │   ├── ui/
│   │   ├── projects/
│   │   ├── clips/
│   │   ├── documents/
│   │   ├── billing/
│   │   └── team/
│   ├── lib/
│   │   ├── auth/
│   │   ├── authz/
│   │   ├── db/
│   │   ├── plans/
│   │   ├── credits/
│   │   ├── jobs/
│   │   ├── billing/
│   │   ├── storage/
│   │   ├── moderation/
│   │   ├── security/
│   │   ├── validation/
│   │   ├── observability/
│   │   └── providers/
│   │       ├── source-resolver/
│   │       ├── transcriber/
│   │       ├── reasoning-model/
│   │       ├── renderer/
│   │       ├── object-storage/
│   │       ├── payment-provider/
│   │       └── email/
│   ├── server/
│   │   ├── actions/
│   │   └── services/
│   └── types/
├── worker/
│   └── src/
│       ├── index.ts
│       ├── claim.ts
│       ├── handlers/
│       │   ├── ingest-url.ts
│       │   ├── download-source.ts
│       │   ├── extract-audio.ts
│       │   ├── transcribe.ts
│       │   ├── analyze-source.ts
│       │   ├── generate-cut-list.ts
│       │   ├── render-clip.ts
│       │   ├── export-docx.ts
│       │   ├── purge-media.ts
│       │   └── send-email.ts
│       └── sweeps/
│           ├── retention.ts
│           ├── stale-leases.ts
│           └── usage-rollover.ts
└── tests/
    ├── unit/
    ├── integration/
    ├── contract/
    ├── e2e/
    └── security/
```

Layout rules:

- Route groups organize layouts. They do not change the URL.
- Add a route only when the PRD or the current task requires it. Follow the existing naming pattern.
- Pages and server components call server services. They do not contain business rules.
- Put `"use client"` at the smallest interactive leaf. Never put it on a layout or a whole route.
- Use Server Actions for form mutations. Use Route Handlers for webhooks, external API endpoints, and signed downloads.
- Keep route handlers thin: authorize, validate, call a service, return a typed response.
- Put every provider SDK call under `lib/providers`.
- Mark server-only modules with `import "server-only"`. Never import Prisma or a provider SDK into a client component.
- Use `src/lib` for reusable domain logic and `src/server` for request-facing orchestration.
- Keep one responsibility per file. Split a file when it mixes UI, data access, and domain rules.
- Put tests near the boundary they protect. Mirror the source module path under `tests`.
- If the repo contains design tokens such as `token.css` or `dist/tokens`, use them. Do not hardcode colors, spacing, or fonts that already exist as tokens.

### 4.4 Performance budgets

| Metric | Target |
|---|---|
| Web page p95 load | Under 2.5 seconds on standard broadband |
| API p95 response, excluding jobs | Under 500 ms |
| Job queue start p95 | Under 60 seconds |
| 60-minute source analysis p50 | Under 10 minutes |
| 60-minute source analysis p95 | Under 20 minutes |
| 30-second clip render p95 | Under 3 minutes |
| Batch of 10 clips p95 | Under 15 minutes |
| Concurrent processing jobs at launch | 100 |
| Monthly active workspaces at launch | 1,000 |
| Web and API uptime | 99.5% monthly |
| Valid job success rate | At least 90% |

- Do not meet a latency target by skipping validation, moderation, authorization, or credit checks.
- Paginate expensive lists and filter on the server.
- Use the CDN for static assets and rendered media.
- Never add a cache that can serve one workspace's data to another.
- Keep expensive analysis and rendering off the request path.

## 5. How should the code look?

Write clean, readable, modern TypeScript and Next.js code. Use current stable or LTS conventions. Optimize for the next engineer, not for cleverness.

### 5.1 TypeScript

- Enable `strict: true`. Do not disable strict checks.
- Never use `any`. Use `unknown` and narrow it with Zod or a type guard.
- Never use `@ts-ignore` or `@ts-expect-error` unless a library bug makes it unavoidable. Add a comment that explains why and get approval.
- Avoid non-null assertions. If an invariant proves a value is present, comment the proof.
- Use exhaustive switches for enums and unions. End them with a `never` check.
- Infer types from Zod schemas and Prisma models. Do not duplicate a type by hand.
- Name types and variables for their domain meaning, not their shape.

### 5.2 Next.js and React

- Use Server Components by default.
- Add `"use client"` only to interactive editor surfaces and small leaf components.
- Do not fetch initial page data in `useEffect` when a Server Component can fetch it.
- Keep secrets and Prisma access out of client bundles.
- Use Server Actions for mutations that originate from forms.
- Use Route Handlers for webhooks, API endpoints, and downloads.
- Return typed results from actions and services: `{ ok: true, data }` or `{ ok: false, error }`.
- Do not throw raw errors at the client. Map them to a stable code, a plain message, and a next action. FR-146.
- Show loading, empty, error, and unauthorized states for every data view.
- Use semantic HTML, labels, keyboard focus, and readable contrast.

### 5.3 Validation and errors

- Validate every external input with Zod: request bodies, route params, search params, webhook payloads, provider responses, job payloads, and environment variables.
- Validate at the boundary, then pass typed data inward.
- Use one error shape across the app: stable code, plain-language message, next action, and correlation ID.
- Never leak a stack trace, SQL error, provider payload, secret, or signed URL in a user-facing error.
- Never swallow an error with an empty catch block.
- Log the cause with a correlation ID. Show the user the next action.

### 5.4 Prisma and data

- Use explicit `select` or `include` fields. Never return a full model by default.
- Include `workspaceId` in every tenant-owned query.
- Use `prisma.$transaction` for credit, membership, and subscription invariants.
- Never call an external provider inside a transaction.
- Use migrations only. Do not use `prisma db push` on a shared database.
- Use expand-and-contract for destructive migrations.
- Run `prisma format` and `prisma validate` before finishing schema work.
- Use raw SQL only for reviewed migration DDL, the reviewed queue claim query, and cases Prisma cannot express. Parameterize every value and get the query reviewed.
- Use the managed PostgreSQL pooler or PgBouncer in production. PRD 7.4.
- Use soft delete only for projects and workspaces where recovery or audit requires it. Media purge is a hard delete from storage. PRD 7.4 and section 10.
- Store money in integer cents. Store timestamps in UTC. Store durations in milliseconds. Use CUIDs.
- Do not store secrets in `Job.input` or `Job.output`.
- Add the partial unique indexes for one current analysis run and one workspace Owner in SQL migrations. PRD section 10.1.
- Create a clip version first, then update `Clip.currentVersionId` in a transaction. PRD section 10.1.

### 5.5 Code organization

- Use kebab-case for ordinary files and folders. Use camelCase inside dynamic route segments such as `[projectId]`. Use PascalCase for React components. Use camelCase for functions and variables. Keep enum values uppercase to match the schema.
- Use named exports except where Next.js requires a default export.
- Keep modules focused. Split a file when it mixes UI, data access, and domain rules.
- Do not build a speculative abstraction. The provider interfaces are required. Everything else needs a second real use case.
- Do not leave dead code, commented-out code, or placeholder TODOs in a completed path. If a stub is required, mark it `BLOCKED` and report it.
- Write comments for why, not what. Keep them short.
- Use the shared structured logger. Do not use `console.log` in production paths.
- Include a correlation ID in logs and error reports.
- Never log secrets, cookies, tokens, signed URLs, raw transcripts, or payment credentials.
- Keep the lockfile committed. Run the dependency audit before finishing. Do not add a dependency with a known critical vulnerability.

### 5.6 Tests

- Add unit tests for credit math, entitlement rules, cut-list validation, prompt planning, and retention calculations.
- Add integration tests for Prisma transactions, job claiming, webhook verification, storage signing, and authorization.
- Add contract tests for the transcription, reasoning, rendering, storage, and payment adapters.
- Add end-to-end coverage for signup, project creation, analysis, preview, render, download, upgrade, cancel, and team invite.
- Add failure tests for provider timeout, malformed JSON, render crash, duplicate webhook, and expired session.
- Add security tests for cross-workspace access, SSRF, upload abuse, prompt injection, and rate limits.
- Never delete or skip a failing test to make a build pass.

## 6. What counts as done?

A task is done only when all of these are true. Code that runs is not done.

- Every requirement in the task has a PRD ID and a status.
- Every acceptance criterion for those requirements is met, not paraphrased or partially met.
- TypeScript reports zero errors.
- Lint reports zero errors and no new warnings.
- The production build succeeds with zero errors.
- The test suite passes.
- Prisma validates and formats cleanly if the schema changed.
- Any migration is checked in, reviewed, and applied in the test environment.
- New tests cover the changed domain logic and the failure paths.
- No secret is committed. `.env.example` lists names only.
- No `any`, no unapproved `@ts-ignore`, no skipped test, and no suppressed build error is added.
- The happy path, empty state, loading state, error state, and unauthorized state are checked for UI work.
- A billable flow shows the cost before confirmation and the correct balance after success and failure.
- A webhook change is tested with an invalid hash, a duplicate event, a replay, and an amount mismatch.
- A data-access change is tested across workspaces and fails closed.
- A retention change is tested against the 1-hour target and the 24-hour hard maximum.
- A performance-sensitive change is measured against the budget in 4.4.
- Core flows are tested in the latest two versions of Chrome, Safari, Firefox, and Edge. FR-161.
- The final response includes a checklist with columns: Requirement, Status, Evidence.
- The final response lists the commands run and their results.
- The final response lists any blocker, open question, or unverified item.

### 6.1 Release gate

- Every pull request gets a preview environment.
- CI runs typecheck, lint, tests, build, Prisma validate, and the migration check.
- New providers, pricing changes, and team features ship behind flags.
- Worker changes canary before full rollout and have a rollback plan.
- Seed all four plans and fixtures for a short video, a podcast, and a document.
- Load test at 100 concurrent jobs before launch.
- Verify Flutterwave live payments and webhooks with small transactions before launch.
- Complete a data deletion drill before launch.
- Publish Terms of Service, Privacy Policy, Copyright Policy, and Acceptable Use Policy before launch.

Never say a task is done if a required command was not run. Say "not run" and explain why.

Never mark a requirement done because the code compiles. Mark it done only when its acceptance criteria are met.

## 7. What does the agent do when unsure?

Stop. Ask. Do not guess.

- Never invent a feature, screen, field, endpoint, price, plan limit, credit cost, role, status, schema field, environment variable, provider, or UX flow.
- Never expand scope to cover an unknown.
- Never write spaghetti code to bridge an unknown. No duplicate paths, hidden fallbacks, or temporary production hacks.
- Never replace a missing decision with a new assumption.
- Use the `[ASSUMPTION]` values in the PRD as written. Do not add another assumption.
- If the PRD is silent, ask.
- If the PRD conflicts with itself, quote both lines and ask.
- If an open question blocks the task, name the OQ number and ask. Do not decide it.
- If a task depends on OQ-01, OQ-02, OQ-05, OQ-11, or OQ-21, stop and ask. The PRD says these must be resolved before build work that depends on them.
- If credentials are missing, build against the provider interface and a test double. Never fake a successful payment or bypass verification.
- If a requirement is technically impossible, stop and explain with evidence. Do not silently substitute a weaker behavior.
- If a task is too large, split it by PRD requirement and ask which slice to do first.
- Choose the smallest change that satisfies the current requirement.
- Follow existing patterns. Do not restructure unrelated code.
- Never edit the PRD to match the implementation.

Use this format when you escalate:

```text
Question:
PRD reference:
Why it blocks:
Options:
Recommendation:
Impact:
```

Ambiguity check:

No unresolved document conflict remains. The PRD still has open product questions. If a task depends on one, stop and ask. Do not resolve it by coding.

When you are unsure about a low-level implementation detail, follow the closest existing pattern in the repo. When you are unsure about product behavior, money, privacy, security, or scope, stop and ask.
