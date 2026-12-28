# products-service (Express)

Owns categories and products. Anyone can read them; only admins can change them. It has no users table: it checks the JWTs that [`auth-service`](../auth-service/) signs and reads the user id and role from them.

| | |
|---|---|
| Port | `3012` |
| Database | `express_saas_products` (Postgres from the root `docker-compose.yml`) |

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

`GET /products` takes `page` (from 1), `limit` (1 to 100, default 20), `q` (searches name and description, any case), `categoryId`, `minPrice` and `maxPrice` (in cents), `inStock=true`, and `sort`: `newest` (default), `price_asc`, `price_desc` or `name`.

Duplicates are left to the database's unique indexes rather than checked first, so two requests at the same moment can't both get through: a taken category name is a `409`, and a category or product whose slug is taken gets the next free one (`red-mug-2`). Slugs keep only `a-z` and `0-9`, so a name with none of them, like a Bangla one, gets `item`, then `item-2`.

Errors use the same shape as `auth-service`: `{ message, errors? }`.

## How it checks tokens

[`src/lib/auth.ts`](src/lib/auth.ts) verifies the `Authorization: Bearer <token>` header with [`jose`](https://github.com/panva/jose):

- The public keys come from `AUTH_JWKS_URL` (auth-service's `/.well-known/jwks.json`) through `createRemoteJWKSet`. It fetches them on the first request and caches them. When a token names a `kid` it hasn't seen, it fetches again (at most once every 30 seconds), so a new key pair in auth-service works without restarting this service.
- `RS256`, issuer `auth-service` and audience `saas-platform` are pinned, as in auth-service's `tokens.ts`. The token's own header never picks the algorithm.
- The token must have an `exp`. `jose` only checks it when it is there, so a token without one would never expire.
- The token must also carry a numeric `sub` (user id) and a `role` of `CUSTOMER` or `ADMIN`.

| Situation | Answer |
|---|---|
| No token, bad signature, expired, other issuer or audience, unknown `kid` | `401` |
| Valid token, but the route needs `ADMIN` | `403` |
| auth-service can't be reached to fetch the keys | `503` |

auth-service must be running for requests with a token. Requests without one, and `/health`, don't need it.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd express/saas-platform/products-service
cp .env.example .env          # AUTH_JWKS_URL points at auth-service on 3011
npm install
npm run db:migrate            # creates the tables
npm run dev
```

## Postman

[`postman/products-service.postman_collection.json`](postman/products-service.postman_collection.json): import it in Postman, start auth-service and this service, and set the `adminPassword` collection variable to your `ADMIN_PASSWORD`. Then run the 12 requests top to bottom (or **Run collection**): login, health, then create, list, get and update a category and a product, then delete both. Step 1 saves the admin token, and the collection sends it with every request, so requests you add yourself get it too. The run deletes what it made, so it can run again.

It calls the services directly (`baseUrl` 3012, `authUrl` 3011). To go through the [gateway](../gateway/), set both to `http://localhost:3010`.

## Tests

```bash
npm test
```

The tests use their own database, `express_saas_products_test`, which they create and migrate on the first run. They don't need auth-service: [`src/tests/fake-auth-service.ts`](src/tests/fake-auth-service.ts) serves a JWKS and signs tokens like it does.
