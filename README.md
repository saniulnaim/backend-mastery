# Backend Mastery

The same chat/e-commerce backend built twice, plus one shared frontend.

| Folder | What | Port |
|---|---|---|
| [project-express](project-express/) | Express + Prisma + Socket.IO | 3000 |
| [project-nestjs](project-nestjs/) | NestJS + Socket.IO | 3001 |
| [frontend](frontend/) | Angular chat client, works with either backend | 4200 |

## Run

Each project is its own npm package. Install and start them separately:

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
