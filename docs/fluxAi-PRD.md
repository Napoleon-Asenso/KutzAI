# fluxAi: Product Requirements Document

| Field | Value |
|---|---|
| Document version | 1.0 |
| Status | Draft for build |
| Owner | Product |
| Last updated | 20 December 2026 |
| Launch scope | Web, English UI, USD pricing, Flutterwave |
| Locked stack | Next.js App Router + TypeScript, Prisma ORM, PostgreSQL |

## 1. Product Summary

fluxAi is a web application that turns long-form content into publish-ready short-form assets and structured deliverables. A user pastes a URL (including public social media video or audio links from any account across platforms such as YouTube, TikTok, Instagram, Facebook, X, or LinkedIn) or uploads a video, audio file, or document. fluxAi extracts the transcript, identifies the strongest moments, writes hooks, titles, summaries, and show notes, builds an editable cut list, and renders vertical 9:16 clips under 30 seconds with captions. It also produces `.docx` deliverables and exportable cut lists.

The core loop is:

1. Add a source (URL, upload, or document).
2. AI transcribes, analyzes, and proposes high-value moments.
3. The user reviews the cut list and selects clips.
4. The user refines clips with natural-language prompts.
5. fluxAi renders and exports platform-ready files.
6. The project remains available for review, reuse, and team collaboration according to plan.

**Primary launch users:** solo short-form creators and podcasters. Multi-user team support begins on the $10 Agency tier.

**Pricing:** Free, Creator $3/month, Pro $6/month, Agency $10/month, billed monthly in USD through Flutterwave.

**Core differentiators:**

- Low entry price with a usable free tier.
- Prompt-based clip refinement instead of a full timeline editor.
- Credit-safe failure handling: failed or invalid billable units never consume credits.
- Structured outputs beyond clips: summaries, show notes, cut lists, and `.docx`.
- A shared team workspace and pooled credits at the $10 tier.

**V1 boundaries:** public social media video/audio link ingestion (no social OAuth connection required) is included; no synthetic AI video or avatars, no full browser multi-track NLE, no social account OAuth connections, no direct social publishing, no live-stream ingestion, no native mobile apps, and no public API.

**Launch definition of done:** a new user can sign up, add a valid 60-minute video, receive a transcript and clip candidates, render at least one 9:16 clip with captions, download it, and upgrade through Flutterwave without support intervention.

## 2. Problem Statement

Turning a long video or podcast into short-form content is still largely manual. Creators scrub through hours of footage, find moments that might work, cut them, reframe to vertical, write captions and hooks, add subtitles, resize, and export. A single 60-90 minute episode can take two to four hours to repurpose, and the output quality varies by editing skill.

Existing tools have additional gaps:

- Pricing is often $20-$100+ per month, which excludes new creators.
- Free tiers are heavily watermarked or too limited to evaluate quality.
- Credit systems are opaque, and failed jobs can still consume credits.
- Long podcasts and multi-speaker interviews are poorly handled.
- Most tools stop at clips and do not produce show notes, summaries, or `.docx` deliverables.
- Teams are forced into per-seat enterprise pricing before they need enterprise controls.
- There is little auditability when a job fails or a payment state changes.

**Jobs to be done:**

- When I publish a 60-120 minute episode, I want 5-10 ready clips and show notes in under 30 minutes so I can maintain a daily posting schedule.
- When a clip is almost right, I want to say “start two seconds earlier and make the hook punchier” instead of reopening an editor.
- When my editor joins, I want shared projects and credits without buying enterprise software.
- When a job fails, I want a clear reason, a retry path, and no credit loss.

**Cost of the current process:** 2-4 hours of manual work per episode, $30-$100/month in tools, inconsistent brand output, and lost publishing cadence.

## 3. Goals and Non-Goals

### 3.1 Goals

**Product goals**

- A valid 60-minute source produces a transcript, analysis, and cut list in ≤10 minutes at p50 and ≤20 minutes at p95.
- A 30-second clip renders in ≤3 minutes at p95; a batch of 10 clips renders in ≤15 minutes at p95.
- At least 90% of valid jobs succeed without manual intervention.
- 100% of failed billable units release their credit hold; zero duplicate charges.
- A new user can render and download a first clip within 15 minutes of signup.
- Free users can evaluate real output quality without a credit card.

**Business goals (first 90 days after launch)**

- Free-to-paid conversion ≥4%.
- Agency share ≥15% of paid workspaces.
- Monthly paid logo churn <6%.
- Gross margin ≥60% at P50 usage.
- Variable cost ≤$0.15 per rendered clip on the default FFmpeg path.
- D30 retention ≥25% for activated users.

**Technical goals**

- Support 100 concurrent processing jobs and 1,000 monthly active workspaces without architecture changes.
- 99.5% monthly uptime for web and API.
- 99% of queued jobs start within 60 seconds at p95.
- Every project, asset, credit entry, job, and payment is attributable to a workspace and, where relevant, a user.

**Activation definition:** a user creates a project, renders at least one clip, and downloads or exports a deliverable within 24 hours.

### 3.2 Non-Goals

- No synthetic AI video generation, avatars, voice cloning, or text-to-video.
- No full browser multi-track NLE, keyframe animation, or frame-accurate advanced editing.
- No direct publishing, scheduling, or social OAuth account connections to TikTok, YouTube, Instagram, or LinkedIn in v1.
- No live-stream ingestion or real-time recording.
- No real-time collaborative editing; team collaboration is asynchronous.
- No public API, webhooks for customers, white-label, SSO, or enterprise admin in v1.
- No native iOS/Android apps; responsive web only.
- No music library, licensed music, or automatic background music.
- No bypassing DRM, paywalls, or private/login-gated access controls, and no processing content without rights attestation or in violation of copyright takedown rules.
- No non-English UI at launch; source transcription may support multiple languages, but analysis and output quality are optimized for English.
- No team features below the Agency tier.
- No credit top-ups, annual billing, or custom plans at launch; these are open questions.
- No document-to-video clips in v1; documents produce summaries, structured documents, and text cut lists only.

## 4. User Personas

### 4.1 Maya: Solo short-form creator

- **Profile:** 24, runs a YouTube channel plus TikTok and Reels; publishes three long videos per week and two shorts per day.
- **Inputs:** 20-90 minute YouTube videos, webcam MP4s, occasional podcast clips.
- **Needs:** fast hooks, accurate captions, automatic 9:16 reframing, platform-safe text, no watermark, low monthly price.
- **Pains:** manual scrubbing, expensive tools, credits wasted on bad renders, inconsistent caption styling.
- **Success:** five usable clips from a 45-minute video in under 20 minutes for $3-$6/month.
- **Plan path:** Free → Creator or Pro.

### 4.2 Daniel: Podcaster

- **Profile:** 35, publishes a weekly 60-90 minute interview podcast; repurposes to Shorts, Reels, and LinkedIn.
- **Inputs:** RSS/MP3/WAV, YouTube episode, existing transcript.
- **Needs:** speaker-aware clips, show notes, pull quotes, `.docx` deliverables, and a cut list his editor can follow.
- **Pains:** editing time, inconsistent clip quality, show notes take hours, guests need approval before publishing.
- **Success:** eight clips plus show notes and a `.docx` from one episode for $6-$10/month.
- **Plan path:** Pro → Agency when he hires an editor.

### 4.3 Priya: Team lead / agency producer

- **Profile:** 31, manages a three-person team and 20 client projects per month.
- **Needs:** shared workspace, roles, pooled credits, audit trail, brand kits, priority processing, and predictable billing.
- **Pains:** per-seat pricing, no visibility into usage, inconsistent branding, editors blocked by billing permissions.
- **Success:** three seats at $10/month, shared projects, editors can render without access to billing.
- **Plan path:** Agency.

### 4.4 Secondary personas

- **Consultant/educator:** repurposes webinars and course recordings into clips and summaries.
- **Marketer:** turns webinars, demos, and interviews into social clips and blog drafts.
- **Researcher:** turns interviews into summaries, key points, and quote documents.

These users follow the same core loop and are served by the same plans, but launch messaging prioritizes creators and podcasters.

### 4.5 Anti-personas

- Enterprise broadcast editors who need frame-accurate multi-track editing.
- Users seeking fully synthetic videos or AI avatars.
- Users who want to download copyrighted content without rights or bypass platform restrictions.
- Teams requiring SSO, custom data residency, or procurement contracts at launch.

## 5. Functional Requirements

Priority labels: **P0** = required for launch, **P1** = fast follow, **P2** = later.

Assumptions are marked **[ASSUMPTION]** with the reason they are needed. The brief fixes the product concept, the $3/$6/$10 prices, the stack, and the core constraints. It does not fix allowances, credit conversion, seat counts, retention periods, role names, or ingestion limits. Those values must be concrete to build and test the system.

### 5.1 Accounts, onboarding, and workspaces

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-001 | Users sign in with email magic link or Google OAuth. | P0 | A new user can verify email and reach onboarding; sessions expire and can be revoked. |
| FR-002 | Every user receives a personal workspace and the Free plan on first signup. | P0 | Workspace, membership, credit account, and first usage period are created in one transaction. |
| FR-003 | Users can switch between workspaces they belong to. | P0 | The active workspace is reflected in every project, credit, and billing view. |
| FR-004 | Workspace roles are Owner, Admin, Editor, and Viewer. | P0 | Permissions match the matrix in section 5.10; unauthorized actions return 403. |
| FR-005 | Agency workspaces can invite members by email. | P0 | Invite acceptance adds a membership only if a seat is available and the workspace is on Agency. |
| FR-006 | Owners can transfer ownership and remove members. | P0 | Ownership transfer requires the target to be an existing member; removal revokes access immediately. |
| FR-007 | Sensitive actions are written to an audit log. | P0 | Billing changes, role changes, invites, deletions, credit adjustments, and exports are attributable to an actor. |
| FR-008 | Users can request account deletion. | P0 | Access is revoked immediately; data is purged within 30 days, excluding legally required records. |

**[ASSUMPTION]** Email magic link plus Google OAuth is the v1 authentication method. The brief does not specify an identity provider. This choice is needed to define onboarding, session, and invite flows without adding enterprise SSO scope.

### 5.2 Plans, credits, and usage limits

The plan values below are **[ASSUMPTION]**. The brief fixes the monthly prices but not the allowances. Concrete limits are required to enforce usage, forecast provider cost, and test upgrade behavior.

| Plan | Price | Monthly credits | Clip exports | Resolution | Watermark | Seats | Active projects | Max source per project | Max upload | Media retention |
|---|---:|---:|---:|---|---|---:|---:|---:|---:|---:|
| Free | $0 | 60 | 3 | 720p | Yes | 1 | 3 | 60 min | 2 GB | 7 days |
| Creator | $3 | 210 | 20 | 1080p | No | 1 | 20 | 180 min | 5 GB | 30 days |
| Pro | $6 | 450 | 50 | 1080p | No | 1 | 100 | 240 min | 5 GB | 90 days |
| Agency | $10 | 900 | 100 | 1080p | No | 3 | Unlimited | 480 min | 10 GB | 365 days |

**Credit conversion [ASSUMPTION]:** the brief requires credits but does not define them. The following schedule makes source length, rendering, and document output comparable and auditable.

| Billable action | Credit cost | Notes |
|---|---:|---|
| Analyze video or audio | 1 per started 2 source minutes, minimum 1 | Charged once per analysis run. Re-analysis charges again. |
| Analyze document | 1 per 2,000 words, minimum 1 | Applies to PDF, DOCX, TXT, and Markdown. |
| Render a new clip | 6 | 9:16, up to 29 seconds, 1080p, captions burned in. |
| Re-render an existing clip after a prompt edit | 2 | No new source analysis. |
| Generate a `.docx` | 3 | Includes summary, show notes, blog draft, meeting notes, or custom document. |
| Regenerate a `.docx` | 2 | Uses the same project and prompt context. |
| Extra draft preview | 1 | First preview per clip is free; additional previews are charged. |

The monthly credit pool is the primary budget. Clip export caps are abuse ceilings, not a promise that every cap can be reached at the same time. A clip export means a completed download of a final rendered clip. It does not mean a preview or a re-render. A user who spends the pool on analysis will not also reach the clip cap, and the UI shows the remaining pool before each billable action.

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-010 | The plan catalog is stored in the database and exposed read-only to the app. | P0 | Plan changes are deployable through a seed or admin migration without code changes to pricing screens. |
| FR-011 | Every workspace has one credit account and an append-only credit ledger. | P0 | Available balance equals the sum of ledger amounts minus reserved credits; neither value can go negative. |
| FR-012 | Billable jobs reserve credits before work starts, capture on success, and release on failure. | P0 | A failed or canceled billable unit leaves the workspace balance unchanged. |
| FR-013 | Credits are granted at the start of each subscription period. Upgrades are prorated; downgrades and cancellations apply at period end. | P0 | A mid-cycle upgrade grants the difference in credits and charges the prorated amount through Flutterwave. |
| FR-014 | Usage limits are enforced at API and worker boundaries. | P0 | At 80% usage the user sees a warning; at 100% new billable work is blocked with an upgrade prompt. |
| FR-015 | Agency credits and projects are shared across members. | P0 | All members see the same pool; each debit records the acting user. |
| FR-016 | Users can view credit history and current usage. | P0 | The page shows grants, holds, captures, releases, and the related project or job. |
| FR-017 | Failed, invalid, or moderated inputs do not consume credits. | P0 | No hold is created for preflight failures; failed holds are released within one minute. |
| FR-018 | Support can issue audited credit adjustments. | P1 | Adjustment requires a reason and is visible in the workspace ledger. |

### 5.3 Project creation and ingestion

**Supported inputs [ASSUMPTION]:** the brief names URLs, video, audio, and documents but not specific formats. This list is needed to scope ingestion adapters and validation.

