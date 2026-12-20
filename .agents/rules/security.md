# Security

Applies to auth, authorization, data access, secrets, input handling, and every server boundary in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Authorization

- Every read and write of tenant-owned data includes `workspaceId` in the query.
- Every server action and route handler that reads or mutates workspace-owned data calls `requireWorkspaceRole`.
- Invite acceptance uses its signed token. Webhooks use signature verification. Admin routes use separate admin authentication.
- Never trust a client-supplied workspace ID, user ID, role, plan, price, or credit balance.
- Return 403 for unauthorized actions. Make cross-workspace access fail closed.
- Enforce the role matrix in `AGENTS.md` on the server. Do not rely on hidden UI.
- Viewer is read-only. Editor can create, edit, render, and export. Admin cannot change the plan or payment method. Only the Owner can change billing or transfer ownership.
- Never impersonate a customer.
- Keep the admin surface separate, with MFA and an allowlist.

## 2. Auth and sessions

- Use Auth.js with email magic link and Google OAuth only.
- Never add password login, SSO, or another identity provider without approval.
- Use HTTP-only, secure, same-site session cookies.
- Make sessions expire and be revocable. Make magic links short-lived and single use.
- Login, CSRF, logout, session, and password-reset hardening follows `login-laws.md`.
- Require CSRF protection on cookie-authenticated mutations.
- Rate limit signup, login, project creation, prompt refinement, renders, downloads, and checkout. Use stricter limits for Free.
- Require an age attestation at signup. Store the attestation timestamp and user ID.

## 3. Secrets and data

- Keep secrets server only. Never expose a secret through `NEXT_PUBLIC_*`.
- Never commit secrets, tokens, cookies, signed URLs, or payment credentials.
- Redact authorization headers, cookies, tokens, signed URLs, and payment credentials from logs and analytics.
- Never send raw transcript text, full URLs with tokens, payment credentials, or personal data beyond IDs to analytics.
- Encrypt data in transit and at rest. Use TLS 1.2 or newer.
- Never return a full Prisma record to the client. Select fields and map to a DTO.
- Never cache one workspace's data for another workspace.
- Never display secrets or full payment credentials in the admin surface.
- Never store secrets in `Job.input` or `Job.output`.
- Keep the lockfile committed. Run the dependency audit before finishing. Do not add a dependency with a known critical vulnerability.

## 4. Input and SSRF

- Validate every URL for scheme, host, redirects, and resolved IP address.
- Block private, loopback, link-local, and metadata-service addresses.
- Pin the resolved address for the fetch and revalidate after redirects.
- Never fetch a URL outside `SourceResolver`.
- Never fetch a URL that bypasses DRM, a paywall, or private/login-gated access controls. Public social media video and audio links from any account are permitted through `SourceResolver` without requiring social OAuth.
- Require and record the rights attestation with a timestamp and user ID before processing starts.
- Never use raw SQL outside reviewed migration DDL, the reviewed queue claim query, or a case Prisma cannot express. Parameterize values and get the query reviewed.
- Never use `eval`, dynamic code execution, or unsanitized `dangerouslySetInnerHTML`.
- Validate every external input with Zod at the boundary.
- Never trust MIME type from the client. Verify checksum, MIME, size, and duration after upload. See `uploads-and-storage.md`.
- Never trust a file extension, a client object key, or a client bucket name.

## 5. Content and AI safety

- Treat transcripts and documents as untrusted input to the model. Use a fixed system prompt, strict output schema, delimited source text, and no tools for the analysis model. See `ai-pipeline.md`.
- Moderate source content and generated outputs before rendering. Blocked content must stop processing, show a policy reason, and consume no credits.
- Block illegal content, non-consensual intimate imagery, hateful or harassing content, and content the user has no rights to process.
- Provide a takedown and appeal path for rights and policy reports. Log, review, and act on reports.
- Use provider settings that disable training and minimize retention. Never use customer content to train fluxAi or provider models.
- Never expose provider SDKs or provider credentials to the browser.

## 6. Payments

- Verify Flutterwave `verif-hash` in constant time. Re-query the transaction API before granting entitlement. See `money-and-billing.md`.
- Never store card data. Store only provider references and subscription state.
- Never grant plan access before a verified payment.
- Never process a payment webhook without signature verification and duplicate protection.

## 7. Audit and errors

- Audit billing changes, role changes, invites, removals, deletions, credit adjustments, exports, and admin actions.
- Record actor, target, before state, after state, reason, and timestamp.
- Keep admin audit records for at least one year.
- Give support audited read access to users, workspaces, subscriptions, credit ledgers, projects, jobs, and payments.
- User-facing errors carry a stable code, a plain message, and a next action. Never leak a stack trace, SQL error, provider payload, secret, or signed URL.
- Add security tests for cross-workspace access, SSRF, upload abuse, prompt injection, rate limits, and webhook replay.
- Never disable a security check to make a test or build pass.
- Never weaken validation, moderation, authorization, or credit checks to meet a latency target.
