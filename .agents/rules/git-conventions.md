# Git Conventions

Applies to every branch, commit, and pull request in fluxAi.

Read `AGENTS.md` and `docs/fluxAi-PRD.md` before using this file. If a rule here conflicts with either, stop and ask.

Every rule below protects reviewability, history, or release safety. A task is not done until the change is safe to merge.

## 1. Branches

- Branch from the current `main`.
- Use `feat/<slug>`, `fix/<slug>`, `refactor/<slug>`, `docs/<slug>`, `test/<slug>`, or `chore/<slug>`.
- Keep one branch focused on one PRD requirement or one tightly related group.
- Never commit directly to `main`.
- Never force-push `main` or a shared branch.
- Rebase only your own branch before review. Never rewrite a branch another person is using.

## 2. Commits

- Use Conventional Commits: `type(scope): summary`.
- Use `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, or `build`.
- Keep the summary short, specific, and in the imperative mood.
- Put the PRD requirement IDs in the commit body, for example `Refs: FR-012, FR-142`.
- Keep one logical change per commit. Do not mix formatting, renames, and behavior.
- Stage explicit paths. Do not use `git add .` when secrets, generated files, or unrelated changes may be present.
- Never commit `.env` files, secrets, credentials, customer data, raw media, `node_modules`, build output, or local logs.
- Commit lockfile changes only with the dependency change that caused them.
- Never edit a migration that has already been merged. Add a new migration.
- If a secret is committed, rotate it immediately and report the incident. Do not try to hide it with a new commit.

## 3. Pull requests

- Every pull request gets a preview environment.
- The PR body must include the PRD requirement IDs, a short change summary, test evidence, and any migration or rollback note.
- UI changes need before and after screenshots at mobile, tablet, and web widths.
- Billing, auth, upload, retention, and AI provider changes need a risk note and a rollback plan.
- Do not merge with failing typecheck, lint, tests, build, Prisma validation, or migration checks.
- Do not merge a PR that changes unrelated files.
- Require review before merging to `main`.
- Use the repository's existing merge strategy. Do not change it in a feature task.

## 4. Generated files

- `dist/tokens/*` is generated from `token.css` by `build-tokens.js`. Do not edit it by hand.
- If tokens change, run `node build-tokens.js` and commit the generated output with the source change.
- Do not commit generated build output, coverage, or local media fixtures.
- Keep the lockfile committed.