| Input | Supported examples | Limits |
|---|---|---|
| URL | Public social media video and audio links from any public account (YouTube watch pages/Shorts, TikTok, Instagram Reels/posts, Facebook Watch/videos, X, LinkedIn, etc.), direct MP4/MOV/MP3/WAV/M4A links, podcast episode pages and RSS enclosures, and article/blog URLs | Must be publicly accessible without login, paywall, or DRM bypass; resolved via `SourceResolver` without requiring a connected social OAuth account; rights attestation required; max duration and size follow the plan. |
| Video upload | MP4, MOV, WebM | H.264/H.265 preferred; max duration and size follow the plan. |
| Audio upload | MP3, WAV, M4A, AAC | Max duration follows the plan. |
| Document upload | PDF with a text layer, DOCX, TXT, MD | Max 100 pages or 50,000 words. Scanned PDFs fail with a clear OCR message in v1. |

Article and blog URLs are text sources. They produce summaries, structured documents, and text cut lists. They do not produce rendered clips. The document page and word limits apply to them. This follows the no document-to-video rule in section 3.2.

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-020 | A user can create a project from a URL (including public social media video/audio links from any account), an upload, or a document. | P0 | Public social media, direct media, podcast, and article URLs resolve through `SourceResolver` without requiring a connected social OAuth account; the project appears immediately with a processing status and a stable project URL. |
| FR-021 | The user must attest that they own or have permission to process the source. | P0 | Processing cannot start until the attestation is recorded with a timestamp and user ID. |
| FR-022 | URL ingestion validates the scheme, host, redirects, and resolved IP addresses. | P0 | Private, loopback, link-local, and metadata-service addresses are blocked; redirects are revalidated. |
| FR-023 | Uploads use short-lived presigned URLs directly to object storage. | P0 | The app never proxies large files through the Next.js server; checksum and MIME type are verified after upload. |
| FR-024 | Files are scanned and probed before processing. | P0 | Malware, unsupported codecs, zero-byte files, and duration overruns fail before credits are held. |
| FR-025 | Documents are converted to plain text with page and word counts. | P0 | DOCX and text-layer PDFs extract successfully; encrypted or scanned PDFs return a remediation message. |
| FR-026 | Preflight reserves credits only after all validation passes. | P0 | Invalid input creates no ledger entry and no charge. |
| FR-027 | The project page shows stage, progress, elapsed time, and a cancel action. | P0 | Canceling before a billable stage releases the hold; canceling after a completed stage keeps completed charges. |
| FR-028 | Sources and outputs pass a moderation check. | P0 | Blocked content stops processing, shows a policy reason, and does not consume credits. |
| FR-029 | Project creation is idempotent. | P0 | Repeating the same request with the same idempotency key returns the original project instead of creating a duplicate. |
| FR-030 | Active project limits are enforced per plan. | P0 | A user at the limit can archive or delete a project to create another. |
| FR-031 | The project stores source metadata, language, duration, and thumbnail. | P0 | Metadata is visible before analysis completes and is retained after raw media is purged. |

### 5.4 Transcription, summaries, and moment detection

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-040 | Video and audio are transcribed with word-level timestamps and segment boundaries. | P0 | Transcript covers at least 95% of detected speech; timestamps resolve to valid source positions. |
| FR-041 | The transcript is searchable, copyable, and synchronized with playback where a source proxy exists. | P0 | Search returns matching segments with timestamps; clicking a result seeks to that position. |
| FR-042 | Each project receives a short summary, long summary, key points, topics, and notable quotes. | P0 | All fields render on the project overview and are stored with the analysis version. |
| FR-043 | The analysis proposes 5 to 20 clip candidates with start time, end time, duration, title, hook, score, and rationale. | P0 | Every candidate is within the source duration and between 10 and 29 seconds. |
| FR-044 | Candidate selection enforces quality rules. | P0 | Candidates start and end on word boundaries, contain a complete thought, do not overlap by more than 30%, and are diverse across the source. |
| FR-045 | Users can re-run analysis with a style prompt, such as “find controversial moments” or “focus on actionable advice.” | P1 | The new run is stored as a separate analysis version and charges the analysis credit cost. |
| FR-046 | Analysis failures retry transient errors and never charge for a failed run. | P0 | The user sees a retry action; provider errors are logged with a correlation ID. |
| FR-047 | Analysis stores provider, model, prompt version, input hash, token usage, and cost. | P0 | The same input and prompt version can be reproduced for debugging. |
| FR-048 | Moderation flags are attached to the project and individual candidates. | P0 | Flagged candidates are hidden by default and cannot be rendered without review. |
| FR-049 | Documents produce summaries, key points, quotes, and structured deliverables but not rendered clips. | P0 | The UI explains the boundary before upload; document projects show no clip render action. |
| FR-050 | Source language is detected; transcript and captions remain in the source language. | P0 | English is the default UI and analysis language; non-English analysis quality is best-effort in v1. |

### 5.5 Cut lists, clip management, and prompt refinement

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-060 | Every completed analysis creates an editable cut list. | P0 | The cut list shows order, start, end, duration, title, hook, score, rationale, and include/exclude state. |
| FR-061 | Cut list items are validated against the source and clip rules. | P0 | The UI blocks items shorter than 10 seconds, longer than 29 seconds, outside the source, or with inverted timestamps. |
| FR-062 | Cut lists and clips are versioned. | P0 | A user can view, compare, and restore prior versions without losing the current one. |
| FR-063 | Cut lists export as CSV and JSON. | P0 | Export includes timestamps, titles, hooks, rationale, and order; CSV opens cleanly in spreadsheet tools. |
| FR-064 | Users can select one or many cut list items and queue renders. | P0 | Batch render shows per-item status and does not fail the whole batch when one item fails. |
| FR-065 | Each project has a clip library with status filters. | P0 | Clips show draft, rendering, ready, or failed; failed clips show a retry action. |
| FR-066 | Users can preview a clip before final render. | P0 | First preview per clip is a free 540p draft with a preview watermark; additional previews cost 1 credit. Final renders on paid plans have no watermark. |
| FR-067 | The clip detail page shows the transcript excerpt, score, rationale, caption text, and version history. | P0 | The user can jump from the clip to the exact source segment. |
| FR-068 | Users refine a clip with a natural-language prompt. | P0 | The prompt produces a structured edit plan, a preview, and a new version; the previous version remains restorable. |
| FR-069 | Supported edit operations are explicit and validated. | P0 | Unsupported requests return a clear explanation instead of silently changing the clip. |
| FR-070 | Prompt input is length-limited, moderated, and cost-estimated before execution. | P0 | Prompts over 500 characters are rejected; the user sees the credit cost before confirming. |
| FR-071 | Final renders meet the platform-ready specification. | P0 | 9:16, 1080x1920, 30 fps, H.264 video, AAC audio, -14 LUFS, 10 to 29 seconds, burned-in captions. |
| FR-072 | Vertical reframing is automatic with limited manual adjustment. | P0 | Face or active-speaker tracking keeps the subject in frame; the user can choose fit or fill and adjust vertical offset. |
| FR-073 | Captions use word-level timing and platform-safe margins. | P0 | Captions are editable, never cover the subject’s face by default, and export as SRT and VTT. |
| FR-074 | Pro and Agency plans can apply a brand kit. | P0 | Logo, colors, font, and caption preset are applied consistently across clips. |
| FR-075 | Free renders include a watermark. | P0 | Watermark is bottom-right, does not obscure captions, and is removed automatically after upgrade and re-render. |
| FR-076 | Users can download MP4, SRT, VTT, and a thumbnail JPG. | P0 | Downloads use short-lived signed URLs and record the download in the audit log. |
| FR-077 | Direct publishing and social OAuth account connections are not available in v1. | P0 | The UI offers download only; no social account connection is required for URL ingestion or export. |

**Supported prompt edits [ASSUMPTION]:** the brief requires text-prompt refinement but does not define the edit vocabulary. This list is needed to constrain the AI planner and prevent it from behaving like an unbounded NLE.

| Edit category | Examples | Limits |
|---|---|---|
| Timing | “Start two seconds earlier,” “end after the laugh,” “remove the pause” | Must stay within 10 to 29 seconds and the source duration. |
| Hook and copy | “Make the hook punchier,” “write a question hook,” “shorten the title” | Text only; no claims that are not supported by the transcript. |
| Captions | “Highlight every third word,” “use yellow keywords,” “hide captions” | Must respect safe zones and readability minimums. |
| Framing | “Keep the speaker on the left,” “zoom in slightly,” “use fill instead of fit” | No keyframes or manual tracking in v1. |
| Pacing | “Cut filler words,” “tighten the intro,” “keep the pause for effect” | Cannot remove more than 20% of the selected segment without confirmation. |
| Branding | “Use my Pro brand kit,” “add the logo top-left” | Available on Pro and Agency only. |

**[ASSUMPTION]** The first preview per clip is free and later previews cost 1 credit. Preview drafts carry a preview watermark on every plan so a draft cannot be published as a final export. The brief does not define preview pricing. A free first preview is needed to let users judge quality before paying for a final render, while the cap prevents unlimited compute abuse.

### 5.6 Structured document deliverables

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-080 | Users can generate a summary, show notes, blog draft, meeting notes, or custom document. | P0 | Each type has a prompt template and a clear output structure. |
| FR-081 | Document generation accepts tone, length, audience, and custom instructions. | P0 | Inputs are validated and shown in the document version metadata. |
| FR-082 | The document preview renders Markdown before export. | P0 | Headings, bullets, quotes, and timestamps display correctly. |
| FR-083 | `.docx` export preserves headings, bullets, quotes, and timestamps. | P0 | The file opens in Microsoft Word, Google Docs, and LibreOffice without repair prompts. |
| FR-084 | Document versions are retained and restorable. | P0 | Regeneration creates a new version and leaves the previous version downloadable. |
| FR-085 | Failed document generation does not charge credits. | P0 | The hold is released and the user can retry. |
| FR-086 | Documents are available for both media and document projects. | P0 | Media projects can include transcript timestamps; document projects use page or section references. |

**[ASSUMPTION]** `.docx` is the only structured document export in v1. The brief names `.docx` explicitly. PDF and Google Docs exports are deferred to keep the first release focused.

### 5.7 Project history, retention, and deletion

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-090 | Users can search, filter, sort, archive, and delete projects. | P0 | Search matches title, source URL, and source author; filters include status and date. |
| FR-091 | Raw source media is purged automatically after processing. | P0 | Purge runs within 1 hour of the last dependent job and never later than 24 hours after upload or ingestion. |
| FR-092 | Derived media follows the plan retention period. | P0 | Rendered clips, thumbnails, previews, and `.docx` files expire at 7, 30, 90, or 365 days by plan. |
| FR-093 | Project metadata, transcript text, summaries, and cut lists remain available until the user deletes the project. | P0 | Expired media shows an “expired” state. Re-rendering requires re-importing the source, and new credits apply; the transcript and cut list remain viewable. |
| FR-094 | Manual deletion hides the project immediately and purges data within 24 hours. | P0 | Object storage deletion is confirmed; database rows are removed or anonymized. |
| FR-095 | Account deletion removes all workspaces owned by the user within 30 days. | P0 | Shared workspace memberships are transferred or removed according to the ownership rules. |
| FR-096 | Users can request a data export. | P1 | Export includes project metadata, transcripts, cut lists, and document text in JSON and Markdown. |
| FR-097 | The workspace shows storage and credit usage. | P1 | Usage is refreshed at least hourly and matches the ledger and asset tables. |

**[ASSUMPTION]** Transcript text and cut lists survive media expiry, while rendered files expire by plan. The brief requires project histories and raw media purging but does not define derived-media retention. Keeping text preserves project value at low storage cost; expiring renders controls egress and storage spend.

### 5.8 Notifications

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-100 | Users receive in-app and email notifications when a project or render completes or fails. | P0 | Notifications include project name, status, and a direct link. |
| FR-101 | Users receive low-credit, payment-failure, and team-invite notifications. | P0 | Low-credit warning fires at 80% and 100% usage; payment failure includes a recovery link. |
| FR-102 | Users can opt out of non-essential email. | P0 | Transactional billing and security emails cannot be disabled. |
| FR-103 | Weekly usage summaries are optional. | P2 | Users can enable or disable the digest without affecting transactional mail. |

### 5.9 Billing and subscriptions

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-110 | Paid plans are purchased through Flutterwave hosted checkout in USD. | P0 | Successful payment activates the plan within 30 seconds of webhook processing. |
| FR-111 | Upgrades are immediate and prorated; downgrades and cancellations apply at period end. | P0 | The user sees the effective date, new price, and credit change before confirming. |
| FR-112 | Flutterwave webhooks are hash-verified, idempotent, and reconciled against the transaction API. | P0 | Invalid hashes return 401; duplicate events do not duplicate payments or credits. |
| FR-113 | Subscription states are explicit: incomplete, active, past due, canceled, expired, paused. | P0 | UI and feature access match the state table below. |
| FR-114 | Users can view invoices, receipts, and payment history. | P0 | Each payment links to a Flutterwave reference and the applied plan period. |
| FR-115 | Failed payments enter a 3-day grace period, then downgrade to Free. | P0 | The user receives retry links on day 0, day 1, and day 3; data is preserved. |
| FR-116 | Refunds follow a published policy. | P1 | First paid purchase is refundable within 7 days if less than 20% of credits are used; later periods are non-refundable. |
| FR-117 | Prices display applicable taxes at checkout where supported. | P0 | The checkout total matches the Flutterwave charge and the receipt. |
| FR-118 | The Free plan requires no payment method. | P0 | Free signup never redirects to checkout. |

