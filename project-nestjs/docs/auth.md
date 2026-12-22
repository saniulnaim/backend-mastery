# Auth system (NestJS)

Day 13: the same auth system as `project-express/docs/auth.md`, with the same URLs, bodies,
status codes and error messages. Read that file for the design (token lifetimes, rotation
and reuse detection, why logout deletes tokens, enumeration safety). This file covers what
is different in NestJS and tracks which steps are built.

## Status

| Step | What | Status |
|---|---|---|
| 1 | Schema: entities + migration | done |
| 2 | Token helper, `Mailer` provider | done |
| 3 | Refresh tokens: `POST /auth/refresh` | done |
| 4 | `POST /auth/logout`, `/logout-all`, `/change-password` | done |
| 5 | Email verification, `VerifiedGuard` on checkout | done |
| 6 | `POST /auth/forgot-password`, `/reset-password` | done |
| 7 | `POST /auth/google`, rate limits (`@nestjs/throttler`) | done |

## Database (step 1)

```
users                + emailVerifiedAt  datetime, null until verified
                     + googleId         varchar, unique, null unless Google sign-in
                     ~ passwordHash     varchar, now nullable (Google-only accounts)

refresh_tokens       id, userId (FK, cascade, indexed), tokenHash (unique),
                     expiresAt, revokedAt?, createdAt
verification_tokens  id, userId (FK, cascade), type (EMAIL_VERIFY | PASSWORD_RESET),
                     tokenHash (unique), expiresAt, usedAt?, createdAt
                     index (userId, type)
```

Entities: `src/users/entities/user.entity.ts`, `src/auth/entities/refresh-token.entity.ts`,
`src/auth/entities/verification-token.entity.ts`. Migration:
`src/database/migrations/1796719441872-AuthTokens.ts`.

A user with `passwordHash = null` cannot log in with a password: `POST /auth/login` gives the
same 401 as a wrong password.

## The migration, and a TypeORM + SQLite trap

Making `passwordHash` nullable and adding a unique column makes TypeORM rebuild the `users`
table (create a new one, copy, drop, rename). `up()` is the generated one and is safe,
because TypeORM switches foreign keys off before it opens the transaction.

**`down()` is hand-written, for two reasons:**

1. The generated one renames `users` to `temporary_users`. SQLite then rewrites the foreign
   keys of `reviews`, `carts` and `orders` to point at `temporary_users`, which is dropped
   afterwards. (The same bug as in `InitialSchema`.)
2. **TypeORM opens the transaction before calling `down()`, but only switches foreign keys
   off before `up()`.** `PRAGMA foreign_keys` does nothing inside a transaction, so during
   `down()` they are still on. Then `DROP TABLE users` runs an implicit `DELETE`, and
   `ON DELETE CASCADE` silently deletes the user's reviews. The hand-written `down()` ends
   the transaction, switches foreign keys off, rebuilds `users` in its own transaction,
   switches them on, and opens a transaction again for TypeORM to finish with.

Rolling back drops the two token tables. A user without a password gets an empty
`passwordHash` (the old column was `NOT NULL`); no password can match it.

`test/migrations.e2e-spec.ts` covers this with real data: it inserts a user with a review,
cart and order, reverts and re-applies `AuthTokens`, and checks that every row survived, that
`PRAGMA foreign_key_check` is empty, and that the other tables still reference `users`.

## Existing dev database

`dev.db` is updated automatically the next time the app starts (`migrationsRun: true`), or
with `npm run migration:run`. Existing users keep working; they are unverified, with no
Google id.

## Token helper and mailer (step 2)

- `src/auth/tokens.ts`: `generateToken()` (32 random bytes, base64url, plus its SHA-256 hash),
  `hashToken`, `TOKEN_TTL` (refresh 30 d, verify 24 h, reset 1 h), `expiresAt`, `isExpired`.
  Same behaviour as Express; the time is a parameter, so tests need no fake clock.
- `src/mail/mailer.ts`: `Mailer` is an **abstract class**, not an interface. Nest injects by a
  runtime value, and TypeScript interfaces disappear at runtime, so the abstract class is both
  the contract and the injection token. `DevMailer` keeps an in-memory `outbox` and logs the
  message (silent when `NODE_ENV=test`).
- `src/mail/mail.module.ts` binds `Mailer` to `DevMailer`. A real SMTP sender replaces it by
  changing that one line.
- In tests, `app.get(Mailer)` returns the `DevMailer`, and `overrideProvider(Mailer)` swaps it
  (see `test/mail.e2e-spec.ts`).

## Refresh tokens (step 3)

- `POST /auth/register`, `/auth/login` and `/auth/refresh` return `{ user, token, refreshToken }`.
  The access token (`token`) now lives **15 minutes** (`ACCESS_TOKEN_TTL` in `auth-user.ts`,
  used by `JwtModule`); it was 1 hour before.
- `POST /auth/refresh` with `{ refreshToken }`: the old token is marked `revokedAt` and a new
  pair is returned. A token that was already used and shows up again revokes **all** refresh
  tokens of that user (reuse detection). Unknown or reused: 401 `Invalid refresh token`;
  expired: 401 `Refresh token expired`.
