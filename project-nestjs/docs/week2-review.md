# Week 2 review

Fill this in at the end of the week (Day 8-14). Short answers are fine.

## What I built
- Day 8-9: Express + Prisma (reviews, indexes, stats, raw SQL)
- Day 10-11: NestJS + TypeORM (entities, repositories, migrations, reviews, stats)
- Day 12-14: auth system in both (refresh tokens, verification, reset, Google, rate limits, parity tests)

## Numbers
| | Express | NestJS |
|---|---|---|
| Tests | 126 | 190 |
| Auth routes | 12 | 12 |
| Migrations | 5 | 2 |

(Update the numbers from the last test run.)

## What I understand well now
-
-

## What is still unclear
-
-

## Traps I hit (and the fix)
- TypeORM + SQLite migration `down()` (renames, cascades): hand-written `down()`.
- Nest filter turns `BadRequestException('text')` into "Invalid JSON body": pass an object.
- Logout must delete the refresh token, not revoke it, or a late refresh looks like token theft.
- Flaky `Worker exited unexpectedly` on Windows + Node 24 (not solved).

## Known gaps (accepted, demo project)
- Login/forgot-password answer faster for unknown emails (timing).
- A mailer failure on forgot-password gives 500.
- Rate-limit counters are in memory (one server only).

## Week 3 questions
-
