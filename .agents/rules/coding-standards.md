# Coding Standards

Applies to all TypeScript, React, and Next.js code in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below passes one test: if the agent breaks it and the feature still runs, the task failed.

## 1. Type safety

- Enable `strict: true`. Never disable strict checks.
- Never use `any`. Use `unknown` and narrow it with Zod or a type guard.
- Never use `@ts-ignore` or `@ts-expect-error` unless a library bug makes it unavoidable. Add a comment, get approval, and report it.
- Avoid non-null assertions. If an invariant proves a value is present, comment the proof.
- Use exhaustive switches for enums and unions. End them with a `never` check.
- Infer types from Zod schemas and Prisma models. Do not duplicate a type by hand.

## 2. Boundaries

- Validate every external input with Zod: request bodies, route params, search params, webhook payloads, provider responses, job payloads, and environment variables.
- Read server environment variables through one validated server config module. Do not read server `process.env` across the codebase. If a public build-time value is required, expose it through a named `NEXT_PUBLIC_*` variable and confirm it contains no secret.
- Mark server-only modules with `import "server-only"`.
- Never import Prisma, provider SDKs, or server secrets into a client component.
- Never trust client-supplied workspace IDs, user IDs, roles, plans, prices, or credit balances.
- Return typed action and service results: `{ ok: true, data }` or `{ ok: false, error }`.
- Give every user-facing error a stable code, a plain message, and a next action.
- Never return a stack trace, SQL error, provider payload, secret, or signed URL.

## 3. Next.js and React

- Use React Server Components by default.
- Add `"use client"` only at the smallest interactive leaf. Never put it on a layout or a whole route.
- Do not fetch initial page data in `useEffect` when a Server Component can fetch it.
- Use Server Actions for form mutations. Use Route Handlers for webhooks, API endpoints, and signed downloads.
- Keep Route Handlers thin: authorize, validate, call a service, return a typed response.
- Keep business rules in `src/server/services` or pure functions in `src/lib`. Do not put them in components, route handlers, or Prisma calls.
- Never run FFmpeg, transcription, LLM analysis, document generation, or a large file transfer in a Next.js request.
- Use the Node.js runtime for Route Handlers that use Prisma, payment verification, or other server-only SDKs. Never use Edge for those handlers.
- Never add a cache that can serve one workspace's data to another.
- Use semantic HTML, labels, keyboard focus, and readable contrast for every interactive view.

## 4. Async and errors

- Await or return every promise. Never leave a floating promise.
- Never swallow an error with an empty catch block.
- Catch only where you can recover, add context, or map the error to the shared error shape.
- Use the shared structured logger with a correlation ID. Do not use `console.log` in production paths.
- Never log secrets, cookies, tokens, signed URLs, raw transcripts, or payment credentials.
- Make retries idempotent. Do not retry a mutation that can duplicate a charge, job, credit, or payment.
- Keep job and provider retries inside the worker and the job state machine. Do not hide retries inside a request.

## 5. Code quality

- Use the formatter and linter configured in the repo. Run the scripts defined in `package.json`. If none exist, stop and ask before adding a new toolchain.
- Do not disable a rule to make a change pass.
- Do not reformat unrelated code. Keep diffs focused.
- Do not leave dead code, commented-out code, or placeholder TODOs in a completed path. If a stub is required, mark it `BLOCKED` and report it.
- Do not build a speculative abstraction. The provider interfaces in `AGENTS.md` are required. Everything else needs a second real use case.
- Write comments for why, not what. Keep them short.
- Keep one responsibility per module. Split a file when it mixes UI, data access, and domain rules.
- Do not add a dependency, UI library, state manager, or test framework without approval. Keep the lockfile committed.
- Add tests for credit math, entitlement rules, cut-list validation, prompt planning, retention, webhook verification, authorization, and failure paths.
- Never delete or skip a failing test to make a build pass.
