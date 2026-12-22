# Prisma client vs raw SQL

Both are used in this project. Prisma for everyday CRUD, raw SQL for reports.

## When to use which

| Use the Prisma client when... | Use raw SQL (`queryRaw`) when... |
|---|---|
| Plain CRUD: create, read, update, delete | Reports: `GROUP BY`, `SUM`, `COUNT`, `AVG` over many rows |
| Loading relations (`include`, `select`) | The query needs several `JOIN`s plus aggregation |
| You want typed results checked by the compiler | One query would replace several Prisma calls (e.g. the rating histogram) |
| Filters are built up conditionally | You need SQL functions Prisma does not expose (`date()`, `CASE`, window functions) |
| Writes inside a `$transaction` | Read-only analytics |

Rule of thumb: start with Prisma. Switch to raw SQL for a specific query when Prisma
cannot express it, or would need several round trips.

## Where this project uses raw SQL

| Endpoint | Why raw |
|---|---|
| `GET /admin/stats/sales-by-day` | `date(createdAt)` + `GROUP BY` + `SUM` |
| `GET /admin/stats/top-products` | 3-table `JOIN` + `SUM(quantity * unitPriceCents)` |
| `GET /products/:id/rating-summary` | average, count and 5 histogram buckets in one pass |
| `GET /admin/stats/low-stock` | `JOIN` with an optional filter, sorted by stock |

Everything else (products, categories, cart, orders, reviews list) uses the Prisma client.

## Raw SQL rules

1. **Always use the `sql` tag** from `src/lib/raw.ts`. Values written as `${value}` are
   sent as bound parameters.
2. **Never build SQL with string concatenation or template strings passed to
   `$queryRawUnsafe`.** `src/tests/raw.test.ts` shows `' OR '1'='1` rewriting a
   concatenated query, and doing nothing against a bound one.
3. **Use `queryRaw`, not `prisma.$queryRaw` directly.** SQLite returns `COUNT`/`SUM` as
   `bigint`, which `JSON.stringify` cannot serialise. `queryRaw` converts them.
4. **The row type is a promise, not a check.** `queryRaw<Row>` is not validated at
   runtime. If you rename a column, update the type and the tests.
5. **Optional filters:** `(${x} IS NULL OR col = ${x})` with `x ?? null` keeps one static
   query instead of concatenating `WHERE` pieces.

## Do the indexes get used? `EXPLAIN QUERY PLAN`

Run on `dev.db` with:

```sql
EXPLAIN QUERY PLAN <query>;
```

`SEARCH ... USING INDEX` means the index is used. `SCAN` means every row is read.

| Query | Plan | Verdict |
|---|---|---|
| `OrderItem WHERE orderId = ?` | `SEARCH OrderItem USING INDEX OrderItem_orderId_idx` | index used |
| `OrderItem WHERE productId = ?` | `SEARCH OrderItem USING INDEX OrderItem_productId_idx` | index used |
| `Order WHERE status = ?` | `SEARCH Order USING COVERING INDEX Order_status_createdAt_idx` | index used |
| `Review WHERE productId = ?` (rating-summary) | `SEARCH Review USING INDEX Review_productId_idx` | index used |
| `sales-by-day` | `SCAN Order` + `TEMP B-TREE FOR GROUP BY` | full scan |
| `top-products` | `SCAN oi` + primary-key lookups + two `TEMP B-TREE`s | full scan of `OrderItem` |
| `low-stock` | `SCAN p` + `TEMP B-TREE FOR ORDER BY` | full scan of `Product` |

### What this tells us

- **Point lookups use the indexes.** "Items of order 5", "orders containing product 3" and
  "reviews of product 3" all go straight to the matching rows.
- **Reports scan, and that is expected.** A query that aggregates most of a table has to
  read most of it. An index does not help there.
- **`sales-by-day` cannot use `Order_status_createdAt_idx`** for two reasons: the filter is
  `status != 'CANCELLED'` (a "not equal" cannot seek into an index), and the date is
  compared as `date(createdAt)`. Wrapping a column in a function hides it from the index.
- **`reviews of a product, newest first`** uses the `productId` index, then sorts in a
  temp B-tree. A `@@index([productId, createdAt])` would remove the sort. Not worth it
  at this size.

### If the data grew

- `sales-by-day`: compare `createdAt` against a date range instead of `date(createdAt)`
  (`createdAt >= '2026-03-01' AND createdAt < '2026-04-01'`), and filter with
  `status IN ('PENDING','PAID','SHIPPED','DELIVERED')`, so the index can be used.
- `low-stock`: add `@@index([stock])` on `Product`.
- `top-products`: pre-aggregate into a summary table, or cache the result.

Do not add these now. With a few hundred rows a scan takes microseconds, and every index
slows down writes. Measure first with `EXPLAIN QUERY PLAN`.
