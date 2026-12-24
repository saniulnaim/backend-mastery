# auth-service (Express)

Owns users. Registers them, checks passwords, and signs **RS256** JWTs with its private key. It publishes the public key at `/.well-known/jwks.json`. Other services fetch it from there, cache it, and verify tokens on their own: they can check a token but never make one, and they never read this service's database.

| | |
|---|---|
| Port | `3011` |
| Database | `express_saas_auth` (Postgres from the root `docker-compose.yml`) |
| Token | RS256, 15 minutes, `iss: auth-service`, `aud: saas-platform`, `sub: <user id>`, `role`; header `kid` names the signing key |

## Endpoints

| Method | Path | Auth | What |
|---|---|---|---|
| `GET` | `/health` | | `{ status: "ok" }` if the database answers, otherwise 503 |
| `GET` | `/.well-known/jwks.json` | | the public key as a JWKS (`{ keys: [ { kty, n, e, kid, alg, use } ] }`) |
| `POST` | `/auth/register` | | `{ email, password, name }` → `201 { user, token }` |
| `POST` | `/auth/login` | | `{ email, password }` → `{ user, token }` |
| `GET` | `/auth/me` | Bearer | the current user |

Errors use the same shape as `project-express`: `{ message, errors? }`.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd express/saas-platform/auth-service
cp .env.example .env          # then set ADMIN_PASSWORD in .env
npm install
npm run keys                  # writes keys/private.pem and keys/public.pem
npm run db:migrate            # creates the tables
npm run db:seed               # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD (refuses without a password)
npm run dev
```

`keys/` is git-ignored, and each machine makes its own pair. **Never commit `keys/private.pem`**: anyone with it can sign a token for any user, admin included. Nothing needs to be copied to other services: they read the public key from `/.well-known/jwks.json`. In a deployment, put the private key's PEM in `JWT_PRIVATE_KEY` instead of a file.

The `kid` is a thumbprint of the key (RFC 7638), so a new key pair gets a new `kid`. A new pair also logs everyone out, because old tokens no longer verify.

## Postman

[`postman/auth-service.postman_collection.json`](postman/auth-service.postman_collection.json): import it in Postman, start the service, then run the folders top to bottom (or **Run collection**). It goes health → register → login → `/auth/me` → admin, and each request checks its own response. Tokens are saved into collection variables, and each run registers a new email, so it can run again without clashing.

It calls the service directly on port 3011. Once the gateway exists, set `baseUrl` to `http://localhost:3010`.

## Tests

`npm test` runs against a separate database, `express_saas_auth_test`, which it creates if missing and migrates. It makes a fresh key pair for each run, so `keys/` isn't needed. Set `TEST_DATABASE_URL` to use another Postgres.

The tests also cover the attacks a JWT setup has to refuse: a changed payload, an HS256 token signed with the public key as the secret, a token for another audience, an expired token, and a token for a deleted user.
