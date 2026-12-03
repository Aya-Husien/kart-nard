# Implementation Plan — Subscription Database & Domain Foundation (Updated for Phase 1 Implementation)

**Project:** Kart-Nard (Board Game Rental Platform)  
**Status:** Implementing Phase 1 — Database & Domain Foundation  
**Date:** 2026-12-02  
**Role:** Senior Backend Engineer / Database Architect  
**Guidelines:** Follows `claude.md` (8 engineering criteria) and confirmed mandatory business rules.
   - `SUBSCRIPTION_SELECTION_WINDOW_HOURS` added to `env.validation.ts` (default 48 hours).
2. **Database Migrations:**
   - `20261202000000-create-subscriptions.ts`: Creates `subscriptions` table with lifecycle states, package price snapshot, admin approval metadata, cancellation metadata, and unique non-ended subscription per user partial index.
   - `20261202000100-create-subscription-week-selections.ts`: Creates normalized `subscription_week_selections` table with unique index on `(subscription_id, week_number, game_id)`.
   - `20261202000200-add-subscription-columns-to-orders.ts`: Adds `subscription_id`, `week_number`, `scheduled_delivery_at` to `orders`, plus partial unique index on `(subscription_id, week_number) WHERE subscription_id IS NOT NULL`.
3. **Sequelize Models & Associations:**
   - `Subscription` model (`src/modules/subscriptions/models/subscription.model.ts`)
   - `SubscriptionWeekSelection` model (`src/modules/subscriptions/models/subscription-week-selection.model.ts`)
   - Updated `Order` model and associations.
4. **Relaxed Regular Order Validation:**
   - Removed `MAX_ORDER_ITEMS` hard check from regular order validation (`booking-date.policy.ts` and `create-order.dto.ts`).


---

## 1. Confirmed Decisions & Scope

### Subscription Lifecycle & Rules
- **States:** `PENDING`, `APPROVED`, `ACTIVE`, `COMPLETED`, `REJECTED`, `CANCELLED`, `EXPIRED`.
- **Constraint:** One non-ended subscription per user across B2C and B2B (`PENDING`, `APPROVED`, `ACTIVE` block new subscriptions).
- **Terminal states:** `COMPLETED`, `REJECTED`, `CANCELLED`, `EXPIRED`.
- **B2B:** Requires an already approved cafe belonging to the same user (`cafes.user_id`). One cafe per user. No CAFE_OWNER role.
- **Approval & Expiration:** Admin approval sets `admin_approved_at` and `selection_deadline_at = admin_approved_at + SUBSCRIPTION_SELECTION_WINDOW_HOURS`. Expiration is automatic for APPROVED subscriptions where selections are not finalized before deadline.
- **Game Selections:** Normalized relational staging table (`subscription_week_selections`) for pre-finalization selections. Once active, operational source of truth is `order_items`.
- **Delivery Schedule & Duration:** Four deliveries occurring at D, D+7, D+14, and D+21. D+28 final collection visit. Subscription duration 28 days from D.
- **Pricing:** Package price snapshot stored historically (`package_price_snapshot` on `subscriptions`).
- **Global Item Limit:** Removed arbitrary global `MAX_ORDER_ITEMS = 7` limit from regular order creation validation (`validateCreate` and `CreateOrderDto`), while keeping it as a parameter or removing the hardcoded check for regular orders where appropriate per requirements ("Remove the arbitrary global `MAX_ORDER_ITEMS = 7` limit from regular order validation, including `CreateOrderDto` and `booking-date.policy.ts`. Do not replace it with another arbitrary global item-count limit. Subscription limits come from package rules such as `games_per_week` and `max_c_games`").

---

# Phase 1 — Subscription Database & Domain Design Audit

**Project:** Kart-Nard (Board Game Rental Platform)  
**Status:** Design & Audit Only — No code changes, no migrations, no implementation  
**Date:** 2026-12-02  
**Role:** Senior Backend Engineer / Database Architect  
**Guidelines:** Follows `claude.md` (8 engineering criteria)

---

## 1. Current Architecture Findings

