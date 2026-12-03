# Subscription Feature — Comprehensive Architectural Review

**Project:** Kart-Nard (Board Game Rental Platform)  
**Status:** Investigation & Analysis Only — No code changes made  
**Date:** 2026-12-02  
**Reviewer:** Senior Backend Engineer / System Architect

---

## A. Current Architecture

### Existing Modules & Their Responsibilities

| Module | Responsibility | Key Tables | Status |
|--------|---------------|------------|--------|
| orders | Order creation, validation, inventory checks, delivery, returns | orders, order_items, rentals, return_inspections | Implemented |
| order-items | Order item models & status enum | order_items | Implemented |
| packages | Subscription package definitions (B2C/B2B) | packages | Implemented |
| cafe-application | B2B cafe onboarding: apply → approve/reject → create cafe | cafe_applications | Implemented |
| cafe | Cafe records linked to users | cafes | Implemented |
| games | Game catalog with tiers (A/B/C) and stock | games, game_media, media | Implemented |
| auth | Session-based auth, user roles (CUSTOMER/ADMIN) | users, roles | Implemented |
| notifications | Notification storage | notifications | Table only, no service/module visible |

### Order Flow (Current)

1. Customer calls `POST /orders` with `CreateOrderDto` (max 7 items)
2. `OrdersService.create()` validates dates, locks games in ID order, checks availability via `getPeakReservations()` (sweep-line algorithm)
3. Creates order (status PENDING) + order items (status PENDING)
4. Delivery: `deliver()` creates a Rental record with `start_date` and `due_date`, increments `games.rented_quantity`
5. Return: `recordReturn()` decrements `rented_quantity`, optionally decrements `stock_quantity` for damaged copies
6. Inspection: `completeRental()` requires a return_inspection record matching quantity
7. Order item status is the operational lifecycle source of truth
8. `rentals.status` column was REMOVED (migration `20261201201239`)

### Cafe Application Flow (Current - B2B Onboarding)

1. Customer calls `POST /cafe-applications` with cafe details + B2B package_id
2. Validates: package is ACTIVE B2B, user doesn't already own a cafe, no duplicate PENDING application
3. Creates `cafe_applications` record with status PENDING
4. Admin calls `PATCH /admin/cafe-applications/:id/approve` — inside transaction:
   - Locks application row (FOR UPDATE)
   - Checks user is still ACTIVE
   - Creates `cafes` record copying application details + user_id
   - Marks application APPROVED with cafe_id, reviewed_by, reviewed_at
5. Admin calls `PATCH /admin/cafe-applications/:id/reject` — inside transaction
6. No notifications sent on approve/reject

### Inventory & Availability (Current)

- Games have `stock_quantity` and `rented_quantity` with CHECK constraint `rented_quantity <= stock_quantity`
- `getPeakReservations()` uses a sweep-line algorithm over DATERANGE intervals
- Considers: PENDING/CONFIRMED/PREPARING rentals with future dates, DELIVERED rentals (active), DELIVERING items, PURCHASE items
- Uses `SELECT ... FOR UPDATE` on game rows in ascending ID order
- Timezone: Asia/Damascus for business dates

### Authorization (Current)

- `CustomerOrdersGuard`: requires `user.role === 'CUSTOMER'`
- `AdminOrdersGuard`: requires `user.role === 'ADMIN'`
- No cafe-owner role exists; cafe owners remain CUSTOMER users
- Session-based auth via `req.session.userId`

### Order Item Statuses (Current)

```
PENDING → CONFIRMED → PREPARING → DELIVERING → DELIVERED → COMPLETED
```

### Order Statuses (Current)

```
PENDING → CONFIRMED → PROCESSING → DELIVERING → DELIVERED → COMPLETED
```

---

## B. Confirmed Compatible Decisions

