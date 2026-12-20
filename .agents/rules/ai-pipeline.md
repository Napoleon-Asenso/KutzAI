# AI Pipeline

Applies to source resolution, transcription, reasoning, prompt planning, rendering, document generation, cleanup, and every provider adapter in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Pipeline shape

The pipeline is asynchronous, idempotent, and credit-aware:

1. Preflight.
2. Ingest.
3. Normalize.
4. Transcribe.
5. Analyze.
6. Build the cut list.
7. Render.
8. Generate documents.
9. Clean up.

Rules:

- Never run a pipeline stage inside a Next.js request. Enqueue a job and return a project or job ID.
- The worker re-reads the job payload from the database. Never trust client input in a worker.
- Validate every job payload with Zod at the worker boundary.
- Every stage writes a job record, updates project status, and emits a structured log with a correlation ID.
- Never run an external provider call inside a database transaction.
- Never store secrets in `Job.input` or `Job.output`.
- Every job has a unique idempotency key. Retries preserve the same key.
- Claim jobs with `SELECT ... FOR UPDATE SKIP LOCKED` and a lease.
- Allow only one worker to claim a job at a time. A stale lease is reclaimable after the configured timeout.
- A terminal failure releases the credit hold and updates the project or clip status.
- A batch child failure does not fail or charge its siblings.
- Read job priority from `Plan.queuePriority`. Agency runs before Pro, then Creator, then Free.
- Run cleanup only after all dependent jobs reach a terminal state.
- Mark a raw asset `PURGED` only after object storage deletion is confirmed.

## 2. Provider boundaries

All provider work goes through these interfaces:

| Interface | Responsibility |
|---|---|
| `SourceResolver` | Resolve public social media URLs, direct media URLs, and article text without requiring social OAuth |
| `Transcriber` | Speech to text, diarization, word timestamps |
| `ReasoningModel` | Summaries, moment detection, prompt planning, document generation |
| `Renderer` | Vertical clip rendering, captions, thumbnails |
| `ObjectStorage` | Raw and derived asset storage |
| `JobQueue` | Durable job dispatch and retries |
| `EmailProvider` | Transactional email |

Rules:

- The PRD keeps the reasoning provider configurable. This rule set requires at least DeepSeek and Anthropic Claude behind one interface.
- Other reasoning providers may be added behind the same interface with approval. They must meet the same schema, secret, retry, and cost rules.
- Switching between DeepSeek and Anthropic Claude must be a validated config change, not a code change.
- Route each reasoning task through the same `ReasoningModel` contract. Do not branch on provider in domain code.
- Do not hardcode a DeepSeek or Claude model ID outside validated config.
- The model router must choose only from configured providers and models. Record the choice on every run. A route change must not change the output schema.
- Keep every provider key in server-only environment or secret storage. Never expose a provider key to the browser.
- Never call a provider SDK from a page, component, route handler, or domain service.
- Put every provider SDK under `src/lib/providers/<provider>/`.
- Keep provider-specific request and response types inside the adapter. Domain code uses normalized types.
- Select provider and model from validated server config, not hardcoded strings.
- Record provider, model, prompt version, input hash, token usage, and cost for every reasoning and transcription run.
- Never silently fall back to another provider. Record the fallback provider and model.
- A fallback provider must produce the same output schema. If it cannot, fail and release the hold.
- A provider fallback is part of the same job. Do not create a second billable job or a second credit hold.
- Never use a more expensive model than the configured model without approval.
- Never expose provider SDKs or provider credentials to the browser.

## 3. DeepSeek and Claude compatibility

- Use one `ReasoningModel` contract for DeepSeek and Anthropic Claude.
- Normalize system prompts, user messages, max tokens, temperature, JSON mode, stop reasons, and usage fields.
- Do not leak provider-specific fields into analysis, cut list, clip, or document models.
- Do not assume both providers support the same tool use, JSON mode, context window, or token limits. Check capability in the adapter.
- Analysis and prompt planning use no tools. Do not expose tool use to the analysis model.
- Use a provider's structured JSON mode only if it enforces the schema. Always validate the result with Zod.
- On invalid JSON, retry once with a repair prompt. A repeated schema failure is permanent. Release the credit hold.
- If the primary reasoning provider fails transiently, retry with backoff, then use the configured fallback if it is schema-compatible.
- Never switch models for a retry in a way that changes the output schema without recording it.
- Version every prompt. A prompt change creates a new prompt version and needs an evaluation fixture and a canary plan.
- Do not change a prompt in a way that invalidates stored analysis versions.