### Existing Tables (Source of Truth: Migrations + Models)

| Table | Key Columns | Status |
|-------|-------------|--------|
| `users` | id, role (CUSTOMER/ADMIN), status | Exists |
| `roles` | id, name | Exists |
| `packages` | id, name, kind (B2C/B2B), games_per_week, max_c_games, monthly_price, status | Exists |
| `games` | id, name, subscription_tier (A/B/C), stock_quantity, rented_quantity, status | Exists |
| `cafes` | id, name, address, phone, user_id (UNIQUE, nullable), status | Exists |
| `cafe_applications` | id, user_id, package_id, name, description, opens_at, closes_at, address, phone, status (PENDING/APPROVED/REJECTED), cafe_id, reviewed_by, reviewed_at, rejection_reason | Exists |
| `orders` | id, user_id, address_id, address_snapshot (JSONB), order_type (PURCHASE/RENTAL), status, total_amount, discount_amount, created_at, updated_at | Exists |
| `order_items` | id, order_id, game_id, quantity, unit_price, item_type (PURCHASE/RENTAL), rental_duration, requested_start_date, requested_end_date, requested_period (DATERANGE), status, subtotal | Exists |
| `rentals` | id, order_item_id (UNIQUE), start_date, due_date, actual_return_date | Exists |
| `return_inspections` | id, rental_id (UNIQUE), condition, good_quantity, damaged_quantity, inspected_by | Exists |
| `notifications` | id, user_id, title, content, type, is_read, created_at | Exists |

### Existing Modules

| Module | Responsibility |
|--------|---------------|
| `packages` | List active packages (B2C/B2B) |
| `cafe-application` | Submit application, list mine, admin approve/reject (transactional, row-locked) |
| `orders` | Create order (max 7 items), validate availability via sweep-line, delivery, returns |
| `order-items` | Model + status enum (PENDING→COMPLETED) |

### Existing Constraints Relevant to Subscription

- `cafes.user_id` UNIQUE — one cafe per user
- `cafe_applications` partial unique index on `(user_id) WHERE status = 'PENDING'` — one pending application per user
- `cafe_applications` CHECK constraint enforces state machine: PENDING (all null) / APPROVED (all filled) / REJECTED (reason required)
- `rentals.order_item_id` UNIQUE — one rental per order item
- `return_inspections.rental_id` UNIQUE — one inspection per rental
- `orders.order_type` ENUM('PURCHASE', 'RENTAL') — no SUBSCRIPTION type
- `order_items.item_type` ENUM('PURCHASE', 'RENTAL') — no SUBSCRIPTION type
- `MAX_ORDER_ITEMS = 7` in `booking-date.policy.ts` and `create-order.dto.ts` — blocks Max package (9 games)
- Availability SQL uses sweep-line over `requested_period` DATERANGE
- Game locks acquired in ascending ID order via `SELECT ... FOR UPDATE`
- Timezone: Asia/Damascus for business dates

---

## 2. Discrepancies Between Existing Code and Review Document

| Area | Existing Code | Required by Feature | Gap |
|------|--------------|---------------------|-----|
| Subscription table | Does not exist | Required | New table needed |
| `orders.subscription_id` | Does not exist | Required FK | New column |
| `orders.week_number` | Does not exist | Required (1-4) | New column |
| `orders.scheduled_delivery_at` | Does not exist | Required TIMESTAMPTZ | New column |
| `orders.address_snapshot` | JSONB, exists | Reused for weekly orders | Compatible |
| Subscription state machine | Does not exist | PENDING→APPROVED→ACTIVE→COMPLETED/REJECTED/CANCELLED/EXPIRED | New domain logic |
| Expiration mechanism | Does not exist | Time-based (first_delivery_at - 24h) | New background job |
| Game selection persistence | Does not exist | Four weekly selections | New table or JSONB column |
| `MAX_ORDER_ITEMS = 7` | Hard limit | Max package needs 9 | Must be removed/relaxed for subscriptions |
| `rentals.status` | Removed | Must not be reintroduced | Compatible |
| Buffer period | Not implemented | No fixed buffer (confirmed rule 23) | Compatible |