| State | Meaning | Feature access |
|---|---|---|
| `INCOMPLETE` | Checkout started, payment not verified | Free limits until verification succeeds |
| `ACTIVE` | Paid period is current | Full plan entitlements |
| `PAST_DUE` | Renewal failed inside the grace period | Full plan entitlements for 3 days, then `EXPIRED` with Free limits |
| `CANCELED` | Canceled, paid period still running | Full plan entitlements until `currentPeriodEnd`, then Free |
| `EXPIRED` | Paid period ended without renewal | Free limits; data retained per plan media retention |
| `PAUSED` | Payment paused by support or provider | Free limits; no new billable work |

**[ASSUMPTION]** Flutterwave may not natively prorate mid-cycle plan changes. The implementation creates a new subscription for the target plan, charges the prorated difference as a separate one-time payment, and cancels the previous subscription at period end. If Flutterwave adds native proration, the adapter can change without altering the entitlement model.

**[ASSUMPTION]** The 3-day grace period, 7-day first-purchase refund window, and 20% credit threshold are commercial terms not specified in the brief. They are needed to define dunning, refund, and entitlement behavior without inventing them during implementation.

**[ASSUMPTION]** Prices are exclusive of taxes, and Flutterwave is the system of record for tax calculation and collection where available. The brief locks Flutterwave but does not define tax handling. This boundary keeps tax logic out of the application until finance confirms the operating countries.

### 5.10 Team workspace and permissions

Team features are available only on Agency. The brief states that multi-user support starts on the $10 tier but does not define roles or seat count. The matrix and 3-seat limit below are **[ASSUMPTION]** and are needed to enforce access control and billing.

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

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-120 | Agency includes up to three seats, counting the Owner. | P0 | A fourth invite is blocked with an upgrade or contact-support message. |
| FR-121 | Roles are enforced on every server action and API route. | P0 | A Viewer cannot mutate data through direct API calls, not just hidden UI. |
| FR-122 | Invites expire after 7 days and can be revoked. | P0 | Expired or revoked tokens fail safely; accepting twice does not create duplicate memberships. |
| FR-123 | Projects, clips, cut lists, documents, brand kits, and credits are shared across the workspace. | P0 | Members see the same workspace data subject to role permissions. |
| FR-124 | Removing a member revokes sessions for that workspace immediately. | P0 | The member cannot access workspace data after removal; their created projects remain in the workspace. |
| FR-125 | Ownership transfer requires confirmation from the current Owner. | P0 | The previous Owner becomes an Admin; exactly one Owner remains. |
| FR-126 | All membership and role changes are audited. | P0 | Audit records actor, target, before state, after state, and timestamp. |

### 5.11 Internal admin and support

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-130 | Internal staff access a separate admin surface with MFA and an allowlist. | P0 | Admin routes are not reachable from customer sessions. |
| FR-131 | Support can inspect a user, workspace, subscription, credit ledger, project, job, and payment. | P0 | Read access is audited; secrets and full payment credentials are never displayed. |
| FR-132 | Support can retry a failed job, replay a verified webhook, and issue an audited credit adjustment. | P1 | Each action requires a reason and writes an audit record. |
| FR-133 | Support cannot impersonate a customer in v1. | P0 | Any future impersonation requires explicit consent and a separate audited design. |
| FR-134 | Admin actions are retained for at least one year. | P0 | Audit records survive customer deletion where legally permitted. |

### 5.12 Error handling, retries, idempotency, and credit safety

**Error taxonomy [ASSUMPTION]:** the brief requires safe handling but does not define error classes. This taxonomy is needed to decide retry behavior and credit treatment consistently.

| Class | Examples | Retry | Credit treatment | User message |
|---|---|---|---|---|
| Invalid input | Bad URL, unsupported codec, zero-byte file, too long | No | No hold or full release | Specific correction step |
| Rights or policy block | No attestation, moderation block, DRM source | No | No hold or full release | Policy reason and appeal path |
| Transient provider error | Timeout, 429, 5xx, network reset | Yes, up to 3 attempts with backoff | Hold retained; released if all attempts fail | “Temporary provider issue; retrying” |
| Permanent provider error | Invalid API key, unsupported model, rejected payload | No, alert staff | Full release | “We could not process this source” |
| Render failure | FFmpeg crash, corrupt intermediate, storage error | Yes, up to 2 attempts | Full release if final attempt fails | “Render failed; no credits used” |
| Payment verification failure | Invalid signature, amount mismatch, unknown reference | No automatic retry | No entitlement change | “Payment could not be verified” |
| Internal bug | Unhandled exception, invariant violation | Alert, no blind retry | Full release | “Something went wrong; support has been notified” |

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-140 | Every background job has a unique idempotency key and a persisted state machine. | P0 | Replaying a completed job returns the stored result instead of repeating side effects. |
| FR-141 | Transient failures retry with exponential backoff and jitter. | P0 | Attempts are capped; the final failure moves the job to a dead-letter state and alerts. |
| FR-142 | Credit holds are created before billable work and resolved exactly once. | P0 | Capture and release are transactional; a job cannot both capture and release. |
| FR-143 | Batch renders isolate failures. | P0 | One failed clip does not cancel or charge for the other clips. |
| FR-144 | User cancellation is explicit about completed and pending work. | P0 | Pending holds are released; completed billable units remain charged and are listed. |
| FR-145 | Webhooks are idempotent and replay-safe. | P0 | Replaying the same event does not duplicate payments, credits, or subscription changes. |
| FR-146 | Every user-facing error includes a stable code, a plain-language message, and a next action. | P0 | Support can search by error code and correlation ID. |
| FR-147 | A reconciliation job compares credits, usage periods, and provider charges daily. | P1 | Mismatches above a defined threshold alert the team and create a support task. |

**[ASSUMPTION]** The retry caps above (3 for provider calls, 2 for renders) are operational defaults, not product requirements from the brief. They are needed to bound cost and latency while still recovering from transient failures.

### 5.13 Security, privacy, and compliance requirements

| ID | Requirement | Priority | Acceptance criteria |
|---|---|---|---|
| FR-150 | Every database query is scoped by workspace membership. | P0 | Cross-workspace access tests fail closed for projects, assets, clips, documents, jobs, and billing. |
| FR-151 | URL ingestion blocks SSRF and DNS rebinding. | P0 | Private IP ranges, link-local addresses, metadata endpoints, and unsafe redirects are rejected at fetch time. |
| FR-152 | Uploads are malware-scanned, MIME-sniffed, and stored in a private bucket. | P0 | Files are not executable from the storage domain; downloads use signed URLs. |
| FR-153 | Source content and generated outputs pass moderation. | P0 | Prohibited content is blocked before rendering and does not consume credits. |
| FR-154 | Users must attest to rights, and the product provides a copyright takedown path. | P0 | Reports are logged, reviewed, and can remove projects or outputs. |
| FR-155 | Customer content is not used to train fluxAi or provider models. | P0 | Provider settings and contracts enforce no-training or zero-retention where available. |
| FR-156 | Secrets are server-only and never exposed to the browser. | P0 | Flutterwave keys, provider keys, and storage credentials are absent from client bundles and logs. |
| FR-157 | Data is encrypted in transit and at rest. | P0 | TLS 1.2+ everywhere; managed database and object storage encryption enabled. |
| FR-158 | Authentication and expensive endpoints are rate-limited. | P0 | Login, signup, project creation, prompt refinement, and exports have per-user and per-IP limits. |
| FR-159 | Transcripts and documents are treated as untrusted input to the LLM. | P0 | Prompt injection attempts cannot change system instructions, tool permissions, or billing behavior. |
| FR-160 | The app meets WCAG 2.1 AA for core flows. | P1 | Keyboard navigation, focus states, captions, and contrast are tested. |
| FR-161 | The app supports the latest two versions of Chrome, Safari, Firefox, and Edge. | P0 | Core create, review, refine, render, and billing flows pass on each browser. |
| FR-162 | Security incidents have a documented response path. | P0 | Severity, owner, notification, and customer communication steps are defined before launch. |

**[ASSUMPTION]** The content policy prohibits illegal content, non-consensual intimate imagery, hateful or harassing content, and content the user has no rights to process. The brief requires safe handling but does not enumerate a policy. A written policy is required before public launch and moderation implementation.

**[ASSUMPTION]** Launch data residency is the provider region selected for PostgreSQL and object storage, with no per-customer region choice. The brief does not specify residency. This assumption keeps v1 deployable while leaving regional expansion as an open question.

## 6. AI Processing Pipeline

The pipeline is asynchronous, idempotent, and credit-aware. No stage performs external work inside a database transaction. Every stage writes a job record, updates project status, and emits structured logs with a correlation ID.

### 6.1 Pipeline stages

| Stage | Input | Output | Provider boundary | Failure behavior |
|---|---|---|---|---|
| 1. Preflight | URL, upload metadata, or document | Validated source descriptor | App validation and `SourceResolver` | Reject before credit hold |
| 2. Ingest | Validated source | Raw media or extracted text in object storage | `SourceResolver`, object storage | Retry transient fetch errors; no charge on final failure |
| 3. Normalize | Raw media | 16 kHz mono audio, loudness-normalized; source metadata | FFmpeg worker | Retry once; invalid codec fails safely |
| 4. Transcribe | Normalized audio | Transcript, segments, word timestamps, language | `Transcriber` adapter | Retry provider; fallback provider if configured |
| 5. Analyze | Transcript or document text | Summary, key points, topics, quotes, clip candidates | `ReasoningModel` adapter | Retry; schema validation failure is a permanent error |
| 6. Cut list | Analysis candidates | Ordered, validated cut list | App logic | Invalid candidates are dropped, not rendered |
| 7. Render | Clip version, brand kit | MP4, thumbnail, captions | `Renderer` adapter, FFmpeg worker | Retry; release credits on final failure |
| 8. Document | Transcript, analysis, prompt | Markdown and `.docx` | `ReasoningModel`, docx generator | Retry; release credits on final failure |
| 9. Cleanup | Completed project | Raw media purged; derived media retained by plan | Storage lifecycle and sweeper | Retry until purge confirmed |

### 6.2 Stage details

**Preflight**

- Authenticate the user and resolve the workspace.
- Check plan, active project count, source duration, file size, and available credits.
- Validate URL scheme and resolved IP addresses; reject private or metadata addresses.
- Require the rights attestation.
- Run a lightweight moderation check on titles, URLs, and document text.
- Create the project, asset placeholders, job, and credit hold in one transaction.
- Return a project ID immediately; processing continues asynchronously.

**Ingest and normalize**

- URL sources (including public social media video and audio links from any account across YouTube, TikTok, Instagram, Facebook, X, LinkedIn, and similar platforms) are resolved through the `SourceResolver` adapter using a public media-extraction service or direct fetch, without requiring a user social OAuth connection. The adapter must not bypass DRM, paywalls, or private/login-gated access controls.
- Uploads go directly to a private object storage bucket through a presigned URL. The server verifies checksum, MIME type, size, and duration after upload.
- FFmpeg extracts audio, normalizes loudness, and records codec, duration, sample rate, and channel count.
- Documents are parsed to text. PDF parsing uses the text layer only in v1. Encrypted or image-only PDFs fail with a clear OCR message.
- Raw source media is retained only as long as needed by downstream jobs and is purged by the cleanup stage.

**Transcription**

- The `Transcriber` interface accepts an audio object key and returns segments with start time, end time, text, optional speaker, and confidence.
- Default provider is configurable. Candidate providers include Deepgram, AssemblyAI, and OpenAI Whisper.
- Speaker diarization is enabled for podcast sources when the provider supports it; otherwise speaker labels are omitted.
- Word timestamps are required for caption timing and cut-list snapping.
- Transcripts are stored as text plus segment rows. The full text is also cached for search and analysis.

**Analysis and moment detection**

- The transcript is chunked with overlap, summarized hierarchically, and then passed to a structured-output model.
- The model returns JSON validated by a schema. Invalid JSON is retried once with a repair prompt; repeated failure is permanent.
- Candidate moments must include a start time, end time, title, hook, score from 0 to 100, rationale, and a transcript quote.
- The app snaps boundaries to word starts and ends, enforces 10 to 29 seconds, removes overlaps above 30%, and ranks for diversity.
- The analysis stores provider, model, prompt version, input hash, token usage, and estimated cost.
- Prompt injection in the transcript is treated as content, not instruction. The system prompt and output schema are isolated from source text.

**Cut list and clip creation**

- The cut list is a user-editable projection of the analysis. Each item can be included, excluded, reordered, retitled, or trimmed.
- A clip is created only when the user selects a cut list item or confirms a candidate.
- Clip versions store the edit prompt, structured edit plan, caption text, caption style, layout, render asset, and thumbnail asset.
- A prompt refinement runs through the same structured-output validation and creates a new version; it never mutates the previous version.

**Rendering**

- The renderer receives a versioned render manifest: source key, start and end, crop mode, face-tracking hints, caption file, brand kit, target platform, and output profile.
- FFmpeg produces a 9:16 1080x1920 H.264/AAC MP4, a JPG thumbnail, SRT, and VTT.
- Captions are burned in for the MP4 and exported as sidecar files.
- Loudness is normalized to -14 LUFS; true peak is limited to -1 dB.
- Rendering runs on isolated workers with CPU and memory limits. A render cannot access the database directly except through the job API.
- A failed render releases its credit hold. A successful render captures the hold and writes the asset record.

**Cleanup and retention**

- The cleanup job runs after all dependent jobs reach a terminal state.
- Raw source media is deleted from object storage and marked `PURGED` in the database within 1 hour, with a hard maximum of 24 hours.
- Derived media expires according to the plan retention period.
- A daily sweeper retries failed purges and alerts if any raw asset exceeds 24 hours.

### 6.3 Provider abstraction

The following interfaces keep provider choices configurable while the application architecture remains locked to Next.js, Prisma, and PostgreSQL.

