# Auth system

Day 12-14 (Project #2). This file is the design. It is filled in step by step; the
status column shows what is built.

## Tokens

| Token | Lives | Stored | Used for |
|---|---|---|---|
| Access token (JWT) | 15 minutes | nowhere (stateless) | `Authorization: Bearer <jwt>` on every request |
| Refresh token | 30 days | **SHA-256 hash** in `RefreshToken` | get a new access token without logging in again |
| Email-verify token | 24 hours | hash in `VerificationToken` (`EMAIL_VERIFY`) | prove the user owns the email |
| Password-reset token | 1 hour | hash in `VerificationToken` (`PASSWORD_RESET`) | set a new password |

Why store hashes: if the database leaks, hashed tokens cannot be used. The real token only
exists in the email or in the client. Refresh, verify and reset tokens are random
(32 bytes), single use, and expire.

Refresh tokens **rotate**: each use revokes the old token and issues a new one. If an
already-used token is presented again, someone copied it, so all of that user's refresh
tokens are revoked.

## Database (this step)

```
User               + emailVerifiedAt  DateTime?   null until the email is verified
                   + googleId         String?     unique, set for Google sign-in
                   ~ passwordHash     String?     null for Google-only accounts

RefreshToken       id, userId, tokenHash (unique), expiresAt, revokedAt?, createdAt
VerificationToken  id, userId, type (EMAIL_VERIFY | PASSWORD_RESET),
                   tokenHash (unique), expiresAt, usedAt?, createdAt
```

Both token tables cascade-delete with the user. Migration: `20261207105750_auth_tokens`.

A user with `passwordHash = null` can never log in with a password (`POST /auth/login`
returns the same 401 as a wrong password).

## Endpoints

`-` public, `U` logged in. Existing endpoints are marked done.

| Method | Path | Auth | Body / query | Success | Status |
|---|---|---|---|---|---|
| POST | `/auth/register` | - | `{ email, password, name }` | 201 `{ user, token, refreshToken }` | done |
| POST | `/auth/login` | - | `{ email, password }` | 200 `{ user, token, refreshToken }` | done |
| GET | `/auth/me` | U | - | 200 `user` | done |
| POST | `/auth/refresh` | - | `{ refreshToken }` | 200 `{ user, token, refreshToken }` | done |
| POST | `/auth/logout` | - | `{ refreshToken }` | 204 | done |
| POST | `/auth/logout-all` | U | - | 204 | done |
| POST | `/auth/change-password` | U | `{ currentPassword, newPassword }` | 204 | done |
| POST | `/auth/send-verification` | U | - | 202 | done |
| GET | `/auth/verify-email` | - | `?token=` | 200 | done |
| POST | `/auth/forgot-password` | - | `{ email }` | 202, always | done |
| POST | `/auth/reset-password` | - | `{ token, newPassword }` | 204 | done |
| POST | `/auth/google` | - | `{ idToken }` | 200 `{ user, token, refreshToken }` | done |

Errors keep the project format: 400 validation, 401 bad or expired credentials/token,
403 wrong role or unverified email, 409 conflict, 429 too many attempts.

## Rules

1. **Never reveal whether an email exists.** `forgot-password` answers 202 for known and
   unknown addresses alike. Login says only "Invalid email or password".
2. **Changing or resetting a password deletes all refresh tokens**, so a stolen session
   stops working.
3. **Email is a dev outbox.** Messages go through a `Mailer` interface. The dev
   implementation logs them and keeps them in memory so tests can read the token. A real
   SMTP sender can replace it without touching the auth code.
4. **Google sign-in** takes a Google ID token from the client and verifies it on the
   server. A user is matched by `googleId`, then by a verified email, otherwise created.
   Tests replace the verifier with a fake, so nothing calls Google.
5. **Roles** stay `CUSTOMER` / `ADMIN`. Role checks happen after authentication.
6. **Rate limits** on login, forgot-password and reset-password (step 7).

## Known gaps, to fix on Day 14

- `POST /auth/login` skips the bcrypt comparison for an unknown email, so it answers
  faster than for a wrong password. That timing difference lets an attacker list emails.

## Logout versus rotation

- **Logout, logout-all and change-password delete** refresh tokens. A deleted token that
  shows up again is just unknown: plain 401, nothing else happens.
- **Rotation marks the old token revoked** (it keeps the row). Only a *rotated* token that
  comes back is treated as stolen, and then all of the user's tokens are revoked.
- Why: otherwise a late refresh request from a device that just logged out would sign the
  user out on every device.
- A wrong `currentPassword` returns **400**, not 401. A 401 tells clients "your access
  token expired" and sends them into a refresh loop.

## Email verification

- Registering sends a verification email (best effort: if the mailer fails, registration
  still succeeds). `POST /auth/send-verification` sends a new one; only the newest link
  works, older unused ones are deleted.
- `GET /auth/verify-email?token=` marks the user verified. Unknown, used, expired and
  wrong-type tokens all give the same `400 Invalid or expired token`.
- `/auth/me` and the login/register responses include `emailVerified`.
- `requireVerified` (middleware) reads the flag from the database, because the JWT would
  hold a stale value for up to 15 minutes. It is applied to `POST /orders` only (403
  `Email not verified`). Browsing, the cart and reading orders stay open.
- Seeded users are created already verified. Users created before this step are
  unverified and must verify before checkout.
- `APP_URL` (default `http://localhost:3000`) is the base of the link in the email.

## Password reset

- `POST /auth/forgot-password` always answers 202 with the same message. For an unknown
  address nothing is sent and nothing is stored.
- The email carries the reset token itself (there is no web page in this API to open).
  A front end would put it in a link. It is valid for 1 hour, works once, and only the
  newest token works.
- `POST /auth/reset-password` sets the new password, deletes **all** refresh tokens, and
  marks the email verified (opening the email proves ownership).
- A Google-only account can use this flow to set its first password.
- Known gap (Day 14): for an unknown address the server skips the database write and the
  mail send, so it answers a little faster. Sending mail in the background would close it.

## Google sign-in

- The client gets a Google ID token (with Google's sign-in button/SDK) and sends it to
  `POST /auth/google`. The server checks signature, expiry and that the token was issued
  for **our** client id (`GOOGLE_CLIENT_ID`), using `google-auth-library`. Without
  `GOOGLE_CLIENT_ID` the endpoint answers 503.
- Lookup order: by `googleId`, then by email (link the existing account), otherwise create
  a new one (verified, no password).
- Google must say the email is verified (`email_verified`), otherwise 401. Without that
  check anyone could claim an address they do not own and take over its account.
- An email already linked to a *different* Google id gives 409; the account is not taken over.
- The response is the same as login: `{ user, token, refreshToken }`.
- Tests replace the verifier (`setGoogleVerifier`), so nothing calls Google.

## Rate limits

`login`, `google`, `forgot-password` and `reset-password`: 10 requests per 15 minutes per IP,
then `429 Too many attempts, try again later` with a `Retry-After` header. Each route has its
own counter. Set `AUTH_RATE_LIMIT_MAX` to change the limit (tests use 10000).

The counters are in memory, so they reset on restart and are not shared between several
server instances. Behind a proxy or load balancer, set Express `trust proxy` so the
client's IP is used, not the proxy's. Use a shared store (Redis) for multiple instances.

## Environment variables

| Variable | Used for | Default |
|---|---|---|
| `JWT_SECRET` | signing access tokens | required |
| `APP_URL` | base of the email verification link | `http://localhost:3000` |
| `GOOGLE_CLIENT_ID` | accepting Google ID tokens | unset: `/auth/google` answers 503 |
| `AUTH_RATE_LIMIT_MAX` | requests per 15 min on limited routes | 10 |

## Parity with NestJS (Day 14)

`src/tests/auth-parity.test.ts` replays `src/tests/fixtures/auth-scenario.json`, the same
36-step conversation the NestJS project replays. Keep the two copies identical (the NestJS
parity test fails if they differ). Comparison: `project-nestjs/docs/auth-comparison.md`.