---

## 3. Proposed ERD / Schema Changes

### 3.1 New Table: `subscriptions`

| Column | Type | Nullable | Constraints | Description |
|--------|------|----------|-------------|-------------|
| id | INTEGER | NO | PK, autoincrement | |
| user_id | INTEGER | NO | FK → users(id), RESTRICT | Customer who owns the subscription |
| package_id | INTEGER | NO | FK → packages(id), RESTRICT | Selected package (B2C or B2B) |
| cafe_id | INTEGER | YES | FK → cafes(id), RESTRICT | Required for B2B, NULL for B2C |
| status | VARCHAR(20) | NO | DEFAULT 'PENDING', CHECK in ('PENDING','APPROVED','ACTIVE','COMPLETED','REJECTED','CANCELLED','EXPIRED') | |
| first_delivery_at | TIMESTAMPTZ | YES | NULL until approved | First scheduled delivery |
| games_finalized_at | TIMESTAMPTZ | YES | NULL until all 4 weeks selected | Timestamp when selections complete |
| admin_approved_by | INTEGER | YES | FK → users(id), RESTRICT | Admin who approved |
| admin_approved_at | TIMESTAMPTZ | YES | | Approval timestamp |
| admin_rejection_reason | TEXT | YES | | Required if REJECTED |
| cancelled_by | INTEGER | YES | FK → users(id), RESTRICT | Admin who cancelled |
| cancelled_at | TIMESTAMPTZ | YES | | Cancellation timestamp |
| created_at | TIMESTAMPTZ | NO | DEFAULT NOW() | |
| updated_at | TIMESTAMPTZ | NO | DEFAULT NOW() | |

**CHECK constraints:**
- B2B: `cafe_id IS NOT NULL` when `package.kind = 'B2B'`
- B2C: `cafe_id IS NULL` when `package.kind = 'B2C'`
- REJECTED: `admin_rejection_reason IS NOT NULL AND btrim(admin_rejection_reason) <> ''`
- APPROVED/ACTIVE: `first_delivery_at IS NOT NULL`
- PENDING: `first_delivery_at IS NULL AND games_finalized_at IS NULL`

**Indexes:**
- `UNIQUE(user_id) WHERE status IN ('PENDING','APPROVED','ACTIVE')` — one active subscription per user
- Index on `(status, created_at)` for expiration job queries
- Index on `first_delivery_at` for expiration deadline queries

### 3.2 Table: `orders` Changes

| Column | Type | Nullable | Constraints |
|--------|------|----------|-------------|
| `subscription_id` | INTEGER | YES | FK → subscriptions(id), RESTRICT |
| `week_number` | SMALLINT | YES | CHECK (1 <= week_number AND week_number <= 4) |
| `scheduled_delivery_at` | TIMESTAMPTZ | YES | |

**Unique constraint:** `UNIQUE(subscription_id, week_number) WHERE subscription_id IS NOT NULL`

**Rationale:** `orders` already has `address_snapshot` (JSONB) which can be reused for weekly delivery address snapshots. No new address table needed.

### 3.3 Table: `order_items` — No Changes Needed

- `status` enum already supports the weekly order lifecycle
- `item_type = 'RENTAL'` is used for subscription weekly orders
- `requested_period` DATERANGE supports availability checking
- `quantity` supports > 1 copies per game

### 3.4 Table: `rentals` — No Schema Changes

- `order_item_id` UNIQUE already exists
- `start_date`, `due_date`, `actual_return_date` already exist
- **Important:** `deliver()` must be modified to UPDATE existing rental instead of INSERT when `subscription_id` is present (to avoid UNIQUE violation)

### 3.5 Weekly Selection Persistence — Decision

**Recommended: JSONB column on `subscriptions` named `weekly_selections`**

| Column | Type | Nullable | Description |
|--------|------|----------|-------------|
| `weekly_selections` | JSONB | YES | Array of 4 objects: `{ week_number, game_ids: [number] }` |