| Interface | Responsibility | Candidate providers | Notes |
|---|---|---|---|
| `SourceResolver` | Resolve public social media URLs, direct media URLs, and article text | Media extraction service (e.g., `yt-dlp` / managed extractor), platform APIs, direct HTTP fetch | Supports public social media video/audio links from any account without OAuth; must enforce rights, SSRF, DRM, paywall, and private-source blocks |
| `Transcriber` | Speech-to-text, diarization, word timestamps | Deepgram, AssemblyAI, OpenAI Whisper | Provider selected by environment and source language |
| `ReasoningModel` | Summaries, moment detection, prompt planning, document generation | OpenAI, Anthropic, Google | Model router with cost and latency caps |
| `Renderer` | Vertical clip rendering, captions, thumbnails | FFmpeg worker, managed rendering API | FFmpeg is the default; managed API is a fallback |
| `ObjectStorage` | Raw and derived asset storage | S3, Cloudflare R2, Supabase Storage | Private buckets, signed URLs, lifecycle rules |
| `JobQueue` | Durable job dispatch and retries | PostgreSQL-backed queue, Inngest, Trigger.dev | PostgreSQL remains the source of truth |
| `PaymentProvider` | Checkout, subscriptions, webhooks | Flutterwave | Locked by the brief |
| `EmailProvider` | Transactional email | Resend, Postmark, SES | Templates and delivery logs |

### 6.4 Job state machine

`QUEUED -> RUNNING -> SUCCEEDED`

`QUEUED -> RUNNING -> RETRYING -> RUNNING -> SUCCEEDED`

`QUEUED -> RUNNING -> RETRYING -> FAILED`

`QUEUED -> CANCELED`

`RUNNING -> CANCELED` only at a safe checkpoint.

Rules:

- A job can be claimed by one worker at a time using a database lock with a lease.
- A stale lease is reclaimable after the configured timeout.
- Retries preserve the same idempotency key.
- A terminal failure releases the credit hold and updates the project or clip status.
- A batch parent job tracks child jobs; a child failure does not fail siblings.

## 7. Technical Requirements

### 7.1 Architecture overview

```text
Browser
  |
  v
Next.js App Router on Node.js
  |-- Server Components and Server Actions
  |-- Route Handlers for REST endpoints and webhooks
  |-- Auth.js session and workspace authorization
  |
  +--> PostgreSQL (Prisma): users, workspaces, projects, jobs, credits, billing
  +--> Object storage: raw uploads, audio, transcripts, renders, docx
  +--> Job queue: durable job records and worker leases
  +--> Flutterwave: checkout, subscriptions, webhooks
  |
  v
Worker service (Node.js container)
  |-- Source resolution and media normalization
  |-- Transcription adapter
  |-- LLM analysis and prompt planning
  |-- FFmpeg rendering
  |-- Document generation
  |-- Cleanup and retention sweeper
```

The web application and worker service are separate deployables. They share the PostgreSQL schema and object storage but do not share process memory. The web app never runs long media jobs inside a request. The worker never trusts client input and re-reads job payloads from the database.

### 7.2 Locked stack and runtime

| Layer | Requirement |
|---|---|
| Web framework | Next.js App Router with TypeScript in strict mode |
| Rendering model | React Server Components by default; client components only for interactive editor surfaces |
| API | Next.js Route Handlers under `app/api`, Node.js runtime for Prisma, FFmpeg, and payment verification |
| ORM | Prisma with migrations checked into source control |
| Database | PostgreSQL, managed service with point-in-time recovery |
| Background work | Separate Node.js worker service using the same Prisma schema |
| Object storage | S3-compatible private storage with presigned uploads and signed downloads |
| Payments | Flutterwave hosted checkout and verified webhooks |
| Auth | Auth.js with Prisma adapter, email magic link, and Google OAuth |

**[ASSUMPTION]** PostgreSQL 15 or newer is the minimum database version. The brief locks PostgreSQL but not a version. Version 15 is needed to rely on current indexing, JSON, and locking behavior.

**[ASSUMPTION]** The web app may deploy to Vercel or a container platform, while the worker deploys to a container platform with FFmpeg. The brief locks the framework and database but not hosting. This split is needed because long-running FFmpeg jobs are a poor fit for serverless request limits.

### 7.3 Application modules

| Module | Responsibilities |
|---|---|
| Auth and identity | Signup, login, email verification, sessions, account deletion |
| Workspaces and teams | Personal workspace, memberships, roles, invites, ownership transfer |
| Plans and credits | Plan catalog, credit account, ledger, holds, usage periods, limits |
| Projects and ingestion | Project creation, URL resolution, upload sessions, validation, metadata |
| Media processing | Audio extraction, normalization, transcription, transcript storage |
| AI analysis | Summaries, topics, quotes, clip candidates, cut-list generation |
| Clips and rendering | Clip versions, prompt planning, previews, final renders, downloads |
| Documents | Markdown generation, `.docx` conversion, versioning |
| Billing | Flutterwave checkout, subscriptions, payments, webhooks, dunning |
| Admin and support | Read-only diagnostics, job retry, webhook replay, credit adjustments |
| Observability | Structured logs, metrics, traces, alerts, cost tracking |

### 7.4 Data access and tenant isolation

- Every tenant-owned table includes `workspaceId`.
- Per-user tracking: every project, clip, cut list, document, job, and credit transaction records the acting user where applicable. Agency shares balances at the workspace level, but each debit and creation remains attributable to a user.
- Every read and write goes through a server-side authorization helper that resolves the active workspace and membership role.
- Client-supplied workspace IDs are never trusted without a membership check.
- Prisma queries use explicit `where` clauses that include `workspaceId`; raw SQL is allowed only in reviewed, parameterized queries.
- Credit changes, membership changes, and subscription changes run in `prisma.$transaction`.
- External provider calls never run inside a database transaction. The pattern is: transaction creates job and hold, worker performs external call, transaction captures or releases.
- Connection pooling is required in production, either through the managed PostgreSQL pooler or PgBouncer.
- Migrations run in CI before deploy. Destructive migrations require a two-step expand-and-contract plan.
- Soft delete is used only where recovery or audit is required; user-initiated deletion still triggers hard purge of media and personal data within the stated window.

**[ASSUMPTION]** Row-level security in PostgreSQL is not required for v1. The brief requires per-user tracking but not database-enforced RLS. Application-level authorization plus integration tests is the launch approach; RLS can be added later for defense in depth.

### 7.5 Background jobs and queue

- The `Job` table is the source of truth for work state.
- Workers claim jobs with `SELECT ... FOR UPDATE SKIP LOCKED` and a lease timestamp.
- A job lease expires after a configured timeout; stale jobs are reclaimable.
- Retries use exponential backoff with jitter and a maximum attempt count.
- Every job has an idempotency key unique across the system.
- A dead-letter state is terminal and alerts the team.
- Cron jobs handle retention sweeps, stale lease recovery, subscription reconciliation, and usage-period rollover.
- Queue concurrency is configurable per job type: transcription, analysis, render, document, cleanup.
- Priority is read from the plan's `queuePriority` field. Agency jobs receive a higher priority than Pro, Creator, and Free.

**[ASSUMPTION]** A PostgreSQL-backed queue is sufficient for launch volume. The brief locks PostgreSQL and does not require Redis. A dedicated queue such as Inngest or Trigger.dev can replace the dispatcher behind the `JobQueue` interface if volume or workflow complexity grows.

### 7.6 Object storage and media handling

| Concern | Requirement |
|---|---|
| Buckets | Separate private buckets or prefixes for raw, audio, transcripts, renders, documents, and brand assets |
| Upload | Presigned PUT with content type, size limit, and expiry; server verifies checksum after upload |
| Download | Short-lived signed GET, default 15 minutes; no public bucket URLs |
| Encryption | Server-side encryption at rest; TLS in transit |
| Lifecycle | Raw source purge within 1 hour of processing, hard maximum 24 hours; derived media expiry by plan |
| Scanning | Malware scan before processing; reject executables and mismatched MIME types |
| Media probe | FFprobe records duration, codec, resolution, frame rate, audio channels, and bit rate |
| Rendering | FFmpeg workers with CPU and memory limits; no direct database credentials in the render process |
| CDN | Signed CDN URLs for playback and thumbnails; origin access restricted |

**[ASSUMPTION]** A single object storage provider is used at launch, with an S3-compatible interface for portability. The brief does not name a storage provider. A single provider is needed to keep lifecycle rules, signed URLs, and egress cost predictable.

### 7.7 External integration boundaries

| Integration | Boundary | Required configuration | Failure behavior |
|---|---|---|---|
| Flutterwave | Hosted checkout, subscription plans, webhook verification, transaction re-query | Secret key, public key, webhook hash, plan IDs, base URL | Payment stays pending; entitlement unchanged until verified |
| Transcription | `Transcriber` adapter receives an audio key and returns segments | Provider API key, model, language, timeout | Retry then fallback provider if configured |
| LLM reasoning | `ReasoningModel` adapter receives validated text and a JSON schema | Provider API key, model, max tokens, timeout | Retry; schema failure is permanent |
| Rendering | `Renderer` adapter receives a render manifest | Worker URL or managed render API key | Retry; release credits on final failure |
| Object storage | `ObjectStorage` adapter | Bucket, region, access key, secret key, endpoint | Job retries; upload shows recoverable error |
| Email | `EmailProvider` adapter | API key, from address, reply-to | Retry; in-app notification still records the event |
| Source resolution | `SourceResolver` adapter | Extraction service configuration/API key or platform credentials | Clear unsupported/private/DRM-source error; no charge |

All provider keys are server-only. No provider key is exposed through `NEXT_PUBLIC_*` variables. Logs redact authorization headers, cookies, tokens, and signed URLs.

### 7.8 API surface

| Method and path | Purpose | Auth |
|---|---|---|
| `POST /api/projects` | Create a URL or document project | User with workspace membership |
| `POST /api/uploads/presign` | Create a presigned upload session | User with workspace membership |
| `POST /api/projects/:id/process` | Start or resume processing | Owner, Admin, Editor |
| `GET /api/projects/:id` | Project, analysis, cut list, clips | Workspace member |
| `GET /api/jobs/:id` | Job status and error | Workspace member |
| `POST /api/projects/:id/analyze` | Re-run analysis with a style prompt | Owner, Admin, Editor |
| `POST /api/clips` | Create a clip from a cut list item | Owner, Admin, Editor |
| `POST /api/clips/:id/refine` | Plan and preview a prompt edit | Owner, Admin, Editor |
| `POST /api/clips/:id/render` | Queue a final render | Owner, Admin, Editor |
| `GET /api/clips/:id/download` | Signed download URLs | Workspace member |
| `POST /api/documents` | Generate a structured document | Owner, Admin, Editor |
| `GET /api/documents/:id/download` | Signed `.docx` download | Workspace member |
| `POST /api/billing/checkout` | Create a Flutterwave checkout | Owner |
| `POST /api/billing/cancel` | Cancel at period end | Owner |
| `POST /api/webhooks/flutterwave` | Verify and process payment events | Flutterwave signature |
| `POST /api/team/invites` | Invite an Agency member | Owner, Admin |
| `POST /api/team/invites/:token/accept` | Accept an invite | Authenticated user |
| `DELETE /api/team/members/:id` | Remove a member | Owner, Admin |
| `POST /api/admin/jobs/:id/retry` | Retry a job | Internal admin |
| `POST /api/admin/webhooks/:id/replay` | Replay a verified webhook | Internal admin |

All mutating routes require CSRF protection where cookie-based auth is used, Zod request validation, and an idempotency key for retryable operations.

### 7.9 Security architecture

- **Authentication:** Auth.js session cookies are HTTP-only, secure, and same-site. Sessions are revocable. Email magic links expire quickly and are single-use.
- **Authorization:** A central `requireWorkspaceRole` helper is used by every server action and route handler. Role checks are tested for every mutation.
- **SSRF:** URL ingestion resolves DNS, rejects private and link-local ranges, pins the resolved address for the fetch, and revalidates after redirects.
- **Uploads:** Presigned uploads are scoped to a workspace and project. The server verifies size, checksum, and MIME type. Files are scanned before processing.
- **Prompt injection:** Source transcripts and documents are delimited as untrusted content. The model receives a fixed system prompt and a strict output schema. Tool use is not available to the analysis model.
- **Payments:** The `verif-hash` header is compared in constant time against the configured webhook secret hash. The server then re-queries Flutterwave for amount, currency, status, and customer before granting entitlement.
- **Rate limits:** Per-user and per-IP limits apply to auth, project creation, prompt refinement, renders, downloads, and checkout. Limits are stricter for Free.
- **Secrets:** Managed secret storage, least-privilege keys, rotation runbook, and no secrets in logs or client bundles.
- **Audit:** Billing, membership, credit, deletion, export, and admin actions are audited with actor, target, and timestamp.
- **Dependencies:** Lockfiles are committed, automated vulnerability scanning runs in CI, and critical updates are patched within the defined SLA.

### 7.10 Performance and scalability targets

| Metric | Target |
|---|---|
| Web page p95 load | Under 2.5 seconds on a standard broadband connection |
| API p95 response, excluding jobs | Under 500 ms |
| Job queue start p95 | Under 60 seconds |
| 60-minute source analysis p50 | Under 10 minutes |
| 60-minute source analysis p95 | Under 20 minutes |
| 30-second clip render p95 | Under 3 minutes |
| Batch of 10 clips p95 | Under 15 minutes |
| Concurrent processing jobs at launch | 100 |
| Monthly active workspaces at launch | 1,000 |
| Web and API uptime | 99.5% monthly |
| Job success rate for valid inputs | At least 90% |

Scaling approach:

