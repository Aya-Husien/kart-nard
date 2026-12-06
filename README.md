# Kart Nard — Backend

Board-game rental, eligible purchase, cafe booking and subscription platform. This repository documents the NestJS backend, its data model, architecture, access control, performance choices and testing strategy.
## Project(repo) evaluation : https://github.com/Humamdaa/project-evaluation

## Production link : https://kartnard.aishat.duckdns.org/

**Stack:** NestJS · TypeScript · Sequelize · PostgreSQL · Redis · BullMQ · Nest Schedule · Vitest · Gemini API.

## Documentation

| Topic | Reference |
|---|---|
| Project overview | [PROJECT_OVERVIEW.md](PROJECT_OVERVIEW.md) |
| System design | [Architecture SVG](system-design.svg) · [Design notes](project/docs/system-design/README.md) · [Cache](project/docs/system-design/cache-flow.svg) · [Cron jobs](project/docs/system-design/scheduled-jobs.svg) |
| API reference | [swagger.json](swagger.json) |
| Database | [Full ERD SVG](database-erd.svg) |
| Authorization | [Role and permission design](role-permission-design.svg) |
| Performance | [PERFORMANCE_OPTIMIZATION.md](PERFORMANCE_OPTIMIZATION.md) |
| Testing | [Test inventory](test/README.md) · [Test flow](ci-cd/testing-flow.svg) |
| CI/CD | [Pipeline design](ci-cd/README.md) · [Pipeline SVG](ci-cd/pipeline.svg) |
| AI tools | [AI_TOOLS.md](AI_TOOLS.md) |

## Architecture at a glance

![System architecture](system-design.svg)

The API is a modular monolith. PostgreSQL stores authoritative business data and sessions; Redis handles the category/cafe list cache, BullMQ queues and assistant drafts. Scheduled work recovers pending deliveries, completes reservations, issues loyalty coupons and expires subscriptions. Financial calculations and booking checks remain on the backend.

## Run locally

The original source is placed under `project/` for the evaluation repository. Run commands **inside that source directory** (or the original repository root if using it directly). The documentation ZIP intentionally does not include source files.

**Prerequisites:** Node.js 22, npm, local PostgreSQL, local Redis, development SMTP configuration. Create a local database and a dedicated local user; the E2E runner also needs permission to create a database. Keep secrets outside Git.

1. Install locked dependencies:

   ```bash
   cd project
   npm ci
   ```

2. Create a local `.env`. The latest archive does not include `.env.example`; use the project environment configuration. Required settings include:

   | Variable | Purpose |
   |---|---|
   | `NODE_ENV`, `PORT` | development, default port 3000 |
   | `DATABASE_URL` | Local PostgreSQL URL with database name |
   | `SESSION_SECRET` | Private session secret |
   | `OTP_SECRET` | Private OTP secret, at least 32 characters |
   | `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | Local Redis connection; defaults localhost:6379, password optional |
   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Development mail configuration (use a test mailbox) |
   | `FRONTEND_ORIGIN` | Allowed web origin, default http://localhost:5173 |
   | `UPLOADS_DIR`, `MEDIA_BASE_URL` | Local media storage and public URL, optional |
   | `GEMINI_API_KEY`, `GEMINI_MODEL` | Optional website assistant configuration |
   | `LIST_CACHE_DISABLED` | Optional cache kill switch |

3. Migrate, seed development data, start:

   ```bash
   npm run migration:run
   npm run seed
   npm run start:dev
   ```

   API: `http://localhost:3000/api/v1` · Health: `/api/v1/health` · Swagger UI: `http://localhost:3000/api/docs`.

   Swagger is disabled in production. Requests that change state need `X-CSRF-Protection: 1`; protected endpoints use the `kart_nard.sid` session cookie.

## Run tests

Run from `project/` (`cd project`), where `src/`, `test/`, `scripts/`, the migrations and the Vitest configs live.

| Command | Scope |
|---|---|
| `npm run lint:check` | Oxlint type-aware checks |
| `npm run build` | NestJS compilation |
| `npm run test` | Vitest unit and service tests |
| `npm run test:cov` | Unit/service coverage (V8) |
| `npm run test:e2e` | Full isolated real database/HTTP integration runner |
| `npm run test:orders` | Orders-only integration |
| `npm run test:e2e -- --coupons-only` | Coupon SQL and real HTTP/cron lifecycle |
| `npm run test:e2e -- --app-only` | Ordinary application E2E suites including OTP/reminders |
| `npm run test:e2e -- --without-orders` | Other E2E suites without orders |

For full E2E, start **local** PostgreSQL and Redis and set a local `DATABASE_URL` in development `.env`. OTP/reminder tests use local SMTP sinks and isolated queue namespaces. Do not run against production. The runner creates a unique `kart_nard_orders_<12 hex>_test` database, applies real migrations, seeds independent accounts, runs the test API and retains the test database for inspection. Keep `test/` within the runnable project as well as the evaluation test folder. The runner sets its own safety flags and test credentials; do not bypass its checks.