**Rationale:**
- Avoids creating a 5th table for a simple array of game IDs per week
- Selection is validated at finalization time against package rules
- Already finalized selections are immutable after deadline
- Simpler than a separate `subscription_weekly_selections` table with its own FKs and constraints

**Alternative rejected:** Separate `subscription_weekly_selections` table — adds unnecessary complexity for a write-once, read-many structure.

---

## 4. Subscription State Machine

```
┌─────────┐    approve    ┌──────────┐    finalize    ┌─────────┐
│ PENDING │ ─────────────►│ APPROVED │ ─────────────►│ ACTIVE  │
└─────────┘               │ (awaiting │               └────┬────┘
                          │  games)   │                   │
                          └──────────┘                    │ expire
                                                          │ (deadline passed)
                                                          ▼
                                                        ┌─────────┐
                                                        │ EXPIRED │
                                                        └─────────┘

ACTIVE ────────────────────────────────────────────────► COMPLETED
 (after week 4 delivered + all items COMPLETED)

Any state ── admin cancel ──► CANCELLED
PENDING ── admin reject ──► REJECTED
```

### States and Meanings

| State | Meaning | Blocks New Subscription | Releases Eligibility |
|-------|---------|------------------------|---------------------|
| `PENDING` | Submitted, awaiting admin approval | Yes | No |
| `APPROVED` | Admin approved (payment confirmed), customer must select games | Yes | No |
| `ACTIVE` | Games finalized, inventory reserved, weekly deliveries in progress | Yes | No |
| `COMPLETED` | All 4 weeks delivered and collected | No | Yes |
| `REJECTED` | Admin rejected | No | Yes |
| `CANCELLED` | Admin cancelled | No | Yes |
| `EXPIRED` | Deadline passed without game finalization | No | Yes |

### Allowed Transitions

| From → To | Trigger | Actor | Preconditions |
|-----------|---------|-------|---------------|
| PENDING → APPROVED | Approve subscription | Admin | User cafe approved if B2B; first_delivery_at set |
| PENDING → REJECTED | Reject subscription | Admin | Reason required |
| PENDING → CANCELLED | Cancel subscription | Admin | Any time before approval |
| APPROVED → ACTIVE | Finalize games | System (customer action) | All 4 weeks have game selections; deadline not passed; inventory available |
| APPROVED → EXPIRED | Auto-expire | System (background job) | Deadline passed; games not finalized |
| APPROVED → CANCELLED | Cancel subscription | Admin | Before game finalization |
| ACTIVE → COMPLETED | Complete subscription | System | Week 4 delivered; all order items COMPLETED |
| ACTIVE → CANCELLED | Cancel subscription | Admin | Any time (cancels remaining weeks) |

### States That Release User Eligibility

`COMPLETED`, `REJECTED`, `CANCELLED`, `EXPIRED` — the partial unique index on `user_id WHERE status IN ('PENDING','APPROVED','ACTIVE')` allows a new subscription.

### Important Distinction: APPROVED vs ACTIVE

- **APPROVED**: Admin has confirmed payment. Customer must still select games for all 4 weeks. No inventory is reserved. Subscription can still expire.
- **ACTIVE**: Games are finalized and inventory is reserved. Weekly deliveries are scheduled. Subscription cannot expire (it is already committed).

---

## 5. Expiration Mechanism

### Requirements

- Deadline = `first_delivery_at - 24 hours`
- Expires only `APPROVED` subscriptions where `games_finalized_at IS NULL`
- Must not expire `ACTIVE`, `COMPLETED`, `REJECTED`, `CANCELLED` subscriptions
- Must work without customer activity (background job)
- Must prevent race between finalization and expiration

### Recommended Solution: Scheduled Background Job

Since no queue infrastructure exists in the project, recommend the **smallest suitable solution**:

**Option A: NestJS Cron (recommended)**
- Add `@nestjs/schedule` dependency
- `SubscriptionExpirationService` with `@Cron()` running every 5 minutes
- Query: `SELECT * FROM subscriptions WHERE status = 'APPROVED' AND games_finalized_at IS NULL AND first_delivery_at - interval '24 hours' <= NOW()`
- Process in transaction with `FOR UPDATE` lock on subscription row
- Update status to `EXPIRED`