- Web and worker services scale independently.
- Transcription and rendering have separate concurrency pools.
- Large sources are chunked; analysis uses map-reduce with bounded parallelism.
- Renders are CPU-bound and horizontally scalable; managed rendering can absorb bursts.
- Database indexes cover workspace, project, status, job lease, credit ledger, and webhook lookups.
- Expensive list views use pagination and server-side filtering.
- Static assets and rendered media use a CDN.

### 7.11 Observability and operations

- Structured JSON logs with request ID, workspace ID, project ID, job ID, and provider request ID.
- Error tracking with release and environment tags.
- Metrics: queue depth, job duration by stage, failure rate by error class, provider latency, render cost, credit reconciliation, payment success, webhook lag.
- Alerts: queue backlog over threshold, job failure spike, webhook verification failures, raw media older than 24 hours, credit balance mismatch, payment reconciliation mismatch.
- Dashboards: acquisition, activation, project throughput, render volume, provider cost, gross margin, churn.
- Runbooks: provider outage, queue backlog, payment incident, data purge failure, security incident.
- On-call rotation starts before public launch.

### 7.12 Testing and release

| Test layer | Scope |
|---|---|
| Unit | Credit math, cut-list validation, prompt planner, entitlement rules, retention calculations |
| Integration | Prisma transactions, job claiming, webhook verification, storage signing, authz |
| Contract | Transcription, LLM, rendering, storage, and payment adapters against recorded fixtures |
| End-to-end | Signup, project creation, analysis, preview, render, download, upgrade, cancel, team invite |
| Failure injection | Provider timeout, malformed JSON, render crash, duplicate webhook, expired session |
| Load | 100 concurrent jobs, 1,000 workspaces, batch render, webhook burst |
| Security | Cross-workspace access, SSRF, upload abuse, prompt injection, rate limits |
| Accessibility | Keyboard, focus, contrast, captions, screen-reader labels |

Release process:

- Preview environment for every pull request.
- Database migration check in CI.
- Feature flags for new providers, pricing changes, and team features.
- Canary release for worker changes.
- Rollback plan for web, worker, and migrations.
- Seed data includes all four plans and test fixtures for a short video, podcast, and document.

### 7.13 Environment variables

Names only. Values are never committed.

```text
DATABASE_URL
AUTH_SECRET
AUTH_URL
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
FLUTTERWAVE_PUBLIC_KEY
FLUTTERWAVE_SECRET_KEY
FLUTTERWAVE_WEBHOOK_HASH
FLUTTERWAVE_BASE_URL
FLUTTERWAVE_PLAN_CREATOR
FLUTTERWAVE_PLAN_PRO
FLUTTERWAVE_PLAN_AGENCY
S3_ENDPOINT
S3_REGION
S3_BUCKET
S3_ACCESS_KEY_ID
S3_SECRET_ACCESS_KEY
TRANSCRIBER_PROVIDER
TRANSCRIBER_API_KEY
TRANSCRIBER_MODEL
LLM_PROVIDER
LLM_API_KEY
LLM_MODEL
RENDERER_PROVIDER
RENDERER_URL
RENDERER_API_KEY
EMAIL_PROVIDER
EMAIL_API_KEY
EMAIL_FROM
SENTRY_DSN
APP_URL
```

Plan ID mapping is fixed. `FLUTTERWAVE_PLAN_CREATOR` is the $3 Creator plan, `FLUTTERWAVE_PLAN_PRO` is the $6 Pro plan, and `FLUTTERWAVE_PLAN_AGENCY` is the $10 Agency plan. If old Starter, Creator, or Studio plans exist in Flutterwave, create or map the new plans by price and tier. Never reuse an old plan ID for a different price.

### 7.14 Compliance and data handling

- Publish Terms of Service, Privacy Policy, Copyright Policy, and Acceptable Use Policy before launch.
- Require users to be at least 18 years old or the age of majority in their jurisdiction.
- Process only content the user has rights to use.
- Provide a takedown and appeal process for copyright and policy reports.
- Do not use customer content to train models.
- Use provider settings that disable training and minimize retention where available.
- Maintain a subprocessor list with purpose and region.
- Support data export and deletion requests within the stated windows.
- Retain billing and tax records as required by law, even after account deletion.
- Review GDPR and CCPA obligations before accepting users in those jurisdictions.

**[ASSUMPTION]** Launch is available globally where Flutterwave supports payment, with English-only UI and no region-specific data residency. The brief does not define launch countries. This assumption is needed to scope tax, privacy, and payment support; legal review can restrict countries before launch.

## 8. Business Model

### 8.1 Revenue model

fluxAi earns recurring subscription revenue from four monthly plans. There are no ads, affiliate placements, or credit top-ups in v1.

| Plan | Monthly price | Target user | Primary value | Key limits |
|---|---:|---|---|---|
| Free | $0 | Evaluator, new creator | Try the full loop with real output | 60 credits, 3 clips, 720p, watermark, 7-day media retention |
| Creator | $3 | Hobby creator | Remove watermark and publish consistently | 210 credits, 20 clips, 1080p, 30-day media retention |
| Pro | $6 | Serious solo creator or podcaster | More source, more clips, brand kit | 450 credits, 50 clips, 90-day media retention |
| Agency | $10 | Small team or agency | Shared workspace and pooled credits | 900 credits, 100 clips, 3 seats, 365-day media retention |

The credit schedule in section 5.2 is the value metric. It aligns price with the two largest variable costs: source-minute analysis and clip rendering.

### 8.2 Unit economics

**[ASSUMPTION]** The following cost ranges are planning estimates, not contracted provider prices. They are needed to set guardrails before vendor contracts are finalized.

| Cost driver | Planning range | Notes |
|---|---|---|
| Transcription | $0.003 to $0.01 per source minute | Depends on provider and diarization |
| LLM analysis | $0.05 to $0.30 per 60-minute source | Depends on model and chunking |
| Clip render | $0.02 to $0.10 per 30-second clip on the FFmpeg path; $0.10 to $0.25 on a managed render API | Self-hosted FFmpeg is the default. Managed rendering is enabled only when its cost fits the credit value. |
| Storage and egress | $0.01 to $0.05 per project per month | Reduced by raw media purge |
| Payment processing | Percentage of transaction | Flutterwave fees vary by method and country |

**P50 usage illustration [ASSUMPTION]:** the following mix is a planning model, not a forecast. It assumes $0.006 per source minute for blended transcription and analysis and $0.05 per FFmpeg render. It shows why the 60% target is reachable at median usage even though the plan caps are deliberately generous.

| Plan | Source minutes | Clips | Credits used | Revenue | Variable cost | Gross margin |
|---|---:|---:|---:|---:|---:|---:|
| Creator | 90 | 6 | 81 | $3.00 | $0.84 | 72% |
| Pro | 240 | 12 | 192 | $6.00 | $2.04 | 66% |
| Agency | 540 | 20 | 390 | $10.00 | $4.24 | 58% |
| Blended | 870 | 38 | 663 | $19.00 | $7.12 | 63% |

At the Free cap, planned variable cost is about $0.50 per activated free workspace. Free-tier compute is included in the payback target below.

Targets:

- Gross margin at P50 usage across the paid portfolio: at least 60%.
- Variable cost per rendered clip: at most $0.15 on the default FFmpeg path.
- Blended CAC payback: under 6 months, including free-tier compute and paid acquisition spend.
- Free-to-paid conversion: at least 4%.
- Paid monthly churn: under 6%.
- Agency share of paid workspaces: at least 15%.

The team must review actual provider cost weekly during beta and adjust credit costs or plan allowances before public launch if margin falls below target. Price changes after launch require grandfathering existing subscribers for at least one billing cycle.

### 8.3 Conversion and expansion

Funnel:

1. Visitor lands on a sample project or signup page.
2. Signup creates a Free workspace with 60 credits.
3. First project produces a preview and at least one rendered clip.
4. Watermark, clip cap, or credit exhaustion triggers an upgrade prompt.
5. Creator or Pro converts; Agency converts teams.

Expansion triggers:

- Free to Creator: watermark removal, 1080p, more clips.
- Creator to Pro: more credits, brand kit, longer media retention.
- Pro to Agency: second and third seat, pooled credits, audit log, priority queue.

### 8.4 Billing operations

- Flutterwave hosts checkout and stores payment methods. fluxAi stores only provider references and subscription state.
- Monthly renewal is automatic. A failed charge enters a 3-day grace period, then downgrades to Free.
- Upgrades are immediate and prorated. Downgrades and cancellations apply at the end of the current period.
- Invoices and receipts are available in the billing page.
- Refunds follow section 5.9.
- Chargebacks immediately suspend paid features pending review.
- Tax display and collection follow Flutterwave capabilities and finance guidance.

### 8.5 Future revenue options

- Credit top-up packs.
- Annual plans with a discount.
- Additional Agency seats.
- API access for agencies.
- White-label or client workspaces.
- Affiliate program for creators and podcast networks.

These are explicitly out of v1 scope.

## 9. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Copyright or access-control violation from URL ingestion | High | High | Rights attestation, public-only `SourceResolver` adapters, no DRM/paywall/private-account bypass, takedown process, legal review |
| AI selects low-quality or out-of-context moments | High | High | Structured output schema, transcript grounding, score and rationale, diversity rules, human review before render |
| Provider outage or rate limit blocks processing | Medium | High | Retries, fallback provider, queue backpressure, status communication, provider health checks |
| Rendering cost or latency exceeds plan economics | Medium | High | Credit caps, clip export caps, preview limits, cost telemetry, model routing, managed render burst capacity |
| Free tier abuse or multiple accounts | Medium | Medium | Email verification, device and IP rate limits, watermark, clip cap, credit cap, anomaly review |
| Payment fraud, chargeback, or webhook replay | Medium | High | Signature verification, server-side re-query, idempotency, Flutterwave risk tools, immediate suspension on chargeback |
| Cross-workspace data leak | Low | Critical | Workspace-scoped queries, role checks, integration tests, audit logs, least-privilege database user |
| Raw media retained longer than promised | Low | High | Lifecycle rules, sweeper, purge alerts, 24-hour hard maximum, independent storage audit |
| Prompt injection through transcript or document | Medium | High | Untrusted content delimiters, fixed system prompt, no tools for analysis model, output schema validation |
| Moderation misses harmful content | Medium | High | Provider moderation, blocklists, user reports, manual review queue, appeal process |
| Flutterwave coverage or currency limitations | Medium | Medium | Publish supported countries, test payment methods, clear checkout errors, support fallback |
| Model or prompt change degrades output | Medium | Medium | Prompt versioning, evaluation fixtures, canary rollout, rollback, quality sampling |
| Storage and egress costs grow faster than revenue | Medium | Medium | Raw purge, plan retention, CDN signed URLs, compression, usage dashboards |
| Support load from failed jobs and billing issues | Medium | Medium | Clear errors, self-serve retry, admin diagnostics, runbooks, knowledge base |
| Regulatory changes for AI or privacy | Medium | Medium | Legal review, data processing records, transparency, deletion and export tooling |
| Browser or codec incompatibility | Medium | Low | Supported browser matrix, server-side rendering, codec validation, fallback messages |
| Dependency on a single URL platform | High | Medium | Multiple source adapters, direct upload fallback, clear supported-source list |

## 10. Prisma Data Model

The schema below is the canonical v1 data model. It targets PostgreSQL and Prisma. IDs are CUIDs, money is stored in integer cents, timestamps are UTC, and every tenant-owned row carries `workspaceId`.

Design rules:

- Every workspace-owned table is queried with `workspaceId` in the `where` clause.
- Credits are append-only in the ledger; the account row is a materialized balance for fast reads.
- A billable job has at most one active credit hold. Holds are captured or released exactly once.
- Analysis, clips, cut lists, and documents are versioned so prompt refinement is reversible.
- Raw media and derived media are separate asset rows with independent retention.
- Payment webhook events are stored before processing for audit and replay.
- Soft delete is limited to projects and workspaces; media purge is a hard delete from storage.

**[ASSUMPTION]** The schema includes Auth.js adapter models (`Account`, `Session`, `VerificationToken`) because the brief locks the stack but not the identity provider. These models are needed for a working email and Google sign-in flow.

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum PlanTier {
  FREE
  CREATOR
  PRO
  AGENCY
}

enum SubscriptionStatus {
  INCOMPLETE
  ACTIVE
  PAST_DUE
  CANCELED
  EXPIRED
  PAUSED
}

enum PaymentProvider {
  FLUTTERWAVE
}

enum PaymentStatus {
  PENDING
  SUCCEEDED
  FAILED
  REFUNDED
}

enum WebhookStatus {
  RECEIVED
  PROCESSED
  FAILED
  IGNORED
}

enum WorkspaceRole {
  OWNER
  ADMIN
  EDITOR
  VIEWER
}

enum CreditTransactionKind {
  GRANT
  RESERVE
  CONSUME
  RELEASE
  REFUND
  EXPIRE
  ADJUST
}

enum CreditHoldStatus {
  ACTIVE
  CAPTURED
  RELEASED
  EXPIRED
}

enum UsagePeriodStatus {
  OPEN
  CLOSED
}

enum SourceType {
  URL
  VIDEO
  AUDIO
  DOCUMENT
}

enum ProjectStatus {
  DRAFT
  INGESTING
  PROCESSING
  READY
  FAILED
  ARCHIVED
}

enum ModerationStatus {
  PENDING
  PASSED
  FLAGGED
  BLOCKED
  QUARANTINED
}

enum MediaKind {
  SOURCE_VIDEO
  SOURCE_AUDIO
  SOURCE_DOCUMENT
  WORKING_SOURCE
  CLIP_RENDER
  CLIP_THUMBNAIL
  TRANSCRIPT_JSON
  DOCX
  EXPORT_ARCHIVE
  BRAND_LOGO
}

enum MediaStatus {
  PENDING
  UPLOADING
  READY
  PURGED
  FAILED
}

