# NestJS · SaaS platform + microservices

> **Week 4** · 🔵 in progress. Same features as [`express/saas-platform`](../../express/saas-platform/) (Express): a feature is done only when it works in both.

Three services, each its own npm package and process. Clients only talk to the gateway.

```
nestjs/saas-platform/
  gateway/            single entry point, routes /auth/*, /products/* and /categories/*
  auth-service/       users, login, JWTs
  products-service/   products, checks the JWT from auth-service
```

| Service | Port | Database |
|---|---|---|
| gateway | `3020` | none |
| auth-service | `3021` | `nest_saas_auth` |
| products-service | `3022` | `nest_saas_products` |

Databases run in Postgres from the root `docker-compose.yml`. Each service owns its database, and no service reads another's tables.

## Core features

Day 22 to 24 · microservices (one PR each)

- [x] Auth service: register, login, issue RS256 JWTs ([`auth-service`](auth-service/))
- [x] Products service: category and product CRUD, admin-only writes, verifies JWTs through the auth service's JWKS ([`products-service`](products-service/))
- [ ] API gateway: one entry point that forwards to the right service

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