**Option B: Database-level scheduled event (PostgreSQL pg_cron)**
- Requires superuser or pg_cron extension
- Less portable, harder to test

**Recommendation:** Option A (NestJS Cron) — minimal new dependency, integrates with existing NestJS module structure, testable.

### Race Condition Prevention

```
BEGIN;
SELECT * FROM subscriptions WHERE id = $id FOR UPDATE;
-- If status = 'ACTIVE' (games finalized between job query and lock), skip
-- If status = 'APPROVED' and deadline passed, set status = 'EXPIRED'
COMMIT;
```

### Timezone Behavior

- `first_delivery_at` stored as TIMESTAMPTZ
- Deadline calculation in SQL: `first_delivery_at - interval '24 hours'`
- Comparison against `NOW()` (UTC) — correct because TIMESTAMPTZ is timezone-aware
- Asia/Damascus business dates preserved for delivery scheduling (application logic converts to/from Damascus timezone for display)

---

## 6. Weekly Order Relationship

### Four Weekly Orders

On ACTIVE transition, create exactly 4 orders:

| Field | Value |
|-------|-------|
| `subscription_id` | FK to subscription |
| `week_number` | 1, 2, 3, or 4 |
| `scheduled_delivery_at` | first_delivery_at, +7d, +14d, +21d |
| `order_type` | 'RENTAL' |
| `status` | 'PENDING' |
| `address_snapshot` | Copy from subscription's address (customer can change before finalization) |
| `user_id` | Same as subscription user |

### D+28 Final Collection

- **No fifth weekly order** is created
- Week 4 order includes the games for the final week
- After week 4 delivery and customer return, `completeRental()` is called as usual
- The `rentals.actual_return_date` + order item `COMPLETED` marks the end
- Subscription transitions to `COMPLETED` when all 4 weekly order items are `COMPLETED`

### Uniqueness

`UNIQUE(subscription_id, week_number) WHERE subscription_id IS NOT NULL` prevents duplicate weekly orders from retries.

---

## 7. Concurrency and Integrity Strategy

### 7.1 Two Subscriptions for Same User

**Mechanism:** Partial unique index:
```sql
CREATE UNIQUE INDEX subscriptions_one_active_per_user
ON subscriptions (user_id) WHERE status IN ('PENDING', 'APPROVED', 'ACTIVE');
```

**Race handling:** If two concurrent subscription creation requests arrive, the second gets a unique violation → `409 Conflict`.

### 7.2 Duplicate Weekly Orders

**Mechanism:** Unique constraint on `(subscription_id, week_number) WHERE subscription_id IS NOT NULL`.

**Race handling:** Retry after unique violation → idempotent, returns existing order.

### 7.3 Duplicate Approval

**Mechanism:** Row lock (`FOR UPDATE`) on subscription row in approval transaction. Check status = 'PENDING' before approving. Second approver sees non-PENDING → `409 Conflict`.

### 7.4 Expiration Racing with Finalization

**Mechanism:** Both expiration job and finalization use `SELECT ... FOR UPDATE` on the subscription row. Whichever acquires the lock first wins:
- Expiration job locks first: sets EXPIRED, finalization fails (not APPROVED)
- Finalization locks first: sets ACTIVE, expiration job skips (not APPROVED)

### 7.5 Two Customers Reserving Last Copy

**Mechanism:** Existing `OrderInventoryService.validateAvailability()` already:
- Locks game rows in ascending ID order (`ORDER BY id FOR UPDATE`)
- Recalculates peak concurrency after acquiring locks
- Uses sweep-line algorithm for date-range overlap

**Extension:** Subscription finalization reuses this same inventory validation path.

---

## 8. Existing System Compatibility

### 8.1 `MAX_ORDER_ITEMS = 7` Must Be Relaxed

**Problem:** `CreateOrderDto.items` is limited to `MAX_ORDER_ITEMS = 7`. The Max B2B package allows 9 games per week.