enum RenderKind {
  PREVIEW
  FINAL
}

enum AppealStatus {
  OPEN
  UNDER_REVIEW
  UPHELD
  REVERSED
}

enum AnalysisStatus {
  QUEUED
  RUNNING
  SUCCEEDED
  FAILED
}

enum ClipStatus {
  DRAFT
  RENDERING
  READY
  FAILED
}

enum CandidateStatus {
  PROPOSED
  SELECTED
  DISMISSED
  RENDERED
}

enum Platform {
  TIKTOK
  INSTAGRAM_REELS
  YOUTUBE_SHORTS
  LINKEDIN
  GENERIC
}

enum CutListStatus {
  DRAFT
  APPROVED
  ARCHIVED
}

enum DocumentType {
  SUMMARY
  SHOW_NOTES
  BLOG_POST
  MEETING_NOTES
  CUSTOM
}

enum DocumentStatus {
  QUEUED
  GENERATING
  READY
  FAILED
}

enum JobType {
  INGEST_URL
  DOWNLOAD_SOURCE
  EXTRACT_AUDIO
  TRANSCRIBE
  ANALYZE_SOURCE
  GENERATE_CUT_LIST
  RENDER_CLIP
  EXPORT_DOCX
  PURGE_MEDIA
  SEND_EMAIL
}

enum JobStatus {
  QUEUED
  RUNNING
  SUCCEEDED
  FAILED
  RETRYING
  CANCELED
}

model User {
  id            String    @id @default(cuid())
  email         String    @unique
  emailVerified DateTime?
  name          String?
  image         String?
  createdAt     DateTime  @default(now())
  updatedAt     DateTime  @updatedAt
  lastLoginAt   DateTime?

  accounts           Account[]
  sessions           Session[]
  memberships        Membership[]
  ownedWorkspaces    Workspace[]         @relation("WorkspaceOwner")
  createdProjects    Project[]           @relation("ProjectsCreated")
  analysisRuns       AnalysisRun[]       @relation("AnalysisRunsCreated")
  createdClips       Clip[]              @relation("ClipsCreated")
  clipVersions       ClipVersion[]       @relation("ClipVersionsCreated")
  cutLists           CutList[]           @relation("CutListsCreated")
  documents          Document[]          @relation("DocumentsCreated")
  invitesSent        Invite[]            @relation("InvitesSent")
  auditLogs          AuditLog[]          @relation("AuditLogs")
  creditTransactions CreditTransaction[] @relation("CreditTransactions")
  jobs               Job[]               @relation("JobsCreated")
}

model Account {
  id                String  @id @default(cuid())
  userId            String
  type              String
  provider          String
  providerAccountId String
  refresh_token     String? @db.Text
  access_token      String? @db.Text
  expires_at        Int?
  token_type        String?
  scope             String?
  id_token          String? @db.Text
  session_state     String?

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([provider, providerAccountId])
  @@index([userId])
}

model Session {
  id           String   @id @default(cuid())
  sessionToken String   @unique
  userId       String
  expires      DateTime

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId])
}

model VerificationToken {
  identifier String
  token      String   @unique
  expires    DateTime

  @@unique([identifier, token])
}

model Workspace {
  id        String    @id @default(cuid())
  name      String
  slug      String    @unique
  ownerId   String
  createdAt DateTime  @default(now())
  updatedAt DateTime  @updatedAt
  deletedAt DateTime?

  owner              User                @relation("WorkspaceOwner", fields: [ownerId], references: [id], onDelete: Restrict)
  memberships        Membership[]
  invites            Invite[]
  subscriptions      Subscription[]
  payments           Payment[]
  webhookEvents      WebhookEvent[]
  creditAccount      CreditAccount?
  creditTransactions CreditTransaction[]
  creditHolds        CreditHold[]
  usagePeriods       UsagePeriod[]
  projects           Project[]
  assets             MediaAsset[]
  transcripts        Transcript[]
  analysisRuns       AnalysisRun[]
  clipCandidates     ClipCandidate[]
  clips              Clip[]
  cutLists           CutList[]
  documents          Document[]
  brandKits          BrandKit[]
  jobs               Job[]
  auditLogs          AuditLog[]

  @@index([ownerId])
  @@index([deletedAt])
}

model Membership {
  id          String        @id @default(cuid())
  workspaceId String
  userId      String
  role        WorkspaceRole @default(EDITOR)
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user      User      @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@unique([workspaceId, userId])
  @@index([userId])
}

model Invite {
  id          String        @id @default(cuid())
  workspaceId String
  email       String
  role        WorkspaceRole @default(EDITOR)
  tokenHash   String        @unique
  expiresAt   DateTime
  acceptedAt  DateTime?
  invitedById String
  createdAt   DateTime      @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  invitedBy User      @relation("InvitesSent", fields: [invitedById], references: [id], onDelete: Cascade)

  @@unique([workspaceId, email])
  @@index([email])
}

model Plan {
  id                         String   @id @default(cuid())
  tier                       PlanTier @unique
  name                       String
  priceCents                 Int
  currency                   String   @default("USD")
  monthlyCredits             Int
  maxSeats                   Int
  maxClipExports             Int
  maxActiveProjects          Int?
  maxSourceMinutesPerProject Int
  maxUploadBytes             BigInt
  maxStorageBytes            BigInt?
  maxResolution              String   @default("1080p")
  watermark                  Boolean  @default(true)
  retentionDays              Int
  maxConcurrentJobs          Int      @default(1)
  queuePriority              Int      @default(0)
  features                   Json?
  flutterwavePlanId          String?  @unique
  isActive                   Boolean  @default(true)
  createdAt                  DateTime @default(now())
  updatedAt                  DateTime @updatedAt

  subscriptions Subscription[]
}

model Subscription {
  id                     String             @id @default(cuid())
  workspaceId            String
  planId                 String
  status                 SubscriptionStatus @default(INCOMPLETE)
  provider               PaymentProvider    @default(FLUTTERWAVE)
  providerCustomerId     String?
  providerSubscriptionId String?            @unique
  providerPlanId         String?
  seats                  Int                @default(1)
  currentPeriodStart     DateTime?
  currentPeriodEnd       DateTime?
  cancelAtPeriodEnd      Boolean            @default(false)
  canceledAt             DateTime?
  graceEndsAt            DateTime?
  dunningAttempts        Int                @default(0)
  lastWebhookAt          DateTime?
  createdAt              DateTime           @default(now())
  updatedAt              DateTime           @updatedAt

  workspace    Workspace      @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  plan         Plan           @relation(fields: [planId], references: [id], onDelete: Restrict)
  payments     Payment[]
  usagePeriods UsagePeriod[]
  webhookEvents WebhookEvent[]

  @@index([workspaceId, status])
  @@index([currentPeriodEnd])
  @@index([graceEndsAt])
}

model Payment {
  id                    String          @id @default(cuid())
  workspaceId           String
  subscriptionId        String?
  provider              PaymentProvider @default(FLUTTERWAVE)
  providerTransactionId String?         @unique
  providerReference     String          @unique
  amountCents           Int
  refundedAmountCents   Int             @default(0)
  currency              String          @default("USD")
  status                PaymentStatus   @default(PENDING)
  paidAt                DateTime?
  disputedAt            DateTime?
  failureReason         String?
  metadata              Json?
  createdAt             DateTime        @default(now())
  updatedAt             DateTime        @updatedAt

  workspace    Workspace     @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  subscription Subscription? @relation(fields: [subscriptionId], references: [id], onDelete: SetNull)

  @@index([workspaceId, createdAt])
  @@index([status])
}

model WebhookEvent {
  id              String          @id @default(cuid())
  workspaceId     String?
  provider        PaymentProvider @default(FLUTTERWAVE)
  providerEventId String
  eventType       String
  signatureValid  Boolean
  status          WebhookStatus   @default(RECEIVED)
  payload         Json
  error           String?
  processedAt     DateTime?
  createdAt       DateTime        @default(now())

  workspace Workspace? @relation(fields: [workspaceId], references: [id], onDelete: SetNull)

  @@unique([provider, providerEventId])
  @@index([status, createdAt])
}

model CreditAccount {
  id               String   @id @default(cuid())
  workspaceId      String   @unique
  availableBalance Int      @default(0)
  reserved         Int      @default(0)
  lifetimeGranted  Int      @default(0)
  lifetimeUsed     Int      @default(0)
  updatedAt        DateTime @updatedAt

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
}

model CreditTransaction {
  id             String                @id @default(cuid())
  workspaceId    String
  userId         String?
  projectId      String?
  jobId          String?
  kind           CreditTransactionKind
  amount         Int
  reservedDelta  Int                   @default(0)
  availableAfter Int
  reservedAfter  Int
  reason         String
  idempotencyKey String                @unique
  metadata       Json?
  createdAt      DateTime              @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  user      User?     @relation("CreditTransactions", fields: [userId], references: [id], onDelete: SetNull)
  project   Project?  @relation(fields: [projectId], references: [id], onDelete: SetNull)
  job       Job?      @relation(fields: [jobId], references: [id], onDelete: SetNull)

  @@index([workspaceId, createdAt])
  @@index([projectId])
}

model CreditHold {
  id          String           @id @default(cuid())
  workspaceId String
  jobId       String           @unique
  amount      Int
  status      CreditHoldStatus @default(ACTIVE)
  expiresAt   DateTime
  capturedAt  DateTime?
  releasedAt  DateTime?
  createdAt   DateTime         @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  job       Job       @relation(fields: [jobId], references: [id], onDelete: Cascade)

  @@index([status, expiresAt])
}

model UsagePeriod {
  id                String            @id @default(cuid())
  workspaceId       String
  subscriptionId    String?
  planTier          PlanTier
  periodStart       DateTime
  periodEnd         DateTime
  creditsGranted    Int
  creditsUsed       Int               @default(0)
  creditsReserved   Int               @default(0)
  sourceSecondsUsed Int               @default(0)
  clipExportsUsed   Int               @default(0)
  docExportsUsed    Int               @default(0)
  status            UsagePeriodStatus @default(OPEN)
  createdAt         DateTime          @default(now())
  updatedAt         DateTime          @updatedAt

  workspace    Workspace     @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  subscription Subscription? @relation(fields: [subscriptionId], references: [id], onDelete: SetNull)

  @@unique([workspaceId, periodStart])
  @@index([workspaceId, periodEnd])
}

model Project {
  id                    String           @id @default(cuid())
  workspaceId           String
  createdById           String
  title                 String
  description           String?          @db.Text
  sourceType            SourceType
  status                ProjectStatus    @default(DRAFT)
  moderationStatus      ModerationStatus @default(PENDING)
  moderationReason      String?          @db.Text
  sourceUrl             String?          @db.Text
  sourcePlatform        String?
  sourceAuthor          String?
  sourcePublishedAt     DateTime?
  language              String?
  durationMs            Int?
  wordCount             Int?
  thumbnailAssetId      String?
  rightsAttestedAt      DateTime?
  processingStartedAt   DateTime?
  processingCompletedAt DateTime?
  purgeAfter            DateTime?
  errorCode             String?
  errorMessage          String?          @db.Text
  deletedAt             DateTime?
  createdAt             DateTime         @default(now())
  updatedAt             DateTime         @updatedAt

  workspace          Workspace           @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy          User                @relation("ProjectsCreated", fields: [createdById], references: [id], onDelete: Restrict)
  thumbnailAsset     MediaAsset?         @relation("ProjectThumbnail", fields: [thumbnailAssetId], references: [id], onDelete: SetNull)
  assets             MediaAsset[]        @relation("ProjectAssets")
  transcript         Transcript?
  analysisRuns       AnalysisRun[]
  clipCandidates     ClipCandidate[]
  clips              Clip[]
  cutLists           CutList[]
  documents          Document[]
  jobs               Job[]
  creditTransactions CreditTransaction[]

  @@index([workspaceId, status])
  @@index([workspaceId, createdAt])
  @@index([purgeAfter])
}

model MediaAsset {
  id              String      @id @default(cuid())
  workspaceId     String
  projectId       String?
  kind            MediaKind
  status          MediaStatus @default(PENDING)
  storageProvider String
  storageKey      String      @unique
  mimeType        String
  sizeBytes       BigInt?
  durationMs      Int?
  checksum        String?
  purgeAfter      DateTime?
  purgedAt        DateTime?
  createdAt       DateTime    @default(now())
  updatedAt       DateTime    @updatedAt

  workspace         Workspace     @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project           Project?      @relation("ProjectAssets", fields: [projectId], references: [id], onDelete: Cascade)
  projectThumbnails Project[]     @relation("ProjectThumbnail")
  clipRenders       ClipVersion[] @relation("ClipRenderAsset")
  clipThumbnails    ClipVersion[] @relation("ClipThumbnailAsset")
  documentExports   Document[]    @relation("DocumentDocxAsset")
  brandLogos        BrandKit[]    @relation("BrandLogo")

  @@index([workspaceId, kind])
  @@index([status, purgeAfter])
}

model Transcript {
  id          String   @id @default(cuid())
  projectId   String   @unique
  workspaceId String
  provider    String
  model       String
  language    String?
  text        String   @db.Text
  wordCount   Int
  durationMs  Int
  createdAt   DateTime @default(now())

  project   Project             @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace Workspace           @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  segments  TranscriptSegment[]

  @@index([workspaceId])
}

model TranscriptSegment {
  id           String  @id @default(cuid())
  transcriptId String
  segmentIndex Int
  startMs      Int
  endMs        Int
  text         String  @db.Text
  speaker      String?
  confidence   Float?

  transcript Transcript @relation(fields: [transcriptId], references: [id], onDelete: Cascade)

  @@unique([transcriptId, segmentIndex])
  @@index([transcriptId, startMs])
}

