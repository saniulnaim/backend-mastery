# products-service (NestJS)

Owns categories and products. Anyone can read them; only admins can change them. It has no users table: it checks the JWTs that [`auth-service`](../auth-service/) signs and reads the user id and role from them.

Same endpoints and answers as the [Express products-service](../../../express/saas-platform/products-service/), with its own database.

The gateway will be the only public entry point. **When deploying, keep port `3022` on a private network**: rate limits, CORS and security headers belong to the gateway, so anyone who reaches this service directly skips them.

| | |
|---|---|
| Port | `3022` |
| Database | `nest_saas_products` (Postgres from the root `docker-compose.yml`) |

## Endpoints

| Method | Path | Auth | What |
|---|---|---|---|
| `GET` | `/health` | | `{ status: "ok" }` if the database answers, otherwise 503 |
| `GET` | `/categories` | | all categories, by name |
| `GET` | `/categories/:id` | | one category |
| `POST` | `/categories` | admin | `{ name }` → `201`; the slug is made from the name |
| `PATCH` | `/categories/:id` | admin | `{ name }` |
| `DELETE` | `/categories/:id` | admin | `204`; `409` if it still has products |
| `GET` | `/products` | | `{ data, meta }`; query below |
| `GET` | `/products/:id` | | one product, with its category |
| `POST` | `/products` | admin | `{ name, description?, priceCents, stock, categoryId }` → `201` |
| `PATCH` | `/products/:id` | admin | any of those fields; only the ones sent change |
| `DELETE` | `/products/:id` | admin | `204` |

`GET /products` takes `page` (from 1), `limit` (1 to 100, default 20), `q` (searches name and description, any case; `%` and `_` are plain characters), `categoryId`, `minPrice` and `maxPrice` (in cents), `inStock=true`, and `sort`: `newest` (default), `price_asc`, `price_desc` or `name`.

Duplicates are left to the database's unique constraints rather than checked first, so two requests at the same moment can't both get through: a taken category name is a `409`, and a category or product whose slug is taken gets the next free one (`red-mug-2`). Slugs keep only `a-z` and `0-9`, so a name with none of them, like a Bangla one, gets `item`, then `item-2`.

Errors use the same shape as `auth-service`: `{ message, errors? }`.

## How it checks tokens

[`src/auth/tokens.service.ts`](src/auth/tokens.service.ts) verifies the `Authorization: Bearer <token>` header with [`jose`](https://github.com/panva/jose):

- The public keys come from `AUTH_JWKS_URL` (auth-service's `/.well-known/jwks.json`) through `createRemoteJWKSet`. It fetches them on the first request and caches them. When a token names a `kid` it hasn't seen, it fetches again (at most once every 30 seconds), so a new key pair in auth-service works without restarting this service.
- `RS256`, issuer `auth-service` and audience `saas-platform` are pinned, as in auth-service's `tokens.service.ts`. The token's own header never picks the algorithm.
- The token must have an `exp`. `jose` only checks it when it is there, so a token without one would never expire.
- The token must also carry a numeric `sub` (user id) and a `role` of `CUSTOMER` or `ADMIN`.

`@Auth('ADMIN')` ([`src/auth/auth.guard.ts`](src/auth/auth.guard.ts)) puts this check on a route and limits it to admins.

| Situation | Answer |
|---|---|
| No token, bad signature, expired, other issuer or audience, unknown `kid` | `401` |
| Valid token, but the route needs `ADMIN` | `403` |
| auth-service can't be reached to fetch the keys | `503` |

auth-service must be running for requests with a token. Requests without one, and `/health`, don't need it.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd nestjs/saas-platform/products-service
cp .env.example .env          # AUTH_JWKS_URL points at the NestJS auth-service on 3021
npm install
npm run db:migrate            # creates the tables
npm run dev
```

If your Postgres volume is older than this service, `db:migrate` says the database does not exist. Create it once:

```bash
docker compose exec postgres createdb -U postgres nest_saas_products
```

After changing an entity, run `npm run db:generate -- src/database/migrations/<Name>` and add the new class to `migrations` in `src/database/database.config.ts`. A test fails if you forget.

## Postman

[`postman/products-service.postman_collection.json`](postman/products-service.postman_collection.json): import it, start auth-service and this service, and set the `adminPassword` collection variable to the `ADMIN_PASSWORD` in auth-service's `.env`. Then run the 12 requests top to bottom (or **Run collection**): login, health, then create, list, get and update a category and a product, then delete both. The run deletes what it made, so it can run again.

## Tests

`npm test` runs against a separate database, `nest_saas_products_test`, which it creates if missing and migrates. Set `TEST_DATABASE_URL` to use another Postgres. auth-service isn't needed: [`test/fake-auth-service.ts`](test/fake-auth-service.ts) serves a JWKS and signs tokens like it does.
