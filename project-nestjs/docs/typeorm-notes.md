# TypeORM notes

What this project does with TypeORM, and why. Written at the end of Day 10-11.

## Data Mapper, not Active Record

TypeORM supports two styles:

| Active Record | Data Mapper (used here) |
|---|---|
| The entity saves itself: `user.save()` | A repository saves it: `repo.save(user)` |
| Entity extends `BaseEntity` | Entity is a plain class with decorators |
| Fine for small apps and scripts | Easier to test and keep layers apart |

Entities in `src/**/entities/*.entity.ts` only describe the tables. They have no
query code.

## Layers

```
Controller   HTTP only: route, guards, validation, status codes
   |
Service      Rules and errors: 404, 409, "already reviewed", paging maths
   |
Repository   Queries: the only place that talks to the database
   |
Entity       Table shape (decorators)

Mapper       Entity -> API response object (separate from all of the above)
```

| Piece | File example | Knows about |
|---|---|---|
| Repository | `reviews/reviews.repository.ts`, `products/products.repository.ts`, `stats/stats.repository.ts` | SQL, TypeORM, tables |
| Service | `reviews/reviews.service.ts` | Rules, exceptions, calls repositories |
| Mapper | `reviews/reviews.mapper.ts` | Response shape only |

Why bother:

- A new column on an entity never leaks into a response unless it is added to the
  mapper on purpose (the reviewer's email and password hash cannot leak by accident).
- A query change (new sort, extra join) touches one file.
- A service can be unit tested with a fake repository, with no database.
- Modules share data access by exporting the repository, not by each injecting
  `Repository<Product>`. `ReviewsService` uses `ProductsRepository.exists()`.

Not everything is moved yet: `CartService`, `CategoriesService` and `OrdersService`
still inject TypeORM's `Repository<T>` directly. That is fine; move them when they grow.

## Which query tool to use

| Need | Tool | Example here |
|---|---|---|
| Find / save / count one table | `Repository` methods (`findOneBy`, `existsBy`, `save`) | `ReviewsRepository.existsForUser` |
| Relations, paging | `find` / `findAndCount` with `relations`, `skip`, `take` | `findPageByProduct` |
| Filters built up conditionally | `QueryBuilder` | `ProductsRepository.search` |
| One aggregate query over one table | `QueryBuilder` with `select` / `addSelect` | `ReviewsRepository.ratingStats` |
| Reports with several joins and `GROUP BY` | `dataSource.query()` (raw SQL) | `StatsRepository` |

Rule of thumb: start with repository methods, move to the QueryBuilder when the query
is built piece by piece, and use raw SQL when the report is clearer as SQL.

## Raw SQL rules

1. **Values go in the parameter array, never into the string.**
   `dataSource.query('... WHERE c.slug = ?', [slug])`. Concatenating user input is SQL
   injection. `test/stats.e2e-spec.ts` sends `'; DROP TABLE products; --` as a category
   and shows it is treated as plain text.
2. **Raw SQL uses table names, not class names:** `orders`, `order_items`, `products`,
   `categories`. Column names are the property names (`createdAt`, `unitPriceCents`).
3. **Optional filter in one static query:** `(? IS NULL OR c.slug = ?)` and pass the value
   twice, as `null` when absent. The `?` placeholders are positional, so the array order
   must match the order in the SQL.
4. **Row types are a promise, not a check.** `query<Row>` is not validated at runtime.
   Rename a column and the type will not complain; the tests will.
5. **SQLite numbers:** with better-sqlite3 through TypeORM, `COUNT` and `SUM` come back as
   normal numbers. (Prisma returns `bigint`, which is why the Express project needs a
   normaliser.) The QueryBuilder `getRawOne` can still return strings on other drivers,
   so `ratingStats` converts with `Number()`.

## Indexes

Declared on the entity, so the schema and the migration stay in step:

| Index | Serves |
|---|---|
| `@Unique(['userId', 'productId'])` on `Review` | one review per user and product; also lookups by `userId` |
| `@Index()` on `Review.productId` | reviews of a product, rating summary (the unique index starts with `userId`, so it cannot help here) |
| `@Index(['status', 'createdAt'])` on `Order` | filtering orders by status and date |
| `@Index()` on `OrderItem.orderId` / `productId` | items of an order, orders containing a product |

Indexes speed up point lookups and slow down writes a little. Reports that read most of a
table do not benefit. Measure with `EXPLAIN QUERY PLAN` before adding more; see
`project-express/docs/prisma-vs-raw.md` for a worked example on the same schema.

## Migrations

- `synchronize: true` rewrites the schema from the entities on every start. It is only
  used for the in-memory test database.
- File databases use `synchronize: false` and `migrationsRun: true`, so pending
  migrations run on start.
- The CLI DataSource is `src/database/data-source.ts`. The scripts build first, then run
  the TypeORM CLI against `dist`:

  | Command | Does |
  |---|---|
  | `npm run migration:generate -- src/database/migrations/Name` | diff entities against the DB, write a migration |
  | `npm run migration:run` | apply pending migrations |
  | `npm run migration:revert` | undo the last one |
  | `npm run migration:show` | list applied and pending |

- **Always read a generated migration before committing it.**
- **Check `down()`.** For SQLite, TypeORM rebuilds tables through `temporary_*` copies,
  and the generated `down()` of the initial migration fails
  (`no such table: main.temporary_carts`) because SQLite rewrites foreign keys when a
  table is renamed. The initial migration has a hand-written `down()` that drops the
  tables in dependency order. `test/migrations.e2e-spec.ts` runs up, down and up again.
- An existing `dev.db` built by `synchronize` has no migration history. Delete it and
  re-seed (`npm run db:seed`), or the first migration fails with "table already exists".

## Seeding

`src/seed.ts` is idempotent: it checks with `existsBy` before inserting, so running it
twice does not duplicate admins, products, customers or reviews.