model AnalysisRun {
  id              String         @id @default(cuid())
  projectId       String
  workspaceId     String
  createdById     String?
  status          AnalysisStatus @default(QUEUED)
  provider        String
  model           String
  promptVersion   String
  inputHash       String
  isCurrent       Boolean        @default(false)
  summary         String?        @db.Text
  longSummary     String?        @db.Text
  quotes          Json?
  keyPoints       Json?
  topics          Json?
  hooks           Json?
  suggestedTitles Json?
  tokenInput      Int?
  tokenOutput     Int?
  costCents       Int?
  errorCode       String?
  errorMessage    String?        @db.Text
  startedAt       DateTime?
  completedAt     DateTime?
  createdAt       DateTime       @default(now())

  project    Project         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace  Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy  User?           @relation("AnalysisRunsCreated", fields: [createdById], references: [id], onDelete: SetNull)
  candidates ClipCandidate[]

  @@index([projectId, createdAt])
  @@index([workspaceId, status])
}

model ClipCandidate {
  id               String           @id @default(cuid())
  analysisRunId    String
  projectId        String
  workspaceId      String
  clipId           String?
  startMs          Int
  endMs            Int
  durationMs       Int
  title            String
  hook             String?
  quote            String?          @db.Text
  score            Float
  rationale        String?          @db.Text
  moderationStatus ModerationStatus @default(PENDING)
  status           CandidateStatus  @default(PROPOSED)
  createdAt        DateTime         @default(now())

  analysisRun  AnalysisRun   @relation(fields: [analysisRunId], references: [id], onDelete: Cascade)
  project      Project       @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace    Workspace     @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  clip         Clip?         @relation(fields: [clipId], references: [id], onDelete: SetNull)
  cutListItems CutListItem[]

  @@index([analysisRunId, score])
  @@index([projectId, status])
  @@index([workspaceId])
  @@index([clipId])
}

model Clip {
  id                  String     @id @default(cuid())
  projectId           String
  workspaceId         String
  createdById         String
  title               String
  hook                String?
  description         String?    @db.Text
  startMs             Int
  endMs               Int
  durationMs          Int
  targetPlatform      Platform   @default(GENERIC)
  status              ClipStatus @default(DRAFT)
  score               Float?
  rationale           String?    @db.Text
  latestVersionNumber Int        @default(0)
  currentVersionId    String?    @unique
  createdAt           DateTime   @default(now())
  updatedAt           DateTime   @updatedAt

  project        Project         @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace      Workspace       @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy      User            @relation("ClipsCreated", fields: [createdById], references: [id], onDelete: Restrict)
  versions       ClipVersion[]   @relation("ClipVersions")
  currentVersion ClipVersion?    @relation("ClipCurrentVersion", fields: [currentVersionId], references: [id], onDelete: SetNull)
  candidates     ClipCandidate[]
  cutListItems   CutListItem[]

  @@index([projectId, status])
  @@index([workspaceId, createdAt])
}

model ClipVersion {
  id               String     @id @default(cuid())
  clipId           String
  versionNumber    Int
  status           ClipStatus @default(DRAFT)
  editPrompt       String?    @db.Text
  editSummary      String?    @db.Text
  editPlan         Json?
  captionText      String?    @db.Text
  captionStyle     Json?
  layout           Json?
  renderAssetId    String?
  thumbnailAssetId String?
  createdById      String
  createdAt        DateTime   @default(now())

  clip           Clip        @relation("ClipVersions", fields: [clipId], references: [id], onDelete: Cascade)
  renderAsset    MediaAsset? @relation("ClipRenderAsset", fields: [renderAssetId], references: [id], onDelete: SetNull)
  thumbnailAsset MediaAsset? @relation("ClipThumbnailAsset", fields: [thumbnailAssetId], references: [id], onDelete: SetNull)
  createdBy      User        @relation("ClipVersionsCreated", fields: [createdById], references: [id], onDelete: Restrict)
  currentFor     Clip?       @relation("ClipCurrentVersion")

  @@unique([clipId, versionNumber])
  @@index([clipId, createdAt])
}

model CutList {
  id          String        @id @default(cuid())
  projectId   String
  workspaceId String
  createdById String
  title       String
  status      CutListStatus @default(DRAFT)
  version     Int           @default(1)
  notes       String?       @db.Text
  createdAt   DateTime      @default(now())
  updatedAt   DateTime      @updatedAt

  project   Project       @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace Workspace     @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy User          @relation("CutListsCreated", fields: [createdById], references: [id], onDelete: Restrict)
  items     CutListItem[]

  @@unique([projectId, version])
  @@index([workspaceId, createdAt])
}

model CutListItem {
  id          String   @id @default(cuid())
  cutListId   String
  candidateId String?
  clipId      String?
  order       Int
  startMs     Int
  endMs       Int
  title       String
  summary     String?  @db.Text
  rationale   String?  @db.Text
  score       Float?
  include     Boolean  @default(true)
  transition  String?
  createdAt   DateTime @default(now())

  cutList   CutList        @relation(fields: [cutListId], references: [id], onDelete: Cascade)
  candidate ClipCandidate? @relation(fields: [candidateId], references: [id], onDelete: SetNull)
  clip      Clip?          @relation(fields: [clipId], references: [id], onDelete: SetNull)

  @@unique([cutListId, order])
  @@index([cutListId])
  @@index([candidateId])
}

model Document {
  id              String         @id @default(cuid())
  projectId       String
  workspaceId     String
  createdById     String
  type            DocumentType
  status          DocumentStatus @default(QUEUED)
  title           String
  prompt          String?        @db.Text
  contentMarkdown String?        @db.Text
  docxAssetId     String?
  model           String?
  errorMessage    String?        @db.Text
  createdAt       DateTime       @default(now())
  updatedAt       DateTime       @updatedAt

  project   Project     @relation(fields: [projectId], references: [id], onDelete: Cascade)
  workspace Workspace   @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  createdBy User        @relation("DocumentsCreated", fields: [createdById], references: [id], onDelete: Restrict)
  docxAsset MediaAsset? @relation("DocumentDocxAsset", fields: [docxAssetId], references: [id], onDelete: SetNull)

  @@index([projectId, type])
  @@index([workspaceId, createdAt])
}

model BrandKit {
  id             String   @id @default(cuid())
  workspaceId    String
  name           String
  logoAssetId    String?
  primaryColor   String?
  secondaryColor String?
  fontFamily     String?
  captionStyle   Json?
  isDefault      Boolean  @default(false)
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt

  workspace Workspace   @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  logoAsset MediaAsset? @relation("BrandLogo", fields: [logoAssetId], references: [id], onDelete: SetNull)

  @@unique([workspaceId, name])
  @@index([workspaceId])
}

model Job {
  id             String    @id @default(cuid())
  workspaceId    String
  projectId      String?
  parentJobId    String?
  createdById    String?
  type           JobType
  status         JobStatus @default(QUEUED)
  priority       Int       @default(0)
  attempts       Int       @default(0)
  maxAttempts    Int       @default(3)
  idempotencyKey String    @unique
  provider       String?
  providerJobId  String?
  input          Json
  output         Json?
  errorCode      String?
  errorMessage   String?   @db.Text
  nextRetryAt    DateTime?
  lockedAt       DateTime?
  lockedBy       String?
  startedAt      DateTime?
  completedAt    DateTime?
  createdAt      DateTime  @default(now())
  updatedAt      DateTime  @updatedAt

  workspace          Workspace           @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  project            Project?            @relation(fields: [projectId], references: [id], onDelete: Cascade)
  parent             Job?                @relation("JobBatch", fields: [parentJobId], references: [id], onDelete: SetNull)
  children           Job[]               @relation("JobBatch")
  createdBy          User?               @relation("JobsCreated", fields: [createdById], references: [id], onDelete: SetNull)
  creditHold         CreditHold?
  creditTransactions CreditTransaction[]

  @@index([status, priority, nextRetryAt])
  @@index([projectId, type])
  @@index([workspaceId, createdAt])
  @@index([providerJobId])
  @@index([parentJobId])
  @@index([createdById])
}

