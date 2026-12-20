# Uploads and Storage

Applies to URL ingestion, file uploads, object storage, media retention, and downloads in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Supported inputs and limits

- Accept video as MP4, MOV, or WebM.
- Accept audio as MP3, WAV, M4A, or AAC.
- Accept documents as PDF with a text layer, DOCX, TXT, or MD.
- Reject scanned or encrypted PDFs with a clear remediation message. Do not add OCR.
- Reject documents over 100 pages or 50,000 words.
- Enforce source duration and upload size by plan:
  - Free: 60 minutes, 2 GB.
  - Creator: 180 minutes, 5 GB.
  - Pro: 240 minutes, 5 GB.
  - Agency: 480 minutes, 10 GB.
- URL inputs include public social media video and audio links from any account (YouTube watch pages/Shorts, TikTok, Instagram Reels/posts, Facebook Watch/videos, X, LinkedIn, etc.), direct MP4, MOV, MP3, WAV, and M4A links, podcast pages and RSS enclosures, and article and blog URLs, all resolved through `SourceResolver` without requiring a user social OAuth connection.
- Article and blog URLs are text sources. They produce summaries, structured documents, and text cut lists. They never produce rendered clips.
- Require a rights attestation with a timestamp and user ID before processing starts.
- Reject invalid, unsupported, zero-byte, oversized, or duration-overrun sources before creating a credit hold.

## 2. Upload path

- Use short-lived presigned PUT uploads directly to private object storage.
- Never proxy a large upload through the Next.js server.
- Scope every upload to a workspace and project. Verify the scope on finalize.
- Set content type, size limit, and expiry on the presigned upload.
- Verify checksum, MIME type, size, and duration after upload.
- Run malware scanning before processing. Reject executables and MIME mismatches.
- Never trust a file extension, a client MIME type, a client object key, or a client bucket name.
- Never use local disk as durable media storage.
- Never process a file before the scan and probe pass.
- Never create a credit hold before validation passes.

## 3. Buckets and access

- Use separate private buckets or prefixes for raw media, audio, transcripts, renders, documents, and brand assets.
- Keep every bucket private. Never expose a public bucket URL.
- Use signed GET URLs with a 15-minute default for downloads.
- Use signed CDN URLs for playback and thumbnails. Restrict origin access.
- Never expose object keys to the client.
- Never log signed URLs.
- Encrypt data at rest. Use TLS in transit.
- Keep brand logos and brand assets private.

## 4. Retention and deletion

- Purge raw source media within 1 hour of the last dependent job. Never later than 24 hours after upload or ingestion.
- Mark a raw asset `PURGED` only after object storage deletion is confirmed.
- Run a daily sweeper for failed purges and raw assets older than 24 hours. Alert when any raw asset exceeds 24 hours.
- Expire derived media at 7, 30, 90, or 365 days by plan.
- Keep the `WORKING_SOURCE` asset needed for prompt refinements and re-renders for the plan media retention period.
- Purge the raw upload and any downloaded source copy on the raw clock.
- When the `WORKING_SOURCE` expires, require a fresh import before a re-render.
- Keep project metadata, transcript text, summaries, and cut lists until the user deletes the project.
- Show expired media as expired.
- Never delete transcripts or cut lists just because derived media expired.
- Manual project deletion hides the project immediately and purges data within 24 hours. Confirm object storage deletion.
- Account deletion revokes access immediately and purges data within 30 days, except billing and tax records required by law.
- Never leave an orphan asset without a workspace, project, or retention record.

## 5. Downloads

- Offer MP4, SRT, VTT, and a thumbnail JPG.
- Use short-lived signed URLs for every download.
- Record each download in the audit log.
- Never expose a direct public object URL.
- Never create a permanent download URL.
- Never return a signed URL in a log, error message, or analytics event.

## 6. Security boundaries

- Validate every URL before fetch. Block private, loopback, link-local, and metadata-service addresses. Revalidate after redirects. See `security.md`.
- Fetch URLs only through `SourceResolver`.
- Never fetch a URL that bypasses DRM, a paywall, or private/login-gated access controls. Public social media links from any account are permitted when publicly accessible without bypassing login walls.
- Never trust a client-supplied storage key, bucket, or prefix.
- Never store secrets in object metadata or file names.

## 7. Tests

- Test expired and tampered signed URLs.
- Test a cross-workspace object key request.
- Test a MIME mismatch, executable upload, zero-byte file, and oversized file.
- Test a source that exceeds the plan duration.
- Test raw purge at the 1-hour target and the 24-hour hard maximum.
- Test derived media expiry at 7, 30, 90, and 365 days.
- Test that a project delete removes storage objects and leaves no orphan asset.
- Never disable an upload, scan, signed URL, or retention check to make a test pass.
