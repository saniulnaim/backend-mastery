# Auth: Express + Prisma vs NestJS + TypeORM

The same auth system was built twice (Day 12 and Day 13). The URLs, bodies, status codes and
messages are the same; `test/auth-parity.e2e-spec.ts` (Nest) and
`project-express/src/tests/auth-parity.test.ts` replay one shared conversation
(`fixtures/auth-scenario.json`, 36 steps) against each app. This file is about what is
*different* in how it is written.

| Topic | Express + Prisma | NestJS + TypeORM |
|---|---|---|
| Where code lives | `routes/` -> `controllers/` -> `services/` (plain functions) | one `AuthModule`: controller + `AuthService` class + guards |
| Wiring | imports; `getMailer()` / `getGoogleVerifier()` module-level singletons with `set...()` for tests | dependency injection; `Mailer` and `GoogleVerifier` are abstract classes used as tokens |
| Swapping a dependency in tests | `setMailer(new DevMailer())` | `overrideProvider(Mailer).useValue(...)` |
| Validation | Zod `parse()` inside each controller | `@ZodBody()` / `@ZodQuery()` pipes on the parameter |
| "Must be logged in" | `authenticate` middleware | `@UseGuards(JwtAuthGuard)` |
| "Must be verified" | `requireVerified` middleware (reads the DB) | `VerifiedGuard` (reads the DB) |
| Rate limits | `express-rate-limit` middleware per route | `AuthThrottlerGuard` (`@nestjs/throttler`) per route |
| Transactions | `prisma.$transaction(async (tx) => ...)`, pass `tx` along | `dataSource.transaction(async (manager) => ...)`, pass `manager` along |
| "Update only if still unused" (race-safe) | `updateMany({ where: { id, usedAt: null } })`, check `count` | `manager.update(Entity, { id, usedAt: IsNull() }, ...)`, check `affected` |
| Errors | `throw badRequest('...')` (own `HttpError`) | `throw new BadRequestException({ message })` |
| Schema changes | `schema.prisma` -> `prisma migrate dev` (SQL generated) | entities -> generated migration, then **hand-written `down()`** (SQLite trap, see `auth.md`) |
| Tests | vitest + supertest, one shared SQLite file, `deleteMany()` before each test | vitest + supertest, a fresh in-memory database per test (`createTestApp()`) |

## Things that bit us in only one of them

- **Nest:** `new BadRequestException('text')` is turned into `Invalid JSON body` by the global
  filter; the message must be passed as `{ message: '...' }`.
- **Nest + SQLite:** TypeORM's generated `down()` renames tables, which silently rewrites other
  tables' foreign keys, and `DROP TABLE users` can cascade-delete rows. Prisma's migration SQL
  is plain and reviewable, so this did not happen in Express.
- **Express:** no real traps, but more is manual: the mailer and Google verifier are global
  variables, and each route lists its middleware by hand.
- **Nest:** `TypeORM.update({}, ...)` with empty criteria throws; Prisma `updateMany({})` is allowed.

## Which would I pick for auth?

Same result either way. Nest's guards and injection make it easier to see *which routes are
protected* and to replace the mailer or Google in a test. Express/Prisma gave simpler,
more predictable SQL and migrations. For a small API Express is faster to write; once there
are several modules sharing guards and services, Nest pays off.
