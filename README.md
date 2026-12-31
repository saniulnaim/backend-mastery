# Backend Mastery

**Express + NestJS dual track.** Each project is built twice, once per framework, with the same features in both.

| | |
|---|---|
| Frameworks | Express 5 · NestJS |
| Language / runtime | TypeScript · Node.js 24 (see `.nvmrc`) |
| Data | SQLite (weeks 1 to 3) · PostgreSQL (week 4) |
| Tooling | Vitest · oxlint · Docker · GitHub Actions |

## Schedule and status

| Week | Project | Express | NestJS | Status |
|---|---|---|---|---|
| 1 | E-commerce API | [`project-express`](project-express/) | [`project-nestjs`](project-nestjs/) | 🔵 Built and tested, not deployed |
| 2 | Authentication system | [`project-express`](project-express/) | [`project-nestjs`](project-nestjs/) | 🔵 Built and tested, not deployed |
| 3 | Real-time chat | [`project-express`](project-express/) + [`frontend`](frontend/) | [`project-nestjs`](project-nestjs/) + [`frontend`](frontend/) | 🔵 Built and tested, not deployed |
| 4 | SaaS platform + microservices | [`express/saas-platform`](express/saas-platform/) | [`nestjs/saas-platform`](nestjs/saas-platform/) | 🔵 In progress: Express services built, NestJS auth-service and products-service built |

Status key: ⚪ not started · 🟡 scaffolded · 🔵 in progress · 🟢 built, tested and deployed

Weeks 1 to 3 grew as one project per framework, so they share a folder. From week 4, each project has its own folder per framework, with a README listing its features.

## Repository layout

```
project-express/     weeks 1 to 3, Express (port 3000)
project-nestjs/      weeks 1 to 3, NestJS (port 3001)
frontend/            Angular chat client for week 3, works with either backend (port 4200)
express/
  saas-platform/     week 4, Express: gateway + auth-service + products-service
nestjs/
  saas-platform/     week 4, NestJS: gateway + auth-service + products-service
```

## Getting started

Each project is its own npm package. Install and start them separately.

### Weeks 1 to 3

```bash
# backend (pick one)
cd project-express && npm install && npm run dev
cd project-nestjs  && npm install && npm run start:dev

# frontend
cd frontend && npm install
npm start            # talks to project-express (3000)
npm run start:nest   # talks to project-nestjs (3001)
```

Copy `.env.example` to `.env` in a backend before its first run.

Databases are not committed (they hold users and tokens). On first run:

- project-express: `npm run db:migrate` creates `dev.db` (and `npm run db:seed` fills it).
- project-nestjs: migrations run on startup, so there is nothing to do.

### Week 4

The week 4 services use Postgres 17 from `docker-compose.yml`:

```bash
docker compose up -d     # Postgres on localhost:5433 (user and password: postgres)
docker compose down      # stop; add -v to delete the data
```

The host port is 5433, not 5432, so it doesn't clash with a Postgres already installed on the machine. Each service has its own database, created by `docker/postgres-init.sql` the first time the container starts.

See [`express/saas-platform`](express/saas-platform/) and [`nestjs/saas-platform`](nestjs/saas-platform/) for services, ports and databases.

## Ports

| Project | Express | NestJS |
|---|---|---|
| Weeks 1 to 3 | `3000` | `3001` |
| Week 4 gateway | `3010` | `3020` |
| Week 4 auth-service | `3011` | `3021` |
| Week 4 products-service | `3012` | `3022` |
| Frontend | `4200` | `4200` |
| Postgres (docker compose) | `5433` | `5433` |

## Conventions

- **One branch and one pull request per piece of work.** Nothing is pushed straight to `main`. A PR is merged after review.
- **Same features in both frameworks.** A feature isn't done until it works in Express and in NestJS.
- **Secrets are never committed.** Each project has a `.env.example`; copy it to `.env` locally. Databases are not committed either.
