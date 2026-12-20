---
name: manage-media-storage-lifecycle
description: Manages fluxAi presigned uploads, private object storage, signed downloads, raw media purge, plan-based retention, and media cleanup. Use when changing upload flows, storage buckets, media probes, malware scans, signed URLs, retention sweeps, project deletion, or clip and document lifecycle behavior.
compatibility: Designed for Antigravity with Next.js App Router, TypeScript, Prisma, PostgreSQL, S3-compatible storage, and FFmpeg workers.
metadata:
  version: "1.0"
  owner: fluxAi
---

# Manage Media Storage Lifecycle

## Read first

- `AGENTS.md` sections 3.5, 3.6, and 4.1.
- `docs/fluxAi-PRD.md` sections 5.3, 5.7, and 7.6, and FR-023 through FR-031 and FR-090 through FR-095.
- `.agents/rules/uploads-and-storage.md`
- `.agents/rules/security.md`
- `.agents/rules/money-and-billing.md`

If these sources conflict, stop and ask. Do not invent a retention period or a storage provider.

## Workflow

1. Classify the asset as raw media, audio, transcript, render, document, or brand asset.
2. Validate the source format, plan limits, duration, size, and rights attestation.
3. Create a short-lived presigned upload scoped to the workspace and project.
4. Verify checksum, MIME type, size, and duration after upload.
5. Scan the file and probe codecs before processing.
6. Store the working source and derived assets in private storage.
7. Enqueue processing only after validation passes.
8. Purge raw source media on the raw clock.
9. Retain derived media by plan.
10. Serve downloads through short-lived signed URLs.
11. Run the retention sweeper and audit downloads.

## Hard rules

- ALWAYS use short-lived presigned PUT uploads directly to private object storage.
- ALWAYS scope every upload to a workspace and project.
- ALWAYS verify checksum, MIME type, size, and duration after upload.
- ALWAYS run malware scanning before processing.
- ALWAYS reject executables, MIME mismatches, zero-byte files, unsupported codecs, and duration overruns.
- ALWAYS keep every bucket private.
- ALWAYS use signed GET URLs with a 15-minute default.
- ALWAYS use signed CDN URLs for playback and thumbnails.
- ALWAYS keep raw media, audio, transcripts, renders, documents, and brand assets in separate private buckets or prefixes.
- ALWAYS purge raw source media within 1 hour of the last dependent job.
- ALWAYS enforce the 24-hour hard maximum for raw media.
- ALWAYS mark a raw asset `PURGED` only after object storage deletion is confirmed.
- ALWAYS run a daily sweeper for failed purges and raw assets older than 24 hours.
- ALWAYS expire derived media at 7, 30, 90, or 365 days by plan.
- ALWAYS keep the `WORKING_SOURCE` asset needed for prompt refinements and re-renders for the plan media retention period.
- ALWAYS purge the raw upload and any downloaded source copy on the raw clock.
- ALWAYS require a fresh import when the `WORKING_SOURCE` expires.
- ALWAYS keep project metadata, transcript text, summaries, and cut lists until the user deletes the project.
- ALWAYS show expired media as expired.
- ALWAYS hide a deleted project immediately and purge its data within 24 hours.
- ALWAYS revoke account access immediately and purge data within 30 days, except billing and tax records required by law.
- ALWAYS record downloads in the audit log.
- NEVER proxy a large upload through the Next.js server.
- NEVER trust a file extension, client MIME type, client object key, or client bucket name.
- NEVER use local disk as durable media storage.
- NEVER process a file before the scan and probe pass.
- NEVER create a credit hold before validation passes.
- NEVER expose a public bucket URL.
- NEVER expose object keys to the client.
- NEVER log signed URLs.
- NEVER create a permanent download URL.
- NEVER delete transcripts or cut lists because derived media expired.
- NEVER leave an orphan asset without a workspace, project, or retention record.
- NEVER store secrets in object metadata or file names.
- NEVER fetch a URL outside `SourceResolver`.
- NEVER bypass DRM, a paywall, or private/login-gated access controls. Public social media video/audio links from any account are permitted through `SourceResolver` without requiring social OAuth.
- NEVER add synthetic AI video, avatars, voice cloning, or text-to-video.
- NEVER add a full browser multi-track NLE.

## Latency target

- Use the PRD target: a 30-second clip renders at p95 under 3 minutes, and a batch of 10 renders at p95 under 15 minutes.
- The 30-second render target in the task brief is not in the PRD. Do not encode it unless the product owner updates `docs/fluxAi-PRD.md` and `AGENTS.md`.
- Do not meet a latency target by skipping validation, malware scanning, retention, or authorization.

## Stop conditions

- Stop if the storage provider is not S3-compatible.
- Stop if an upload cannot be scoped to a workspace and project.
- Stop if a purge cannot be confirmed.
- Stop if a retention period is missing from the plan.
- Stop if a task asks for a public bucket or a permanent URL.
- Stop if a task asks to keep raw media past 24 hours.

## Done when

- Uploads are presigned, scoped, scanned, and probed.
- Raw media is purged within 24 hours.
- Derived media follows the plan retention period.
- Transcripts and cut lists survive media expiry.
- Downloads use signed URLs and are audited.
- The final report lists the retention tests and the purge evidence.
