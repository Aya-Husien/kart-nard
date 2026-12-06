# Orders integration tests — 56 cases

## How to run

1. Extract this ZIP into the project root (`kart-nard/`).
2. Make sure PostgreSQL is running, your normal `.env` works, and dependencies are installed (`npm ci` if needed).
3. Run this **once** to register the command in `package.json`:

```powershell
npm pkg set "scripts.test:orders=node scripts/run-orders-integration.mjs"
```

4. Run the tests whenever needed:

```powershell
npm run test:orders
```

That is all. No second terminal, manual database creation, or temporary PowerShell variables. Do not use `seed:fresh` for this test suite.

## What happens automatically?

1. Reads your existing `.env` (database credentials, session configuration, customer password).
2. Builds the application and creates a new local database ending in `_test` (for example, `kart_nard_orders_ab12cd34ef56_test`).
3. Runs migrations, creates or reuses the exact ADMIN and CUSTOMER roles, creates two verified customers and one verified admin with Argon2id passwords, and seeds categories. Does not use or modify roles.seeder.ts or customers.seeder.ts.
4. Starts a separate NestJS server on an available local port.
5. Runs all 56 Vitest cases through the real HTTP APIs and PostgreSQL. Tests insert their own games, bookings, coupons and inspection fixtures.
6. Stops the test server, even when a test fails. Keeps the test database for inspection and prints its name.

The test fixtures are normally cleaned up by the suite after execution. The seeded accounts, categories and roles remain. No tables or databases are dropped, and the normal development database is not reset. Each run creates another isolated database; old test databases can be removed manually when no longer needed.

## Environment

Use the project's ordinary `.env`; no extra environment variables are required for the default setup. The runner derives the test connection by changing only the database name in `DATABASE_URL`. It passes that connection and the chosen port to the child processes without editing `.env`. The local PostgreSQL user must have permission to create databases.

The default test customers are `ahmad.khalil@example.com` and `sara.hassan@example.com` (password from `SEED_CUSTOMER_PASSWORD`). The default admin is `ad-a@gmail.com` (test-only password `12345678`). To choose a different test-only admin password, add `ORDERS_TEST_ADMIN_PASSWORD` to `.env`; the runner reads it automatically.

Use the latest migration files, including the date-based booking migration. The NestJS server must respect the `PORT` environment variable, and both NestJS and the migration configuration must respect `DATABASE_URL` supplied by the runner. Never force your development connection inside those configuration files. Avoid running across midnight in Damascus.

## What is tested?

Dates are offsets from today's Damascus date; the return date is excluded from the reservation period.

| Stock | Existing booking | New booking | Expected |
|---|---|---|---|
| 1 | 1 copy, days 1–3 | 1 copy, days 6–9 | Accepted |
| 1 | 1 copy, days 2–5 | 1 copy, days 4–7 | Rejected |
| 1 | 1 copy, days 1–4 | 1 copy, days 4–7 | Accepted |
| 5 | 3 copies, days 1–6 | 2 copies, days 2–5 | Accepted |
| 5 | 3 copies, days 1–6 | 3 copies, days 2–5 | Rejected |
| 2 | 2 copies, days 1–3 | 2 copies, days 5–8 | Accepted |
| 2 | 2 copies, days 1–3 | 3 copies, days 5–7 | Rejected |
| 5 | 3 copies, days 1–3; 3 copies, days 4–6 | 2 copies, days 2–5 | Accepted: peak is 5, not 8 |

Also covers date limits (7 days ahead, 30 days duration), simultaneous requests, rejected order rollback, pricing, authorization, delivery delays, overdue returns, direct purchases (no prior rental needed), coupons and database constraints. Return/inspection fixtures use SQL to simulate events because the return API is not yet implemented.

## If something fails

- **Password authentication failed:** correct your normal `DATABASE_URL` in `.env`.
- **Permission denied to create database:** use an authorized local PostgreSQL user with `CREATEDB` permission.
- **Migration/seed failure:** fix the reported file, then run `npm run test:orders` again.
- **Server not ready:** verify that `main.ts` uses `process.env.PORT` or the equivalent ConfigService value.
- **Failed assertion:** inspect the expected/actual result and the test database. Do not change the expected behavior merely to make a test pass.

## Verification

The updated runner is syntax-checked. The original 56-case suite is unchanged. The runner now supplies its own test roles and accounts independently of the normal role and customer seeders. The full local NestJS project and PostgreSQL instance were not available for an end-to-end run during preparation; real pass/fail results come from your local command.