model AuditLog {
  id          String   @id @default(cuid())
  workspaceId String
  actorUserId String?
  action      String
  targetType  String
  targetId    String?
  metadata    Json?
  ipHash      String?
  createdAt   DateTime @default(now())

  workspace Workspace @relation(fields: [workspaceId], references: [id], onDelete: Cascade)
  actor     User?     @relation("AuditLogs", fields: [actorUserId], references: [id], onDelete: SetNull)

  @@index([workspaceId, createdAt])
  @@index([actorUserId])
}
```

### 10.1 Schema notes and seed data

- Normalize `User.email` to lowercase before insert. PostgreSQL unique indexes are case-sensitive by default.
- Seed one `Plan` row for each `PlanTier` with the limits in section 5.2 and the Flutterwave plan IDs from environment configuration. `maxActiveProjects = null` means unlimited, `maxClipExports` is a monthly cap, and `retentionDays` drives derived-media expiry.
- Create a `CreditAccount` and an open `UsagePeriod` in the same transaction as a new workspace.
- Create a `Membership` with role `OWNER` in the same transaction as a new workspace.
- Credit ledger semantics: `amount` is the signed change to `availableBalance`, and `reservedDelta` is the signed change to `reserved`. `RESERVE` writes a negative amount and a positive reserved delta. `CONSUME` writes a zero amount and a negative reserved delta. `RELEASE` writes a positive amount and a negative reserved delta. `GRANT`, `REFUND`, `EXPIRE`, and `ADJUST` change only `availableBalance`.
- `CreditHold` is one-to-one with `Job`; the application creates it before queueing billable work and resolves it exactly once.
- User deletion requires reassigning or anonymizing `createdById` references in shared workspaces before the user row can be removed. `Restrict` on those relations enforces the decision instead of silently deleting another member's work.
- `Subscription.currentPeriodStart` and `currentPeriodEnd` are null until the first verified payment activates the subscription. Entitlement checks require `status = ACTIVE` and a non-null period covering the current time.
- `WebhookEvent.providerEventId` must be stable. If Flutterwave does not supply an event ID, derive it deterministically from the transaction reference, event type, and status, and document the derivation in the adapter.
- `Job.parentJobId` links batch parents to child renders. A child failure does not fail the parent, and the parent completes only when all children reach a terminal state.
- Analysis creates `ClipCandidate` rows. A `CutListItem` references its candidate so the original score, quote, and rationale remain traceable after edits. `ClipCandidate.status` moves from `PROPOSED` to `SELECTED`, `DISMISSED`, or `RENDERED`.
- `Clip.currentVersionId` is unique so a clip can point to only one current version. Create the version first, then update the clip in a transaction.
- `AnalysisRun.isCurrent` is maintained by the application in a transaction that clears the previous current run. Add a partial unique index on `AnalysisRun(projectId) WHERE isCurrent = true` in a SQL migration.
- Exactly one `Membership` with role `OWNER` must exist per workspace. Enforce this in a transaction and add a partial unique index on `Membership(workspaceId) WHERE role = 'OWNER'` in a SQL migration.
- `Project.purgeAfter` is set when processing completes; the sweeper deletes raw assets and marks `MediaAsset.status = PURGED`.
- `Job.input` and `Job.output` are JSON payloads validated by Zod at the worker boundary. Do not store secrets in them.
- Add a partial index or scheduled query for `Job` claiming if Prisma cannot express the exact queue predicate. Keep the schema migration reviewed.
- Run `prisma format` and `prisma validate` in CI. The schema above is intended to validate as written.

## 11. Success Metrics

**North star metric:** weekly exported clips per active workspace. An export is a completed download of a rendered clip, not a preview. This metric captures whether fluxAi creates publishable output rather than only generating candidates.

| Category | Metric | Definition | Launch target |
|---|---|---|---|
| Acquisition | Signup conversion | Visitors who create a verified account | At least 8% |
| Activation | First clip within 24 hours | New users who render and download a clip within 24 hours | At least 40% |
| Activation | Time to first clip | Median time from signup to first completed download | Under 15 minutes |
| Engagement | Projects per active workspace | Projects created per monthly active workspace | At least 2.5 |
| Engagement | Clips exported per active workspace | Completed clip downloads per week | At least 3 |
| Quality | Preview-to-final render rate | Previews that become final renders | At least 35% |
| Quality | Clip acceptance rate | Rendered clips not deleted or re-rendered within 7 days | At least 60% |
| Quality | Analysis satisfaction | Thumbs up or no edit on proposed cut list items | At least 70% |
| Retention | D7 retention | Activated users active on day 7 | At least 45% |
| Retention | D30 retention | Activated users active on day 30 | At least 25% |
| Monetization | Free-to-paid conversion | Free workspaces that start a paid subscription within 30 days | At least 4% |
| Monetization | Agency mix | Agency workspaces as a share of paid workspaces | At least 15% |
| Monetization | Paid churn | Paid workspaces canceled per month | Under 6% |
| Monetization | ARPU | Monthly revenue per paid workspace | At least $5.50 |
| Unit economics | Gross margin | Revenue minus provider and payment cost at P50 usage | At least 60% |
| Unit economics | Cost per rendered clip | Variable provider cost per final clip | At most $0.15 |
| Reliability | Valid job success | Jobs with valid input that reach success | At least 90% |
| Reliability | Failed-unit credit accuracy | Failed billable units with released holds | 100% |
| Reliability | Render p95 | Time from render queue to ready | Under 3 minutes for 30 seconds |
| Support | First response time | Paid support first response during business hours | Under 8 hours |
| Support | Refund rate | Refunded payments as a share of successful payments | Under 2% |

**Instrumentation events:**

- `signup_started`, `signup_completed`, `workspace_created`
- `project_created`, `source_ingested`, `transcript_ready`
- `analysis_completed`, `cut_list_created`, `clip_created`
- `preview_rendered`, `render_completed`, `clip_downloaded`
- `document_generated`, `document_downloaded`
- `credit_granted`, `credit_reserved`, `credit_captured`, `credit_released`
- `checkout_started`, `payment_succeeded`, `payment_failed`, `subscription_canceled`
- `invite_sent`, `invite_accepted`, `member_removed`
- `job_failed`, `job_retried`, `webhook_received`, `webhook_rejected`

Events must not contain raw transcript text, full URLs with tokens, payment credentials, or personal data beyond IDs.

## 12. Assumptions

The brief fixes the product concept, the locked stack, the $3/$6/$10 monthly prices, the free tier, Flutterwave, the 30-second clip target, raw media purging, and the v1 exclusions. Every other concrete number or policy below is an assumption and is marked **[ASSUMPTION]** where it appears in the document.

| Assumption | Why it is needed |
|---|---|
| Free plan includes 60 credits, 3 clip exports, 720p, watermark, and 7-day media retention. | The brief requires a free tier but does not define its limits. A concrete allowance is needed to size cost and conversion. |
| Creator, Pro, and Agency allowances follow section 5.2. | Prices are fixed, but credits, seats, project limits, and media retention are not. These values make the plans testable. |
| 1 credit per started 2 source minutes, 1 per 2,000 document words, 6 per new clip render, 2 per re-render, and 3 per `.docx`. | The brief requires credits but not a conversion schedule. A schedule is needed for the ledger and price enforcement. |
| Agency includes three seats, counting the Owner. | The brief says multi-user support starts at $10 but does not define seat count. This sets a clear limit. |
| Roles are Owner, Admin, Editor, and Viewer. | The brief requires team support but not a permission model. Roles are needed for authorization and audit. |
| Raw media is purged within 1 hour of processing, hard maximum 24 hours. | The brief requires automatic purge but not timing. A window is needed for storage lifecycle and user expectations. |
| Derived media retention is 7, 30, 90, and 365 days by plan. | The brief requires project histories but not media retention. This balances value and storage cost. |
| The first preview per clip is free; additional previews cost 1 credit. | The brief requires prompt refinement but not preview pricing. A free first preview supports evaluation while limiting compute abuse. |
| Documents produce summaries and `.docx` files but not rendered clips. | The brief lists documents as inputs and clips or structured deliverables as outputs. This boundary keeps the v1 renderer focused on time-based media. |
| Supported inputs and size limits follow section 5.3. | The brief names URL, video, audio, and document inputs but not formats. Concrete formats are needed for validation and provider adapters. |
| The UI and analysis are English-first. | The brief does not specify languages. English-first is needed to set quality expectations and scope. |
| Authentication uses Auth.js with email magic link and Google OAuth. | The brief locks the app stack but not identity. A concrete method is needed for onboarding and sessions. |
| PostgreSQL 15 or newer is the minimum database version. | The brief locks PostgreSQL but not a version. The version is needed for indexing and locking behavior. |
| The web app and worker are separate deployables; the worker runs FFmpeg. | The brief locks Next.js and PostgreSQL but not hosting. The split is needed for long-running media jobs. |
| A PostgreSQL-backed queue is sufficient for launch, with an option to swap in Inngest or Trigger.dev. | The brief locks PostgreSQL and does not require Redis. This keeps the launch stack small while preserving a provider boundary. |
| Prices are exclusive of taxes, and Flutterwave handles tax display and collection where supported. | The brief locks Flutterwave but not tax. This boundary is needed for checkout and receipts. |
| A 3-day payment grace period and a 7-day first-purchase refund window with a 20% credit threshold apply. | The brief requires subscription states but not dunning or refund terms. These terms are needed for entitlement and support. |
| Flutterwave proration is implemented as a new subscription plus a one-time prorated charge. | Flutterwave may not support native mid-cycle proration. This workaround is needed to deliver the immediate upgrade promised in section 5.9. |
| The P50 usage mix in section 8.2 is a planning model, not a forecast. | The brief does not include usage data. A model is needed to test whether the 60% margin target is plausible before launch. |
| Launch is global where Flutterwave supports payment, with no per-customer data residency. | The brief does not define launch countries. This assumption is needed for legal, tax, and infrastructure scope. |
| The content policy blocks illegal content, non-consensual intimate imagery, hateful or harassing content, and unauthorized copyrighted content. | The brief requires safe handling but not a policy. A policy is needed for moderation and appeals. |
| Provider cost ranges in section 8.2 are planning estimates. | The brief does not include vendor contracts. Estimates are needed to set margin guardrails before launch. |
| Retry caps are 3 attempts for provider calls and 2 for renders. | The brief requires retries but not limits. Caps are needed to bound cost and latency. |
| Row-level security is not required for v1. | The brief requires per-user tracking but not database-enforced RLS. Application authorization is the launch approach. |
| The 16-week roadmap in section 13 is a planning estimate. | The brief does not specify a timeline. A phased plan is needed for staffing and launch sequencing. |

## 13. Phased Roadmap

**[ASSUMPTION]** The timeline below is a 16-week estimate for a small cross-functional team of one product lead, one designer, two full-stack engineers, and one media or ML engineer. The brief does not specify team size or deadline. The phases are sequenced to retire the highest-risk technical and commercial unknowns first.

### Phase 0: Validation and foundations (weeks 1-2)

Scope:

- Interview 10 solo creators and 5 podcasters.
- Benchmark transcription, LLM, and rendering providers on 20 real sources.
- Confirm clip quality rubric and candidate scoring.
- Legal review of URL ingestion, rights attestation, copyright, and privacy.
- Finalize plan allowances and credit costs using provider cost data.
- Define the design system and core screens: project creation, project overview, cut list, clip detail, billing.

Exit criteria:

- At least 70% of benchmark clips are rated usable by two reviewers.
- Provider cost per 60-minute source and per clip is within the section 8.2 guardrails.
- Legal approves the source policy and terms outline.

### Phase 1: Account, workspace, and billing foundation (weeks 3-5)

Scope:

- Auth.js email magic link and Google OAuth.
- Personal workspace, memberships, roles, invites.
- Plan catalog, credit account, ledger, holds, usage periods.
- Flutterwave checkout, webhook verification, subscription states, billing page.
- Project shell, upload presign, URL validation, file validation.
- PostgreSQL schema, migrations, seed data, queue foundation.

Exit criteria:

- A user can sign up, create a workspace, upgrade to Creator in test mode, and see the correct plan and credits.
- Duplicate webhooks do not duplicate payments or credits.
- Cross-workspace access tests pass.

### Phase 2: Core media pipeline (weeks 6-9)

Scope:

- Source ingestion and normalization.
- Transcription with word timestamps and optional diarization.
- Analysis, summaries, topics, quotes, and clip candidates.
- Cut list editor and clip creation.
- Preview render, final render, captions, thumbnails, downloads.
- Project status, job status, retries, credit release.
- Raw media purge.

Exit criteria:

- A 60-minute video produces a transcript, summary, and at least five valid candidates.
- A 30-second clip renders in under 3 minutes at p95 in the test environment.
- A failed render releases credits and shows a retry action.
- Raw media is purged within the retention window in staging.

### Phase 3: Prompt refinement and documents (weeks 10-11)

Scope:

- Prompt planner with structured edit operations.
- Clip version history, preview, and re-render.
- Caption editing, caption styles, and brand kit.
- `.docx` generation for summary, show notes, blog draft, meeting notes, and custom.
- Cut list CSV and JSON export.

Exit criteria:

- At least 10 supported prompt edits produce predictable previews.
- Unsupported prompts fail with a clear message.
- A Pro or Agency brand kit applies logo, colors, font, and caption preset consistently across clips.
- `.docx` files open cleanly in Word, Google Docs, and LibreOffice.
- Document failure releases credits.

### Phase 4: Agency teams and hardening (weeks 12-14)

Scope:

- Agency seats, invites, role enforcement, shared credits, audit log.
- Ownership transfer and member removal.
- Admin diagnostics for jobs, credits, payments, and webhooks.
- Rate limits, SSRF tests, upload abuse tests, prompt injection tests.
- Observability dashboards, alerts, runbooks.
- Accessibility pass and browser matrix.

Exit criteria:

- A three-person Agency workspace can collaborate with correct permissions.
- A removed member loses access immediately.
- Security review has no open critical or high findings.
- On-call and incident response are ready.

### Phase 5: Beta and launch (weeks 15-16)

Scope:

- Private beta with 30-50 users across creator and podcaster segments.
- Quality evaluation, cost review, and plan tuning.
- Payment live-mode verification with small transactions.
- Support macros, knowledge base, and refund process.
- Legal pages, subprocessor list, and data deletion drill.
- Load test at 100 concurrent jobs.

Exit criteria:

- At least 90% valid job success in beta.
- Gross margin at P50 usage is at or above 60%.
- No open critical bugs.
- Flutterwave live payments and webhooks verified.
- Launch checklist signed off by product, engineering, legal, and support.

### Post-launch priorities

P1:

- OCR for scanned PDFs.
- Data export.
- PDF and Google Docs export.
- Additional Agency seats.
- Weekly usage digest.
- Reconciliation automation.

P2:

- Direct publishing integrations.
- Annual plans.
- Credit top-ups.
- Public API.
- Multi-language analysis and translation.
- Project-level permissions.
- Additional render providers and regions.

## 14. Open Questions

| ID | Question | Why it matters | Owner | Decision deadline |
|---|---|---|---|---|
| OQ-01 | Which countries and Flutterwave payment methods will be enabled at launch, and does that match the global launch assumption? | Determines tax, currency display, checkout copy, and legal review. | Product and Finance | Before Phase 1 |
| OQ-02 | Confirm that prices are tax-exclusive and that Flutterwave calculates, collects, and remits tax in each launch country. | Affects displayed price, receipts, and finance operations. | Finance | Before Phase 1 |
| OQ-03 | Will annual plans or credit top-ups be offered in the first six months? | Affects billing schema, checkout, and plan economics. | Product | Before Phase 3 |
| OQ-04 | How are additional Agency seats priced and enforced? | The brief requires team support at $10 but not a seat expansion model. | Product and Finance | Before Phase 4 |
| OQ-05 | Do the maximum source durations and upload sizes in section 5.2 hold after provider cost and latency testing? | Affects provider cost, storage, and validation. | Product and Engineering | Before Phase 2 |
| OQ-06 | Resolved for v1 launch: OCR is not required. Scanned PDFs fail with a clear message. OCR is a P1 post-launch item. | Keeps text-layer PDF scope and avoids provider cost in v1. | Product | Resolved |
| OQ-07 | Which languages must transcription and analysis support at launch? | Determines model choice, evaluation data, and UI copy. | Product and ML | Before Phase 2 |
| OQ-08 | Resolved: article and blog URLs are text sources. They produce summaries, structured documents, and text cut lists, not rendered clips. | Removes the temptation to build text-to-video, which section 3.2 forbids. | Product | Resolved |
| OQ-09 | Do we need direct publishing to TikTok, YouTube, Instagram, or LinkedIn in the first year? | Major scope increase involving platform APIs and review. | Product | Before Phase 5 |
| OQ-10 | Will background music be supported, and how will licensing work? | Music introduces copyright and licensing obligations. | Legal and Product | Before Phase 3 |
| OQ-11 | Confirm the launch data residency region and the subprocessors that will be disclosed. | Affects infrastructure region, subprocessors, and enterprise sales. | Legal and Engineering | Before beta |
| OQ-12 | What is the final refund and chargeback policy? | Affects support, finance, and payment provider rules. | Finance and Legal | Before Phase 3 |
| OQ-13 | Which providers can contractually guarantee no training on customer content and zero or short retention? | Required for privacy claims and enterprise trust. | Legal and Engineering | Before Phase 2 |
| OQ-14 | How do we prevent free-tier abuse without blocking legitimate creators? | Affects email verification, device limits, and support load. | Growth and Trust | Before beta |
| OQ-15 | Will unused credits roll over or expire at the end of each period? | Affects ledger, plan value, and revenue recognition. | Product and Finance | Before Phase 3 |
| OQ-16 | Do Agency teams need project-level permissions or only workspace-level roles? | Affects schema and authorization complexity. | Product | Before Phase 4 |
| OQ-17 | Is support impersonation ever allowed, and under what consent and audit rules? | Security and privacy risk. | Security and Product | Before Phase 4 |
| OQ-18 | What are the support hours and response-time commitments for paid plans? | Affects staffing and plan promises. | Support and Product | Before launch |
| OQ-19 | Are brand kit fonts licensed for rendered video output? | Font licensing can create legal exposure. | Legal | Before Phase 3 |
| OQ-20 | What evaluation threshold defines acceptable clip quality for launch? | Needed to decide whether the model and prompt are ready. | Product and ML | Before Phase 2 |
| OQ-21 | Confirm the Flutterwave webhook events that map to activation, renewal, failure, cancellation, and refund. | Needed for a correct subscription state machine. | Engineering and Finance | Before Phase 1 |
| OQ-22 | Resolved: transcripts persist until project deletion. Rendered media expires by plan. | Balances project history, privacy, and storage cost. | Product and Legal | Resolved |
| OQ-23 | Is age verification required in any launch market? | Affects onboarding and compliance. | Legal | Before launch |
| OQ-24 | Who owns incident communication and customer notification? | Required for security and payment incidents. | Security and Support | Before launch |
| OQ-25 | Resolved: existing subscribers are grandfathered for at least one billing cycle after a price change. | Protects trust and revenue. | Product and Finance | Resolved |

OQ-06, OQ-08, OQ-22, and OQ-25 are resolved and retained for traceability. The remaining open questions still require a product decision.

---

**Document status:** Ready for engineering estimation and design kickoff after OQ-01, OQ-02, OQ-05, OQ-11, and OQ-21 are resolved.

