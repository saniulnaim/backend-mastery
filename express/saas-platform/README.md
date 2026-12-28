# Express · SaaS platform + microservices

> **Week 4** · 🔵 in progress. Same features as [`nestjs/saas-platform`](../../nestjs/saas-platform/) (NestJS): a feature is done only when it works in both.

Three services, each its own npm package and process. Clients only talk to the gateway.

```
express/saas-platform/
  gateway/            single entry point, routes /auth/*, /products/* and /categories/*
  auth-service/       users, login, JWTs
  products-service/   products, checks the JWT from auth-service
```

| Service | Port | Database |
|---|---|---|
| gateway | `3010` | none |
| auth-service | `3011` | `express_saas_auth` |
| products-service | `3012` | `express_saas_products` |

Databases run in Postgres from the root `docker-compose.yml` (`docker compose up -d`), at `postgresql://postgres:postgres@localhost:5433/<database>`. Each service owns its database, and no service reads another's tables.

## Core features

Day 22 to 24 · microservices (one PR each)

- [x] Auth service: register, login, issue RS256 JWTs ([`auth-service`](auth-service/))
- [x] Products service: category and product CRUD, admin-only writes, verifies JWTs through the auth service's JWKS ([`products-service`](products-service/))
- [x] API gateway: one entry point that forwards to the right service, with CORS, rate limits and a combined health check ([`gateway`](gateway/))

Day 25 to 27 · SaaS

- [ ] Multi-tenancy: `tenant_id` on every table, every query scoped to the caller's tenant
- [ ] Subscription plans with limits (payments stubbed)
- [ ] Admin APIs: tenants, users, plans

Day 28 to 30 · DevOps

- [ ] A Dockerfile per service
- [ ] Deployed, URL added to the root README

## Done when

- [ ] Every core feature works in this framework
- [ ] Lint, tests and build pass in CI for every service
- [ ] Deployed
