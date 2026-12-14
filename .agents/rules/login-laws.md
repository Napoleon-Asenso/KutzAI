# Login laws

Binding rules for the credential login surface: signup, sign-in, password reset, sessions, CSRF, and logout. Read `AGENTS.md` and `security.md` first. If a rule here conflicts with either, stop and ask.

These laws apply to the email + password credential flow currently implemented in this repo.

## 1. Server side decides everything

- Resolve the user, session, workspace, role, plan, credit balance, and throttle state on the server from the session and database.
- Never trust a client-supplied user ID, workspace ID, role, email, or auth state for a security decision.
- Client validation is UX only. Re-validate every input with Zod in the server action or route handler.
- Reject before doing work when the request fails CSRF, validation, or throttle checks.

## 2. Vague failure messages always win

- Login returns the same message and stable code for unknown email, wrong password, missing password hash, and no active workspace: `Invalid email or password.`
- Signup returns the same "unavailable" response for an existing email and a throttled signup.
- Password reset always reports success for request, whether or not the account exists or the request was throttled.
- Do not add field errors or error codes that reveal whether an account exists.
- Keep verification timing-safe: verify a dummy password hash when the account is unknown.
- Log correlation IDs and hashed key prefixes only. Never log raw emails, passwords, tokens, or session values.

## 3. Every failure costs one email key and one IP key

- Every failed credential check charges one `*_EMAIL` throttle key and one `*_IP` throttle key in the same request.
- Login failures charge `LOGIN_EMAIL` and `LOGIN_IP`.
- Signup failures for an unavailable email charge `SIGNUP_EMAIL` and `SIGNUP_IP`.
- Password reset request failures charge `PASSWORD_RESET_EMAIL` and `PASSWORD_RESET_IP`.
- Password reset token failures charge `PASSWORD_RESET_IP`, plus `PASSWORD_RESET_EMAIL` when the token resolves to an account.
- A request that is already blocked is rejected without extending the block.
- A successful login clears only the email key. The IP key stays spent so one valid account cannot reset a shared-IP budget.
- A successful password reset clears the email lockouts for that account but not the IP budget.
- Keys are HMAC-SHA-256 hashes. Never store raw emails or IPs in `AuthThrottle`.

## 4. Rotate the CSRF token before and after login

- Middleware issues a fresh CSRF token on every full document load of a credential entry page: `/login`, which serves the sign-in, sign-up, and password-reset modes. The legacy `/login/forgot-password` and `/login/reset-password` routes redirect to `/login`.
- Do not rotate on RSC navigations or link prefetches. They must not invalidate a form that is already open in another tab.
- Rotate the token again after every successful signup, login, password reset, and logout.
- Never reuse a pre-auth session. Every successful credential login revokes the current session and creates a new session row and token.
- Validate the CSRF token against the cookie in constant time. Reject on mismatch.

## 5. Logout is always server-side

- Logout is a POST server action.
- Revoke the `Session` row in the database, then clear the session and workspace cookies.
- Revoke even when the CSRF token is stale, so a browser can never be left half-authenticated.
- Rotate the CSRF token after logout.
- Never implement logout by only deleting a client cookie.

## 6. Sessions age and die on their own

- Idle lifetime is 7 days. Absolute lifetime is 30 days.
- Activity may extend the idle expiry, but never past the absolute deadline.
- The session cookie expires at the absolute deadline.
- On read, reject and delete a session that is idle-expired, absolute-expired, or no longer has an active workspace membership.
- On session creation, delete rows whose idle expiry has passed or whose absolute age has passed.
- Refresh activity timestamps at most every 5 minutes.
- Password reset and logout revoke server-side session rows, not only cookies.

## 7. Credential sessions are distinct

- Every successful signup or sign-in creates a new `Session` row with a new random token. Never promote, reuse, or reattach a pre-login session identifier.
- `Session.sessionToken` is unique. The signed cookie carries the token; the server resolves the session from the database on every request.
- A password reset revokes every session for that user in the same transaction that changes the password.
- A session that loses its last active workspace membership is deleted.

## 8. Password reset is part of login security

- Reset request responses never reveal whether an account exists.
- Reset tokens are 32 random bytes, stored only as a hash, single use, and expire after 30 minutes.
- Issuing a new token deletes older unused tokens for that user.
- Consuming a token, changing the password, deleting the remaining tokens, and revoking all sessions happen in one transaction.
- A reset proves control of the inbox but must not mark `User.emailVerified`.
- Rotation and failure handling follow laws 2, 3, and 4.
- The reset page must not query token validity on GET. Validate only on submit.
- Never log the reset token or the reset URL.

## Implementation

- `src/middleware.ts` and `src/lib/security/csrf-token.ts`: pre-login CSRF rotation.
- `src/lib/security/csrf.ts`: constant-time CSRF validation and post-auth rotation.
- `src/server/actions/auth.ts`: server-side actions, validation, rate limits, rotation.
- `src/server/services/auth-service.ts`: login, signup, generic failures, new session per login.
- `src/server/services/auth-throttle-service.ts`: email and IP costs.
- `src/lib/auth/session.ts` and `src/lib/auth/session-policy.ts`: session aging, refresh clamp, revocation.
- `src/server/services/password-reset-service.ts` and `password-reset-store.ts`: reset request, token claim, session revocation.
- `tests/integration/auth-security.test.ts`, `tests/unit/session-policy.test.ts`, and `tests/unit/csrf-token.test.ts`: coverage for the laws above.