**Solution:** Create a separate `CreateSubscriptionDto` that does NOT use `MAX_ORDER_ITEMS`. Package-specific limits (`games_per_week`) are enforced in subscription validation, not in a global DTO limit.

**Do NOT change** `MAX_ORDER_ITEMS` for regular orders — it remains a valid safeguard for one-off rentals.

### 8.2 Order Creation

Existing `OrdersService.create()` uses `CreateOrderDto` with validation, pricing, coupons. Subscription weekly orders must **not** go through this path because:
- They should not be charged rental fees (unit_price = 0)
- Coupons should not apply
- The 7-item limit doesn't apply
- They are created in bulk (4 orders at once) on ACTIVE transition

**New code path:** `SubscriptionService.finalizeGames()` creates 4 orders directly via repository, bypassing `OrdersService.create()`.

### 8.3 Delivery and Rental Creation

Existing `deliver()` in `OrderInventoryService` calls `createRental(item.id, start, due, transaction)` which always INSERTs. For subscription weekly orders, a rental may already exist (pre-created at finalization).

**Required change:** Modify `deliver()` to check if a rental already exists for the order item. If yes, UPDATE start_date/due_date. If no, INSERT.

### 8.4 Return Completion

Existing `completeRental()` requires `return_inspections` record matching quantity. This works unchanged for subscription weekly orders.

### 8.5 Inventory Reservation Algorithm

Existing `getPeakReservations()` (sweep-line) already handles:
- Future reservations via `requested_period` DATERANGE
- DELIVERED items (active rentals)
- DELIVERING items
- PURCHASE items (permanent reduction)

**No changes needed** to the core algorithm. Subscription finalization calls the same validation.

### 8.6 Cafe Application Approval

Existing `cafe-applications.service.ts` already:
- Validates user doesn't own a cafe
- Creates cafe in transaction
- Marks application APPROVED with cafe_id
- Row-locks to prevent concurrent approvals

**No changes needed.** Subscription B2B eligibility check simply queries `cafes.user_id = $userId`.

### 8.7 DTO Global Maximum

The 7-item limit in `CreateOrderDto` is separate from subscription validation. Subscription DTOs enforce `games_per_week` per week, not a global item count.

---

## 9. Migration Sequence

| Order | Migration | Description |
|-------|-----------|-------------|
| 1 | `create-subscriptions.ts` | Create `subscriptions` table with all columns, FKs, CHECK constraints, partial unique index |
| 2 | `add-subscription-columns-to-orders.ts` | Add `subscription_id`, `week_number`, `scheduled_delivery_at` to `orders`; add unique constraint on `(subscription_id, week_number)` |

**Rollback order:** Reverse (2, then 1).

---

## 10. API Impact Overview

| Endpoint | Method | Role | Description |
|----------|--------|------|-------------|
| `POST /subscriptions` | POST | CUSTOMER | Create subscription (PENDING), select package, first delivery date, address |
| `GET /subscriptions` | GET | CUSTOMER | List my subscriptions |
| `GET /subscriptions/:id` | GET | CUSTOMER | Get subscription details |
| `PATCH /subscriptions/:id/weeks/:weekNumber/games` | PATCH | CUSTOMER | Select/modify games for a week (before 24h cutoff) |
| `PATCH /admin/subscriptions/:id/approve` | PATCH | ADMIN | Approve: set APPROVED, set first_delivery_at |
| `PATCH /admin/subscriptions/:id/reject` | PATCH | ADMIN | Reject: set REJECTED with reason |
| `PATCH /admin/subscriptions/:id/cancel` | PATCH | ADMIN | Cancel: set CANCELLED |
| `GET /admin/subscriptions` | GET | ADMIN | List all subscriptions (admin) |

---

## 11. Risks and Unresolved Questions

| Risk | Mitigation |
|------|------------|
| Expiration job not running (process crash) | Use NestJS Schedule with persistent cron; consider fallback check on subscription read |
| Customer never finalizes games, subscription stays APPROVED forever | Expiration job runs every 5 minutes; deadline is absolute |
| Inventory changes between APPROVED and ACTIVE | Re-validate inventory inside finalization transaction |
| `deliver()` creating duplicate rental for subscription orders | Modify `deliver()` to UPDATE existing rental |
| Partial unique index on `user_id` with multiple statuses | Ensure index covers exactly PENDING/APPROVED/ACTIVE |
| Timezone drift in expiration calculation | Use TIMESTAMPTZ and SQL-level `NOW()` comparison |