| # | Decision | Compatibility Evidence |
|---|----------|------------------------|
| 1 | Two roles only (customer, admin) | AuthService confirms CUSTOMER/ADMIN roles; guards enforce them |
| 2 | No separate cafe-owner role | CafeApplicationsService confirms cafe owners remain CUSTOMER |
| 3 | B2B requires approved cafe linked via `cafes.user_id` | Migration adds user_id with UNIQUE constraint |
| 4 | `cafe_applications` table separate from `cafes` | Migration exists with full lifecycle |
| 5 | Admin approval/reject inside transaction | CafeApplicationsService uses `this.db.transaction()` |
| 6 | Lock before approve/reject to prevent concurrent reviews | `lockById()` with `FOR UPDATE` in repository |
| 7 | At most one PENDING application per user | Partial unique index `cafe_applications_one_pending_per_user` |
| 8 | Approved apps create cafe record linked to user | `createCafeFromApplication()` copies details + user_id |
| 9 | Rejected apps do NOT create cafe records | `markRejected()` only updates application status |
| 10 | `rentals.status` removed; `order_items.status` is source of truth | Migration removed status column |
| 11 | Order item lifecycle matches requirements | Enum exists; order-policy.ts defines transitions |
| 12 | Sweep-line availability algorithm with DATERANGE | `availability.sql.ts` implements peak concurrency |
| 13 | Game locks in ascending ID order | `lockGames()` uses `ORDER BY id FOR UPDATE` |
| 14 | Asia/Damascus timezone for business dates | `booking-date.policy.ts` constant |
| 15 | Packages table with B2C/B2B, games_per_week, max_c_games | Migration exists |
| 16 | Games have subscription_tier (A/B/C) | Migration exists |
| 17 | No payment gateway — admin approval = payment confirmation | No payment-related code in codebase |
| 18 | Notifications table exists | Migration exists |
| 19 | Return inspections with unique constraint on rental_id | Migration exists |

---

## C. Conflicts and Risks

### C.1. Missing Subscription Module Entirely

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| Entire codebase | No `subscriptions` table, no subscription service/controller/DTOs | The subscription feature does not exist yet — must be built from scratch | Critical | Create subscriptions module with table, service, controller, DTOs |

### C.2. `orders.subscription_id` Column Missing

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `orders` table | No `subscription_id` FK, no `week_number`, no `scheduled_delivery_date` | Cannot link weekly orders to subscriptions | Critical | Add columns via migration |

### C.3. `MAX_ORDER_ITEMS = 7` vs Max Package (9 games)

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `booking-date.policy.ts` line 4, `create-order.dto.ts` line 49 | `MAX_ORDER_ITEMS = 7` enforced on `CreateOrderDto.items` | The Max B2B package allows 9 games per week — cannot use `CreateOrderDto` for subscription orders | High | Create separate `CreateSubscriptionDto` without the 7-item limit |

### C.4. No `week_number` or `scheduled_delivery_date` on Orders

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `orders` table | No fields to identify which week of a subscription an order belongs to | Cannot implement weekly delivery scheduling | Critical | Add `subscription_id`, `week_number`, `scheduled_delivery_date` via migration |

### C.5. No Unique Constraint on `(subscription_id, week_number)`

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `orders` table | No constraint preventing duplicate weekly orders | Retry could create duplicate orders for the same week | High | Add unique constraint via migration |

### C.6. No Subscription-Specific Pricing Logic

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `order-pricing.service.ts` | Pricing logic assumes regular order pricing | Subscription items should not be charged regular rental fees; subscription price counted once monthly, not 4x | High | Create subscription pricing logic with unit_price = 0 for subscription order items |

### C.7. No B2B Eligibility Check on Subscription Creation

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| Orders service | No check that user has approved cafe before allowing B2B package | Customers could subscribe to B2B packages without approved cafe | High | Add eligibility validation in subscription service |

### C.8. No Admin Approval Workflow for Subscriptions

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| Entire codebase | No admin approve/reject endpoints for subscriptions | Subscriptions would activate immediately without payment confirmation | Critical | Create subscription approval endpoints with admin guard |

### C.9. No Notification on Cafe Application Approve/Reject

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `cafe-applications.service.ts` | `approve()` and `reject()` do not create notification records | Users are not notified when their application is reviewed | Medium | Add notification creation inside the approve/reject transactions |

### C.10. `deliver()` Creates New Rental Record

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `order-inventory.service.ts` line 67 | `createRental(item.id, start, due, transaction)` always inserts | If subscriptions pre-create Rentals, a subsequent `deliver()` call would violate `UNIQUE(order_item_id)` | High | Modify `deliver()` to update existing Rental instead of inserting |

### C.11. No Buffer Logic in Availability Calculations

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `availability.sql.ts` | No 2-day buffer after `actual_return_date` | Games could be double-booked during inspection/cleaning period | High | Add buffer to availability calculation for returned items |

### C.12. `rented_quantity` Semantics Unclear for Future Reservations

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `games.rented_quantity` | Currently incremented at delivery time, not at booking time | Future subscription reservations don't affect `rented_quantity` until delivery | Medium | Document semantics; availability SQL is authoritative |

### C.13. Purchases Don't Check Future Reservations

| Affected | Description | Impact | Severity | Solution |
|----------|-------------|--------|----------|----------|
| `recordPurchase()` | Decrements `stock_quantity` without checking future reservations | A purchase could permanently remove a copy that has future subscription reservations | Medium | Add availability check before allowing purchase |

