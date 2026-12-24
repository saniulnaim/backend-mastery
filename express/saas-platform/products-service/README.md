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

Errors use the same shape as `auth-service`: `{ message, errors? }`.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd express/saas-platform/products-service
cp .env.example .env
npm install
npm run db:migrate            # creates the tables
npm run dev
```

## Tests

```bash
npm test
```

The tests use their own database, `express_saas_products_test`, which they create and migrate on the first run.