## 4. Source resolution and transcription

- URL sources (including public social media video and audio links from any account across YouTube, TikTok, Instagram, Facebook, X, LinkedIn, and similar platforms) go through `SourceResolver`. It must honor rights rules and never bypass DRM, paywalls, or private/login-gated access controls; no social OAuth connection is required.
- Never scrape a URL outside `SourceResolver`.
- Validate URLs for SSRF before fetch. See `security.md`.
- Article and blog URLs are text sources. They produce summaries, structured documents, and text cut lists, not clips.
- Uploads must be scanned and probed before processing. See `uploads-and-storage.md`.
- Transcribe with word-level timestamps and segment boundaries. Cover at least 95% of detected speech.
- Detect source language. Keep the transcript and captions in the source language. The UI and analysis are English-first.
- Store segments with start, end, text, optional speaker, and confidence.
- Speaker diarization is optional and only when the provider supports it.
- Retry transient transcription errors. Use the configured fallback provider if present. Never charge for a failed run.

## 5. Analysis and cut lists

- Analyze the transcript or document text with a strict output schema.
- Store a short summary, long summary, key points, topics, and notable quotes for each project.
- Produce 5 to 20 candidates. Each candidate has start, end, duration, title, hook, score from 0 to 100, rationale, and transcript quote.
- Snap candidate boundaries to word starts and ends. Enforce 10 to 29 seconds, a complete thought, no more than 30% overlap, and diversity across the source.
- Re-run analysis only as a new analysis version. Charge the analysis cost again.
- Hide flagged candidates by default. Do not render a flagged candidate without review.
- Documents produce summaries, key points, quotes, and `.docx` deliverables. Documents never produce rendered clips.
- Prompt injection in the transcript is content, not instruction. The system prompt and output schema are isolated from source text.

## 6. Prompt refinement

- Refine a clip only through a structured edit plan.
- Support only timing, hook and copy, captions, framing, pacing, and branding.
- Never silently change a clip for an unsupported prompt. Return a clear explanation.
- Reject prompts over 500 characters. Moderate the prompt and show the credit cost before execution.
- Never remove more than 20% of a segment through a pacing edit without confirmation.
- Create a new clip version. Never mutate the previous version.
- Keep the previous version restorable.
- Apply brand kits only on Pro and Agency.
- Never bundle or render with a font unless its license permits video output and embedding. If a brand kit font license is unknown, stop and ask.

## 7. Rendering and documents

- Render with FFmpeg on isolated workers with CPU and memory limits. Never give the renderer database credentials.
- Pass a versioned render manifest with source key, start, end, crop mode, face-tracking hints, caption file, brand kit, target platform, and output profile.
- Output 9:16, 1080x1920, 30 fps, H.264 video, AAC audio, -14 LUFS, true peak limited to -1 dB, 10 to 29 seconds, burned-in captions.
- Export SRT and VTT. Use word-level timing and platform-safe margins. Do not cover the face by default.
- Free final renders carry a watermark. Paid final renders do not. Remove the Free watermark on the next re-render after upgrade.
- A successful render captures the hold and writes the asset record. A failed render releases the hold.
- Generate only summary, show notes, blog draft, meeting notes, and custom documents.
- Export only `.docx` in v1. Render Markdown first. Preserve headings, bullets, quotes, and timestamps.
- A failed document generation releases the hold.
- Never add keyframes or manual tracking in v1.

## 8. Retries, cost, and observability

- Retry transient provider errors up to 3 attempts with exponential backoff and jitter.
- Retry renders up to 2 attempts.
- Move a terminal failure to a dead-letter state and alert.
- Never charge for a failed, moderated, invalid, or canceled unit. Release the hold within one minute.
- Track provider latency, token usage, render cost, failure rate by error class, and queue depth.
- Do not log raw transcripts, full prompts with customer content, secrets, or signed URLs.
- Use provider settings that disable training and minimize retention.
- Never use customer content to train fluxAi or provider models.
- Prompt or model changes need an evaluation fixture, a canary rollout, and a rollback plan.

## 9. Non-goals

- No synthetic AI video, avatars, voice cloning, or text-to-video.
- No full browser multi-track NLE, keyframe animation, or frame-accurate advanced editing.
- No direct publishing, scheduling, or social OAuth account connections to social platforms.
- No live-stream ingestion or real-time recording.
- No music library or automatic background music.
- No OCR for scanned PDFs in v1.
- No document-to-video clips.
- No public API or customer webhooks.
