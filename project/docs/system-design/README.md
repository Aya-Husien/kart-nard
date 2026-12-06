# System design

- [System architecture](architecture.svg) — modular monolith, client/API and infrastructure boundaries.
- [Order lifecycle](order-lifecycle.svg) — ordinary order flow and inventory handover.
- [Asynchronous processing](async-processing.svg) — durable event/OTP/reminder intent, queue and recovery.
- [Redis cache flow](cache-flow.svg) — cache-aside, TTL, invalidation and fallback.
- [Scheduled jobs](scheduled-jobs.svg) — actual cron and interval schedules.

## Architecture decision

NestJS on Express uses a shared PostgreSQL database through Sequelize and bounded raw SQL. Domain modules encapsulate controllers, services and repositories (structure varies by module). The application is a modular monolith: modules communicate by in-process dependency injection rather than remote microservice calls. Redis is used for BullMQ jobs, assistant order drafts, and category/cafe list caching. Sessions are persisted in PostgreSQL. HTTP responses use compression middleware. Local filesystem uploads are served through `/uploads`; database `media` stores metadata. External integrations are SMTP and Gemini REST API. Scheduler and workers run in the application process. The deploy script uses PM2; the public reverse proxy/TLS configuration is not supplied and is therefore not depicted as a verified component.

## Main flows

**Registration:** create INACTIVE customer and issue OTP in a transaction; after commit queue delivery; retry pending encrypted payload; verify code, activate and establish a PostgreSQL-backed session.

**Order:** quote checks dates, availability, eligibility and coupon without mutation. Create takes ordered game row locks, recomputes quote, validates expected total if supplied, redeems coupon and inserts order/items within a transaction. Admin progresses item statuses, physical handover changes counters, rental completion requires return inspection. The order status is derived from items.

**Reservations:** cafe/game/slot relationships, database exclusion constraint, transactional outbox with queue dispatch and recovery. Subscription cancellation and cafe reservation cancellation exist; ordinary customer order cancellation is not in this snapshot.

**Subscriptions:** approval, game selection for four weeks, generated orders, expiration and cancellation/refund workflows. Subscription-generated orders are constrained to zero security deposit. The expiration job runs at startup and once per minute.

**Assistant:** signed-in website assistant sends bounded conversation to Gemini, invokes allow-listed internal tools, uses a Redis draft with 10-minute expiry, and creates an order only after customer confirmation. No Telegram integration, local LLM or embedding service is included in this snapshot.

## Cache and background work

| Job / mechanism | Cadence or trigger | Effect |
|---|---|---|
| `auth-email-otp` | After registration/resend commit; dispatcher every minute | Send OTP; encrypted delivery data and bounded retries |
| OTP cleanup | Hourly | Clean expired verification records |
| `cafe-reservations` | Durable outbox; dispatcher every 5 seconds | Queue delayed completion work; recover missed events |
| Cafe reservation recovery | Every minute | Complete expired reservations in bounded batches |
| `rental-reminders` | Dispatch event; scan daily 09:00 Asia/Damascus; recovery every minute | Delivery, pickup and return reminders through SMTP |
| Loyalty job | 00:00, 06:00, 12:00, 18:00 Asia/Damascus | Issue 10% reward for each group of five eligible completed orders; advisory lock and batch limits |
| Subscription expiration | Startup then every minute (interval) | Expire overdue subscriptions, retry on failure |

Cache is a read optimization, not a durable queue. Queue job retries and database recovery make asynchronous delivery resilient, not exactly-once. The actual processes run inside the application; there is no separate Kafka service or microservice deployment in this snapshot.

## Evidence

`src/app.module.ts`, `src/core.module.ts`, `src/main.ts`, `src/config/session.config.ts`, `src/modules/orders/`, `src/modules/infrastructure/`, `src/modules/auth/otp/`, `src/modules/rental-reminders/`, `src/modules/assistant/`, `src/modules/media/`, `scripts/deploy.sh`.