---

## D. Database Changes Required

| # | Table | Change | Reason |
|---|-------|--------|--------|
| 1 | New: `subscriptions` | id, user_id, package_id, cafe_id (nullable), status, first_delivery_date, admin_approved_by, admin_approved_at, admin_rejection_reason, timestamps | Links customer, package, cafe (B2B) |
| 2 | `orders` | Add `subscription_id` (nullable FK), `week_number` (1-4), `scheduled_delivery_date` | Link weekly orders to subscriptions |
| 3 | `orders` | Add unique constraint on `(subscription_id, week_number)` where subscription_id IS NOT NULL | Prevent duplicate weekly orders |

### No Changes Needed (Already Present)

`packages`, `cafes.user_id`, `cafe_applications`, `games.subscription_tier`, `order_items.status`, `rentals`, `return_inspections` — all exist and are compatible.

---

## E. API Contract

### E.1. Subscription Creation

| Field | Value |
|-------|-------|
| Method | POST |
| Path | `/subscriptions` |
| Role | CUSTOMER |
| Request DTO | `CreateSubscriptionDto` |
| Response | Subscription summary + 4 weekly order references |
| Validation | Package must be ACTIVE; B2B requires approved cafe; exactly `games_per_week` games per week; Tier C ≤ `max_c_games`; first delivery: tomorrow ≤ date ≤ today + 7 days |
| Rejection | Inactive package; B2B without approved cafe; wrong game count; exceeds Tier C limit; invalid delivery date |

### E.2. Weekly Game Modification

| Field | Value |
|-------|-------|
| Method | PATCH |
| Path | `/subscriptions/:subscriptionId/weeks/:weekNumber/games` |
| Role | CUSTOMER (owner only) |
| Validation | ≥ 24 hours before scheduled delivery; new game tier allowed by package; total games preserved; Tier C limit preserved; replacement available |
| Rejection | Within 24-hour cutoff; unauthorized user; invalid tier; exceeds Tier C limit; insufficient inventory |

### E.3. Admin Approve Subscription

| Field | Value |
|-------|-------|
| Method | PATCH |
| Path | `/admin/subscriptions/:id/approve` |
| Role | ADMIN |
| Validation | Subscription must be PENDING; re-validate inventory inside transaction; create 4 weekly orders inside transaction; idempotent |
| Rejection | Not PENDING; already approved/rejected; inventory unavailable |

### E.4. Admin Reject Subscription

| Field | Value |
|-------|-------|
| Method | PATCH |
| Path | `/admin/subscriptions/:id/reject` |
| Role | ADMIN |
| Validation | Subscription must be PENDING; reason required and non-empty; idempotent |
| Rejection | Not PENDING; already approved/rejected; missing/empty reason |

### E.5. Delivery Management (Admin)

| Field | Value |
|-------|-------|
| Method | PATCH |
| Path | `/admin/orders/:orderId/deliver` |
| Role | ADMIN |
| Validation | Order item must be in PREPARING or DELIVERING state; update existing Rental for subscription orders |
| Rejection | Invalid status transition |

### E.6. Return & Inspection

| Field | Value |
|-------|-------|
| Method | POST/PATCH |
| Path | `/admin/rentals/:rentalId/return`, `/admin/rentals/:rentalId/inspect` |
| Role | ADMIN |
| Validation | One inspection per rental (UNIQUE exists); good_quantity + damaged_quantity = order_item.quantity |
| Rejection | Duplicate inspection; quantity mismatch |

---

## F. Inventory and Buffer Analysis

### F.1. Reservation Sources of Truth

| Source | Table | Status Condition | Period |
|--------|-------|-----------------|--------|
| Future subscription reservations | order_items + orders | PENDING, CONFIRMED, PREPARING | requested_period |
| Regular future rentals | order_items + rentals | PENDING, CONFIRMED, PREPARING with future dates | requested_period |
| Delivered, still with customer | order_items + rentals | DELIVERED, actual_return_date IS NULL | [today, due_date] |
| Returned, in inspection buffer | order_items + rentals + return_inspections | DELIVERED, actual_return_date IS NOT NULL | [actual_return_date, actual_return_date + 2 days] |
| Purchases (permanent) | order_items | PURCHASE, not COMPLETED | [today, ∞) |
| Dispatching (in transit) | order_items | DELIVERING | [today, receipt_date + duration] |

**No double-counting:** `order_items` is the primary source; `rentals` provides dates only; `exclude_item_id` prevents self-conflict.

### F.2. Sweep Line Algorithm (Already Implemented)