### Unresolved (require product decision)

1. Should `APPROVED` → `ACTIVE` be triggered by customer action (finalize games) or automatic at deadline?
   - Per rule 9-10: Customer selects games after approval; ACTIVE when finalized.
2. What happens to paid subscription if customer never finalizes and it EXPIRES? (No refund tracking required per rule 20)
3. Can customer change delivery address after ACTIVE? (Rule 29 says can change; need to define if address snapshot is immutable after ACTIVE)

---

## Proposed Design Summary

### Schema
- **New `subscriptions` table** with state machine (PENDING/APPROVED/ACTIVE/COMPLETED/REJECTED/CANCELLED/EXPIRED), FKs to user/package/cafe, timestamps for first delivery and game finalization
- **`orders` gets `subscription_id`, `week_number`, `scheduled_delivery_at`** with unique constraint on `(subscription_id, week_number)`
- **`weekly_selections` JSONB** on subscriptions for the 4 weekly game arrays
- **No changes to `order_items`, `rentals`, `return_inspections`** — existing schemas are compatible

### State Machine
PENDING → (admin approve: sets admin_approved_at + selection_deadline_at) → APPROVED → (customer finalizes games + selects delivery date) → ACTIVE → (week 4 completed) → COMPLETED  
PENDING → (admin reject) → REJECTED  
Any → (admin cancel) → CANCELLED  
APPROVED → (selection_deadline_at passed, games/delivery not complete) → EXPIRED

### Expiration
Background cron job every 5 minutes, row-locked transaction, expires APPROVED subscriptions where `selection_deadline_at <= NOW()` AND (`games_finalized_at IS NULL` OR `first_delivery_at IS NULL`).

`selection_deadline_at = admin_approved_at + deadline_period` (e.g., 48 hours, configurable).

### Concurrency
- Partial unique index for one active subscription per user
- Row locks (`FOR UPDATE`) on subscription state transitions
- Unique constraint on `(subscription_id, week_number)`
- Existing game row locks for inventory validation

### Compatibility
- `MAX_ORDER_ITEMS = 7` remains for regular orders; subscription DTOs bypass it
- `deliver()` modified to UPDATE existing rental for subscription orders
- Existing sweep-line availability algorithm reused unchanged
- Cafe application approval flow reused unchanged


---

## 12. Confirmed Business Decision: Approval-Based Expiration Deadline

**Decision:** APPROVED → EXPIRED uses an independent deadline starting from admin approval time, NOT `first_delivery_at - 24 hours`.

### Rationale

- Customer selects the first delivery date **only after** completing all four weekly game selections
- Expiration deadline starts at `admin_approved_at`, giving the customer a fixed window to complete both game selection and delivery date selection
- `first_delivery_at` is set by the customer after game finalization, must be ≥ `games_finalized_at + 24 hours`
- The 24-hour modification cutoff still applies per individual week's games and delivery address

### 12.1 Updated Database Schema — `subscriptions` Table (CHANGED)

| Column | Type | Nullable | Constraints | Description |
|--------|------|----------|-------------|-------------|
| admin_approved_at | TIMESTAMPTZ | YES | NULL until approved | Timestamp when admin approved |
| selection_deadline_at | TIMESTAMPTZ | YES | NULL until approved | `admin_approved_at + deadline_period` |
| games_finalized_at | TIMESTAMPTZ | YES | NULL until all 4 weeks selected | When customer completed all game selections |
| first_delivery_at | TIMESTAMPTZ | YES | NULL until customer selects | First scheduled delivery (>= games_finalized_at + 24h) |

