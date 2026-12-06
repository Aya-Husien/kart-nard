# Performance optimization | implemented design

These are code-level optimizations verified by static source inspection, not measured latency or load-test results.

## Redis cache and HTTP performance

The latest version implements a shared **cache-aside** service (`src/modules/infrastructure/cache/redis-cache.service.ts`) for the categories and cafe lists only. PostgreSQL remains the source of truth. See [cache flow](project/docs/system-design/cache-flow.svg).

| Mechanism | Actual implementation | Why it matters |
|---|---|---|
| TTL | 10 minutes (`LIST_CACHE_TTL_MS`) | Reuses rarely changing public lists; old entries expire automatically |
| Cache key versioning | `kart-nard:cache:<name>:v` and `kart-nard:cache:<name>:<version>` | An earlier read can only publish to its old version after invalidation |
| Write invalidation | Category mutations; cafe changes/media; cafe-application approval after commit | New readers use a new version after successful invalidation |
| Single-flight | In-process `inFlight` map shares simultaneous loads per list | Reduces duplicate queries on concurrent misses in one process |
| Failure fallback | 500 ms Redis command timeout, no offline queue, one retry; fallback to loader; local bypass for one TTL if invalidation fails | Cache outage need not prevent list reads; another process may still serve stale cached data until expiry |
| Test isolation | Disabled under `NODE_ENV=test`, `ORDERS_TEST_CONFIRM=YES` or `LIST_CACHE_DISABLED=true` | Test fixtures directly modifying tables do not read stale cached results |
| Cafe list batching | Two queries on miss: cafes, then primary media by owner IDs | Avoids per-cafe media queries |
| HTTP compression | Express `compression()` middleware in `src/main.ts` | Reduces eligible response transfer size; CPU trade-off |

Cafe details are deliberately uncached because delivered subscription games depend on current time/state. Order quotes, stock availability, permissions, sessions and monetary values are not served from this list cache. Cache and BullMQ use Redis for distinct purposes; queue availability is not guaranteed by the cache fallback.

## Database and service optimizations

| Problem | Implemented approach | Evidence | Trade-off |
|---|---|---|---|
| N+1 during order detail | Bulk fetch items, game names and rentals; map by IDs in memory | `orders/services/order-query.service.ts` | Memory proportional to returned items, bounded by order limit |
| Repeated inventory lookup | Bulk game query ordered by ID; one set-based peak reservation query using JSONB requests | `orders/repositories/orders.repository.ts`, `availability.sql.ts` | SQL more complex; requires index and execution-plan review |
| Overbooking | READ COMMITTED row locks in ascending game order; separate statements see committed reservations | `order-inventory.service.ts`, `orders.service.ts` | Lock contention under simultaneous requests; correctness prioritized |
| Rental calendar | DATERANGE generated column, half-open periods, GiST overlap search, status-filtered indexes; sweep events compute peak commitments | `20261130120000-add-order-item-booking-period.ts`, `availability.sql.ts` | GiST maintenance cost |
| Pricing consistency | Shared quote/create calculator, exact BigInt minor units, per-item rounded deposit, generated monetary fields | `order-pricing.service.ts`, `order-policy.ts`, pricing migration | Revalidation on create, not cached financial totals |
| Slow catalog browse | Server-side filters, keyset/cursor pagination (games), selected attributes; name folding for Arabic search | `games/services/games.service.ts`, `arabic-search.ts` (see games module) | Counts and wildcard search can still be expensive on larger catalogs |
| Review/favorite lookup | Composite unique indexes and owner/game pagination indexes | interaction migrations and services | Additional write/index space |
| Expensive admin dashboard | SQL CTE/aggregations, selected sections in one query, bound parameters, 5-second local statement timeout | `statistics/statistics.service.ts`, `statistics.sql.ts`, statistics migration | Large period may time out; shorter range requested |
| Duplicate loyalty issuance | Batch CTE reward issuance, transaction advisory lock, partial indexes, credit reference | `coupons/coupons.sql.ts`, `coupons.repository.ts`, loyalty migration | Cron is eventually consistent |
| Slow notification response | OTP, cafe and rental jobs separated from request; durable pending records and bounded recovery, retries | `auth/otp/`, `infrastructure/outbox/`, `rental-reminders/` | At-least-once delivery; external SMTP exactly-once not guaranteed |
| Duplicate cafe reservations | PostgreSQL GiST exclusion constraint, explicit booking period validation | cafe reservation migration | Constraint adds write work but protects integrity |
| Overdue subscription scans | Indexed deadline and bounded periodic expiration | `subscription-expiration.job.ts`, overdue subscription migration | Periodic lag rather than immediate timer for every row |
| AI cost/latency | Rate limits, 800-char input, max 10 history turns, 5 rounds/8 tool calls, 20-second request timeout, bounded result sizes | `assistant.constants.ts`, `assistant.controller.ts`, `gemini.client.ts` | Provider latency and quota remain external dependencies |
| Deployment memory | Temporary 2 GB swap, heap limits, lower scheduling priority, PM2 reload | `scripts/deploy.sh` | Deployment can take longer; server script requires appropriate privileges |

## Selected database indexes and constraints

- `order_items_requested_period_gist_idx`, `order_items_booking_game_status_idx` for booking overlap and active status.
- `orders_loyalty_pending_idx`, `orders_loyalty_coupon_idx`, `user_coupons_owner_history_idx` for reward eligibility and history.
- `kn_stats_orders_fulfilled_at_idx`, `kn_stats_rentals_open_due_idx` for fulfillment statistics and overdue rentals.
- `verification_codes_otp_delivery_idx`, `verification_codes_otp_expiry_idx`, `rental_reminder_pending_idx`, `outbox_events_pending_idx`, `cafe_reservations_recovery_idx` for due work and recovery.
- `subscriptions_approved_deadline_idx`, one non-ended subscription partial unique index, subscription/week unique index.
- Session expiry index, catalog/interaction indexes, and primary image uniqueness.

## What is not claimed

No benchmark, EXPLAIN ANALYZE capture, load-test report, measured p95, cache hit rate, or proof of globally zero N+1 was supplied for this snapshot. Redis caches two public lists, not all database queries; sessions are PostgreSQL-backed. Media files are validated and stored locally, not automatically compressed/resized. Potential next steps (not implemented here): query-plan measurement, load tests with concurrent bookings, media optimization and monitoring. The previous coverage artifact is historical only. The new cache has unit test source, but no current run evidence was supplied.
