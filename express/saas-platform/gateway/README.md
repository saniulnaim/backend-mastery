# gateway (Express)

The one service clients talk to. It forwards each request to the service that owns the path, and handles what every request needs: CORS, security headers and rate limits. It has no database.

| | |
|---|---|
| Port | `3010` |
| Forwards to | [`auth-service`](../auth-service/) and [`products-service`](../products-service/) |

## Routes

| Path | Goes to |
|---|---|
| `/auth`, `/auth/*` | auth-service |
| `/products`, `/products/*`, `/categories`, `/categories/*` | products-service |
| `GET /health` | answered here: asks both services for their `/health` |
| anything else | `404`, answered here |

Paths, bodies and headers (except `X-Forwarded-For`, below) are passed on, and a service's own errors come back unchanged. The services' internal paths, like auth-service's `/.well-known/jwks.json`, can't be reached through the gateway.

The gateway doesn't check tokens. It passes the `Authorization` header on, and each service verifies the token itself, so those rules live in one place and hold even if something reaches a service directly.

That is only true for tokens. The rate limits, including the one on login and register, exist only here: anyone who can reach auth-service on `3011` skips them. **When deploying, make only the gateway (`3010`) public** and keep `3011` and `3012` on a private network.

Services get the client's IP in `X-Forwarded-For`. The gateway sets it and drops whatever the client sent.

## Answers from the gateway itself

These use the same shape as the services: `{ message }`.

| Status | When |
|---|---|
| `429` | the IP passed a rate limit; `Retry-After` says how many seconds to wait |
| `502` | the service is down, or dropped the connection |
| `504` | the service didn't answer within `PROXY_TIMEOUT_MS` |

`/health` answers `200` if both services are healthy, otherwise `503`, and says which one isn't:

```json
{
  "status": "error",
  "service": "gateway",
  "services": { "auth-service": "ok", "products-service": "unavailable" }
}
```

## Settings

All have defaults that work locally. A bad value stops the gateway at startup.

| Variable | Default | What |
|---|---|---|
| `PORT` | `3010` | |
| `AUTH_SERVICE_URL` | `http://localhost:3011` | |
| `PRODUCTS_SERVICE_URL` | `http://localhost:3012` | |
| `PROXY_TIMEOUT_MS` | `10000` | how long to wait for a service |
| `CORS_ORIGIN` | `http://localhost:4200` | browser origins allowed to read responses, comma-separated |
| `RATE_LIMIT` | `300` | requests per IP in 15 minutes, `/health` not counted |
| `AUTH_RATE_LIMIT` | `20` | the same for login and register, counted together |
| `TRUST_PROXY_HOPS` | `0` | how many reverse proxies are in front of the gateway |

Set `TRUST_PROXY_HOPS` when deploying behind a load balancer. Left at `0` there, all clients appear to share one IP and one rate limit. Set higher than the real number, clients can fake their IP and get past the limits.

Rate limit counts are kept in memory: they reset on restart, and several gateway instances would each count separately.

## Run it

Start [auth-service](../auth-service/) and [products-service](../products-service/) first (see their READMEs), then:

```bash
cd express/saas-platform/gateway
cp .env.example .env
npm install
npm run dev
```

## Postman

[`postman/gateway.postman_collection.json`](postman/gateway.postman_collection.json): import it in Postman, start all three services, and set the `adminPassword` collection variable to your `ADMIN_PASSWORD`. Then run the 8 requests top to bottom (or **Run collection**). The run deletes what it made, so it can run again.

## Tests

```bash
npm test
```

They need neither the services nor a database: [`src/tests/fake-service.ts`](src/tests/fake-service.ts) starts small HTTP servers in their place.