The existing `AVAILABILITY_SQL` correctly implements half-open intervals `[start, end)`, start event `+quantity`, end event `-quantity`, and peak concurrency = max cumulative quantity. Rule: `peak_reserved + requested_quantity <= stock_quantity`.

### F.3. Numerical Example: Peak Concurrency

**Game:** Monopoly, `stock_quantity = 2`, `subscription_tier = 'A'`

| Reservation | Interval | Quantity |
|-------------|----------|----------|
| Rental #1 (customer A) | [D1, D1+7) | 1 |
| Rental #2 (customer B, week 2) | [D1+7, D1+14) | 1 |
| Subscription week 1 (customer C) | [D1, D1+7) | 1 |

**Timeline sweep:** Day D1: +1 + 1 = 2 copies used. Day D1+7: -1 -1 +1 = 1 copy used.
**Peak concurrency = 2** = stock_quantity → **Rejected** (no room for another reservation).

**With 2-day buffer:** If Rental #1 returned on D1+7, buffer makes it unavailable until D1+9. Customer C cannot reserve for week 2 starting D1+7 if only 2 copies exist, because buffer overlaps.

### F.4. Buffer Analysis by Case

| Case | Scenario | Buffer Start | Buffer End | Impact on Next Delivery |
|------|----------|-------------|------------|------------------------|
| 1 | On-time return (D+7) | D+7 | D+9 | Next delivery D+7 conflicts — need 2nd copy |
| 2 | Late return (collected D+10) | D+10 | D+12 | Next delivery D+7 definitely conflicts |
| 3 | Return not recorded | N/A (still with customer) | N/A | Copy remains unavailable indefinitely |
| 4 | Damaged copy | D+7 | D+9 (then removed from stock) | Future reservations at risk |
| 5 | Same game consecutive weeks | Week 1: [D, D+7), buffer [D+7, D+9) | Week 2: [D+7, D+14) | Overlap D+7 to D+9 — need 2+ copies |
| 6 | Collect old + deliver new same day | Buffer starts at collection | Buffer end +2 | Delivery of new set needs separate copy from buffer copy |

### F.5. Concurrency Scenarios

| Scenario | Risk | Mitigation |
|----------|------|------------|
| Two customers reserve last copy simultaneously | Race condition | `SELECT ... FOR UPDATE` on game rows; revalidate after lock |
| Admin approves subscription while inventory changed | Stale availability | Revalidate inside approval transaction |
| Customer modifies game within 24-hour cutoff | Timing check | Server-side time check at request execution |
| Purchase invalidates future reservation | Data integrity | Check future reservations before allowing purchase |

### F.6. Recommended Buffer Design

**Buffer is NOT simply `due_date + 2`.** It must be:

```
effective_unavailable_until = COALESCE(actual_return_date, due_date) + 2 days
```

If `actual_return_date` is NULL (not yet returned), the game is unavailable from `today` through `due_date` and beyond until physically returned.

**Data needed:** `rentals.actual_return_date` (exists), `rentals.due_date` (exists).
**Buffer duration:** Configurable (default 2 days), stored in config or system settings.

---

## G. Pending Business Decisions (Requiring Your Approval)

| # | Decision | Options | Consequences |
|---|----------|---------|--------------|
| 1 | Inventory hold while awaiting admin approval? | A: Reserve at submission | B: Reserve only at approval | A: Inventory blocked; B: Customer may find games gone |
| 2 | Re-validate inventory at admin approval? | Yes / No | Yes: Safe but may reject; No: Risk of selling unavailable |
| 3 | Subscription duration: 28 days or calendar month? | 28 days (4×7) or calendar month | Affects renewal logic, billing, delivery scheduling |
| 4 | Fifth visit to collect 4th week's games? | Yes (D+28) or No | Affects inventory planning, customer experience |
| 5 | Policy when first delivery < 24 hours away? | Block modifications or allow | Affects modification endpoint behavior |
| 6 | Timezone for delivery dates? | Asia/Damascus (existing) or UTC | Affects date arithmetic, DST handling |
| 7 | Delivery dates: Date or DateTime? | Date only (existing) or DateTime | Date only is simpler; DateTime allows precise cutoff times |
| 8 | Late return policy? | Buffer from actual return, notify, charge fee? | Affects inventory availability, customer satisfaction |
| 9 | No replacement game available? | Cancel item, postpone delivery, offer credit? | Requires business policy decision |
| 10 | Multiple modifications before cutoff? | Allow unlimited or limit to N | Affects complexity, inventory churn |
| 11 | Multiple B2B subscriptions per user? | One (tied to one cafe) or multiple | Affects data model, business logic |
| 12 | `cafe_games` independent of subscription games? | Yes or No | Affects whether cafe can stock games separately |
| 13 | Delivery address change between weeks? | Fixed or changeable | Affects order snapshot logic |
| 14 | Cancellation after admin approval? | Allowed with refund, not allowed, partial | Affects business logic, financial handling |
| 15 | When can subscription be renewed? | After final collection + inspection + buffer | Affects renewal eligibility logic |
| 16 | Final buffer policy? | Fixed 2 days, configurable, or per-game | Affects availability calculations |

