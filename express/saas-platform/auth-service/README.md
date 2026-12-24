# auth-service (Express)

Owns users. Registers them, checks passwords, and signs **RS256** JWTs with its private key. Other services verify those tokens with the public key alone, so they can check a token but never make one, and they never call this service or read its database.

| | |
|---|---|
| Port | `3011` |
| Database | `express_saas_auth` (Postgres from the root `docker-compose.yml`) |
| Token | RS256, 15 minutes, `iss: auth-service`, `aud: saas-platform`, `sub: <user id>`, `role` |

## Endpoints

| Method | Path | Auth | What |
|---|---|---|---|
| `GET` | `/health` | | `{ status: "ok" }` if the database answers, otherwise 503 |
| `POST` | `/auth/register` | | `{ email, password, name }` → `201 { user, token }` |
| `POST` | `/auth/login` | | `{ email, password }` → `{ user, token }` |
| `GET` | `/auth/me` | Bearer | the current user |

Errors use the same shape as `project-express`: `{ message, errors? }`.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd express/saas-platform/auth-service
cp .env.example .env
npm install
npm run keys                  # writes keys/private.pem and keys/public.pem
npm run db:migrate            # creates the tables
npm run db:seed               # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD
npm run dev
```

`keys/` is git-ignored. **Never commit `keys/private.pem`**: anyone with it can sign a token for any user. `keys/public.pem` is the one to hand to products-service. In a deployment, put the private key's PEM in `JWT_PRIVATE_KEY` instead of a file.

## Postman

[`postman/auth-service.postman_collection.json`](postman/auth-service.postman_collection.json): import it in Postman, start the service, then run the folders top to bottom (or **Run collection**). It goes health → register → login → `/auth/me` → admin, and each request checks its own response. Tokens are saved into collection variables, and each run registers a new email, so it can run again without clashing.

It calls the service directly on port 3011. Once the gateway exists, set `baseUrl` to `http://localhost:3010`.

## Tests

`npm test` runs against a separate database, `express_saas_auth_test`, which it creates if missing and migrates. It makes a fresh key pair for each run, so `keys/` isn't needed. Set `TEST_DATABASE_URL` to use another Postgres.

The tests also cover the attacks a JWT setup has to refuse: a changed payload, an HS256 token signed with the public key as the secret, a token for another audience, an expired token, and a token for a deleted user.
