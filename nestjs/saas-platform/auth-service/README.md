# auth-service (NestJS)

Owns users. Registers them, checks passwords, and signs **RS256** JWTs with its private key. It publishes the public key at `/.well-known/jwks.json`. Other services fetch it from there, cache it, and verify tokens on their own: they can check a token but never make one, and they never read this service's database.

Same endpoints, answers and tokens as the [Express auth-service](../../../express/saas-platform/auth-service/), with its own database and keys.

The gateway will be the only public entry point. **When deploying, keep port `3021` on a private network**: rate limits, CORS and security headers belong to the gateway, so anyone who reaches this service directly skips them.

| | |
|---|---|
| Port | `3021` |
| Database | `nest_saas_auth` (Postgres from the root `docker-compose.yml`) |
| Token | RS256, 15 minutes, `iss: auth-service`, `aud: saas-platform`, `sub: <user id>`, `role`; header `kid` names the signing key |

## Endpoints

| Method | Path | Auth | What |
|---|---|---|---|
| `GET` | `/health` | | `{ status: "ok" }` if the database answers, otherwise 503 |
| `GET` | `/.well-known/jwks.json` | | the public key as a JWKS (`{ keys: [ { kty, n, e, kid, alg, use } ] }`); two keys while changing the pair |
| `POST` | `/auth/register` | | `{ email, password, name }` → `201 { user, token }` |
| `POST` | `/auth/login` | | `{ email, password }` → `{ user, token }` |
| `GET` | `/auth/me` | Bearer | the current user |

Errors are always `{ message, errors? }`.

## Run it

```bash
docker compose up -d          # from the repo root: Postgres on localhost:5433
cd nestjs/saas-platform/auth-service
cp .env.example .env          # then set ADMIN_PASSWORD in .env
npm install
npm run keys                  # writes keys/private.pem and keys/public.pem
npm run db:migrate            # creates the tables
npm run db:seed               # creates the admin from ADMIN_EMAIL / ADMIN_PASSWORD (refuses without a password, or if that email belongs to a customer)
npm run dev
```

If your Postgres volume is older than this service, `db:migrate` says the database does not exist. Create it once:

```bash
docker compose exec postgres createdb -U postgres nest_saas_auth
```

After changing an entity, run `npm run db:generate -- src/database/migrations/<Name>` and add the new class to `migrations` in `src/database/database.config.ts`. A test fails if you forget.

`keys/` is git-ignored, and each machine makes its own pair. **Never commit `keys/private.pem`**: anyone with it can sign a token for any user, admin included. Nothing needs to be copied to other services: they read the public key from `/.well-known/jwks.json`. In a deployment, put the private key's PEM in `JWT_PRIVATE_KEY` instead of a file.

The `kid` is a thumbprint of the key (RFC 7638), so a new key pair gets a new `kid`.

## Changing the key pair

For a planned change, nobody is logged out: new tokens are signed with the new key, and the old **public** key stays accepted until the tokens signed with it have expired.

1. `npm run keys:rotate` saves the current public key as `keys/previous-public.pem` and writes a new pair. The old private key is not kept.
2. Restart auth-service. It logs that it also accepts the previous key, and the JWKS lists both. Other services need no restart: they fetch the JWKS again when they see the new `kid`.
3. Wait **at least 15 minutes** (the token lifetime) after the restart.
4. Delete `keys/previous-public.pem` and restart auth-service.

With the keys in variables, do the same by hand: put the new private key in `JWT_PRIVATE_KEY` and the old public key in `JWT_PREVIOUS_PUBLIC_KEY`, then remove the second one after 15 minutes. `JWT_PREVIOUS_PUBLIC_KEY` also works when the private key is in a file. auth-service won't start if the previous key is anything but a public key.

For up to 30 seconds after step 2, another service may answer 401 to a new token: `jose` waits that long between two fetches of the JWKS.

**If the private key leaked**, don't keep the old key: whoever has it can still make tokens it would accept. Delete `keys/`, run `npm run keys` (with variables: replace `JWT_PRIVATE_KEY` and remove `JWT_PREVIOUS_PUBLIC_KEY`), restart auth-service, and restart the services that verify tokens too, because they keep the old key cached for up to 10 minutes. Everyone has to log in again.

## Postman

[`postman/auth-service.postman_collection.json`](postman/auth-service.postman_collection.json): import it, start the service, and set the `adminPassword` collection variable to your `ADMIN_PASSWORD`. Then run the 7 requests top to bottom (or **Run collection**). Each run registers a new email, so it can run again.

## Tests

`npm test` runs against a separate database, `nest_saas_auth_test`, which it creates if missing and migrates. It makes its own key pairs, so `keys/` isn't needed. Set `TEST_DATABASE_URL` to use another Postgres.

The tests also cover the attacks a JWT setup has to refuse: a changed payload, an HS256 token signed with the public key as the secret, a token for another audience or from another issuer, an expired token, and a token for a deleted user.