---

## H. Test Plan

### Unit Tests

| Test | Description |
|------|-------------|
| Validate package game count | Exactly `games_per_week` games per week, not up to |
| Validate Tier C limit | Tier C games ≤ `max_c_games` per week |
| Validate B2B eligibility | B2B package requires approved cafe |
| Validate delivery date window | Tomorrow ≤ date ≤ today + 7 days |
| Validate 24-hour modification cutoff | Server time check at request execution |
| Sweep-line peak concurrency | Multiple overlapping intervals |
| Idempotent approval | Second approval returns conflict |
| Idempotent rejection | Second rejection returns conflict |

### Integration Tests

| Test | Description |
|------|-------------|
| Create subscription with 9 items (Max package) | Bypasses MAX_ORDER_ITEMS=7 limit |
| Create 4 weekly orders without duplicates | Unique (subscription_id, week_number) |
| Transaction rollback on partial creation | Failure mid-subscription leaves no orphan records |
| Admin approves same subscription twice | Second attempt returns 409 |
| Customer accesses another customer's subscription | Returns 403/404 |
| Two concurrent requests for last copy | One succeeds, one gets conflict |
| Reserve same game consecutive weeks | Needs 2+ copies due to buffer overlap |
| Late return affects availability | Buffer extends unavailability |
| Damaged copy reduces inventory | Future bookings fail closed |
| Game unavailable while awaiting approval | Approval rejected with conflict |
| Concurrent game replacement | Serialized via locks |
| Purchase invalidates future reservation | Purchase rejected if future reservations exist |
| Subscription not completable before final inspection | COMPLETED blocked until all items inspected |

### Concurrency Tests

| Test | Description |
|------|-------------|
| Two simultaneous approves of same subscription | Row lock serializes; second sees non-PENDING |
| Two customers reserve last copy simultaneously | Game row lock serializes; revalidate after lock |
| Modify game while delivery in progress | Status transition validation prevents conflict |

---

## I. Proposed Implementation Plan

### Phase 1: Database Schema

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| Create `subscriptions` table | packages, cafes, users tables exist | New subscriptions table; add subscription_id, week_number, scheduled_delivery_date to orders; unique constraint | None | Migration must not break existing orders | Migration up/down test |

### Phase 2: Subscription Service & DTOs

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| CreateSubscriptionDto, service, validation logic | Phase 1 | None | POST /subscriptions | Package rule validation must not affect regular orders | Unit + integration tests |

### Phase 3: Admin Approval/Rejection

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| Approve/reject endpoints with inventory revalidation | Phase 2 | None | PATCH /admin/subscriptions/:id/approve\|reject | Inventory may have changed since submission | Integration + concurrency tests |

### Phase 4: Weekly Order Generation

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| Create 4 weekly orders on approval | Phase 3 | None | None (internal) | Partial creation on failure; idempotency | Transaction rollback tests |

### Phase 5: Game Modification

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| PATCH /subscriptions/:id/weeks/:week/games | Phase 2 | None | New endpoint | 24-hour cutoff timing; inventory revalidation | Unit + integration tests |

### Phase 6: Delivery Integration

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| Update `deliver()` to update existing Rental for subscription orders | Phase 4 | None | Modify existing PATCH /admin/orders/:id/deliver | Unique constraint violation on rental creation | Integration tests |

### Phase 7: Notifications

| Scope | Dependencies | DB Changes | API Changes | Risks | Tests |
|-------|-------------|------------|-------------|-------|-------|
| Notify on cafe application approve/reject | cafe-application module | None | None (internal) | Notification failure shouldn't roll back business transaction | Unit tests |

---

## Next Steps

**Please review this report and provide answers to the 16 pending business decisions in Section G.** Once decisions are made:

1. I will confirm the implementation plan with you
2. Proceed only after your explicit approval
3. Write complete, clean, runnable code following the `claude.md` guidelines
4. Not modify any database or commit changes without your approval

**No files have been modified and no database changes have been made during this review.** The only new files created are this report (`SUBSCRIPTION_FEATURE_REVIEW.md`) and `claude.md` (engineering guidelines you provided).