- Two parallel requests with the same token: only one wins. The `UPDATE ... WHERE revokedAt IS NULL`
  inside a transaction affects 1 row for the first and 0 for the second.
- Difference from Express: the service uses `DataSource.transaction()` and passes the
  `EntityManager` to the helper, where Prisma passed the `tx` client.

## Logout and change password (step 4)

- `POST /auth/logout` `{ refreshToken }`: no access token needed, always 204. It **deletes** the
  refresh token row (not "revoked"), so a late refresh with it is a plain 401 and does not
  trigger reuse detection for the user's other devices.
- `POST /auth/logout-all` (JWT): deletes all refresh tokens of the user, 204. The current access
  token stays valid until its 15 minutes end.
- `POST /auth/change-password` (JWT) `{ currentPassword, newPassword }`: 204. Wrong current
  password (or a Google-only account) gives **400** `Current password is incorrect`, not 401,
  because a 401 would make clients think the access token expired. Password update and deleting
  all refresh tokens happen in one transaction.
- **Nest trap:** the global `AllExceptionsFilter` turns `new BadRequestException('text')` into
  `Invalid JSON body` (that form carries `error: 'Bad Request'`, which the filter uses to spot
  body-parser errors). Throw `new BadRequestException({ message: '...' })` instead.

## Email verification (step 5)

- `register` sends a verification email (24 h link) through `Mailer`. It is best effort: if the
  mailer throws, the error is logged and registration still succeeds.
- `GET /auth/verify-email?token=...` -> 200 `Email verified`. Unknown, used, expired or
  wrong-type token: the same 400 `Invalid or expired token`. Single use; parallel requests: one wins.
- `POST /auth/send-verification` (JWT) -> 202; 409 `Email already verified`. Older unused links
  are deleted, so only the newest works.
- `GET /auth/me` and the session responses include `emailVerified`.
- `VerifiedGuard` (`src/auth/verified.guard.ts`) is used after `JwtAuthGuard` on `POST /orders`
  only: 403 `Email not verified`. It reads the flag from the database, because a JWT claim
  would be stale for up to 15 minutes. Reading orders and using the cart stay open.
- Tests that need checkout use `registerCustomer()` from `test/helpers.ts`, which marks the
  user verified. `test/auth-verify.e2e-spec.ts` registers through the API instead.

## Forgot and reset password (step 6)

- `POST /auth/forgot-password` `{ email }` -> always 202 `If that email has an account, a reset
  link has been sent`. An unknown address gets the same answer and no email. The token is valid
  1 hour, single use; a new request deletes older unused reset tokens.
- `POST /auth/reset-password` `{ token, newPassword }` -> 204. Unknown, used, expired or
  wrong-type (an email-verify token) gives the same 400 `Invalid or expired token`. Failed
  validation does not use the token up. In one transaction: token marked used (parallel
  requests: one wins), password set, email marked verified, all refresh tokens deleted.
- A Google-only account (no password) can use this to set its first password.
- Known gap (Day 14): an unknown address returns faster than a known one (no token write, no
  mail), so timing can still tell them apart; and a mailer failure on a known address is a 500.

## Google sign-in and rate limits (step 7)

New dependencies: `google-auth-library`, `@nestjs/throttler`.

**`POST /auth/google`** `{ idToken }` works like Express: find by `googleId`, else link an existing
account with the same email (Google has confirmed it), else create a verified, password-less
account. Unverified Google email 401 `Google email is not verified`; bad token 401
`Invalid Google token`; email already linked to another Google id 409; `GOOGLE_CLIENT_ID` unset
503 `Google login is not configured`.
`GoogleVerifier` is an abstract class (like `Mailer`), bound to `RealGoogleVerifier` in
`AuthModule`. Tests swap it with `overrideProvider(GoogleVerifier).useValue(fake)`, so no network
is needed.

**Rate limits:** `AuthThrottlerGuard` (extends `ThrottlerGuard`) is put on `login`, `google`,
`forgot-password` and `reset-password` only, with `@UseGuards`, not globally.
- Window 15 minutes, limit `AUTH_RATE_LIMIT_MAX` (default 10), read on every request
  (`limit` is a function), per IP. Over the limit: 429 `Too many attempts, try again later`
  with a `Retry-After` header.
- The throttler key contains controller + handler + IP, so each route has its own counter.
- Counters are in memory (per app instance): several servers would need a shared storage, such
  as Redis. Each test app starts with empty counters; `vitest.config.e2e.ts` sets the limit to
  10000 so ordinary tests never hit it.
- Difference from Express: Express uses `express-rate-limit` middleware per route; Nest uses a
  guard on the route. Same behaviour, different place in the request pipeline.

New env variables (also in `.env.example`): `APP_URL`, `GOOGLE_CLIENT_ID`, `AUTH_RATE_LIMIT_MAX`.

## Parity with Express (Day 14)

`test/auth-parity.e2e-spec.ts` replays `test/fixtures/auth-scenario.json` (36 steps: register,
verify, refresh and replay, forgot/reset, change password, logout, Google 503, bad JSON, 404).
Express replays an identical copy in `project-express/src/tests/auth-parity.test.ts`. A second
test here fails if the two copies of the file differ. Comparison: `docs/auth-comparison.md`.