**CHECK constraints (updated):**
- APPROVED: `admin_approved_at IS NOT NULL AND selection_deadline_at IS NOT NULL`
- ACTIVE: `games_finalized_at IS NOT NULL AND first_delivery_at IS NOT NULL`
- REJECTED: `admin_rejection_reason IS NOT NULL AND btrim(admin_rejection_reason) <> ''`
- PENDING: `admin_approved_at IS NULL AND selection_deadline_at IS NULL AND games_finalized_at IS NULL AND first_delivery_at IS NULL`
- Delivery window: `first_delivery_at IS NULL OR games_finalized_at IS NULL OR first_delivery_at >= games_finalized_at + interval '24 hours'`

**Indexes (updated):**
- Index on `(status, selection_deadline_at)` for expiration job queries

### 12.2 Updated API Contract (CHANGED)

| Endpoint | Method | Role | State | Description |
|----------|--------|------|-------|-------------|
| `POST /subscriptions` | POST | CUSTOMER | — | Create PENDING subscription (package, address) |
| `PATCH /subscriptions/:id/weeks/:weekNumber/games` | PATCH | CUSTOMER | APPROVED | Select/modify games for a week (before deadline) |
| `PATCH /subscriptions/:id/delivery-schedule` | PATCH | CUSTOMER | APPROVED + games finalized | Select first delivery date (>= games_finalized_at + 24h) |
| `GET /subscriptions` | GET | CUSTOMER | — | List my subscriptions |
| `GET /subscriptions/:id` | GET | CUSTOMER | — | Get subscription details |
| `PATCH /admin/subscriptions/:id/approve` | PATCH | ADMIN | PENDING | Approve: set `admin_approved_at` and `selection_deadline_at` |
| `PATCH /admin/subscriptions/:id/reject` | PATCH | ADMIN | PENDING | Reject: set REJECTED with reason |
| `PATCH /admin/subscriptions/:id/cancel` | PATCH | ADMIN | Any non-terminal | Cancel: set CANCELLED |
| `GET /admin/subscriptions` | GET | ADMIN | — | List all subscriptions |

**Rejection conditions for `PATCH /subscriptions/:id/weeks/:weekNumber/games`:**
- Subscription not in APPROVED state
- Deadline passed (`selection_deadline_at <= NOW()`)
- Invalid tier selection (exceeds max_c_games)
- Wrong number of games (not exactly games_per_week)

**Rejection conditions for `PATCH /subscriptions/:id/delivery-schedule`:**
- Subscription not in APPROVED state
- Games not yet finalized (`games_finalized_at IS NULL`)
- `first_delivery_at < games_finalized_at + 24 hours`
- Deadline passed

### 12.3 Migration Sequence (Updated)

| Order | Migration | Description |
|-------|-----------|-------------|
| 1 | `create-subscriptions.ts` | Create `subscriptions` table with all columns including `admin_approved_at`, `selection_deadline_at`, `games_finalized_at`, `first_delivery_at`, CHECK constraints, partial unique index |
| 2 | `add-subscription-columns-to-orders.ts` | Add `subscription_id`, `week_number`, `scheduled_delivery_at` to `orders`; add unique constraint on `(subscription_id, week_number)` |

**Rollback order:** Reverse (2, then 1).

### 12.4 Summary of Changes from Original Design

| Aspect | Original Design | Updated Design |
|--------|----------------|----------------|
| Expiration trigger | `first_delivery_at - 24 hours` | `selection_deadline_at` (= `admin_approved_at + deadline_period`) |
| `first_delivery_at` | Set at approval time | Set by customer after game finalization |
| `games_finalized_at` | Not tracked | New column tracking game selection completion |
| ACTIVE preconditions | Games finalized | Games finalized AND delivery date selected |
| Delivery date constraint | None | `first_delivery_at >= games_finalized_at + 24h` |
| API flow | One-step finalize | Two-step: games → delivery date |
---

**STOP — Waiting for explicit approval before implementing anything.**

No files have been modified. No migrations have been created. No database changes have been made. Only this design document (`SUBSCRIPTION_IMPLEMENTATION_PLAN.md`) and the earlier `claude.md` and `SUBSCRIPTION_FEATURE_REVIEW.md` exist as new files.

Please review the design above and confirm approval to proceed with implementation.