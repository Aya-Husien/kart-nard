# Testing

> The code and the runnable tests live in [`project/`](../project). Run every command below from there (`cd project && npm test`). This folder is a copy of `project/test` for the submission layout; paths such as `src/...` are inside `project/`.

The archive contains **47 Vitest `*.spec.ts` files**, **5 HTTP/ordinary E2E files**, and **one separate node:test coupon SQL integration file**. These are file counts, not passed test counts. No test was executed during documentation preparation. The latest cache-specific unit suite is included in the inventory; the list cache is disabled for isolated E2E by design.

## Strategy

| Level | Scope | Entry point |
|---|---|---|
| Unit / service / policy | Mocked service collaborators, validation, pricing, assistant, subscription, media, statistics | `npm run test` |
| Coverage | Vitest V8 | `npm run test:cov` |
| HTTP + real database | Orders, coupons, ordinary app suites | `npm run test:e2e` |
| Orders only | Real isolated PostgreSQL + temporary API | `npm run test:orders` |
| Coupons only | SQL tests and real HTTP/cron lifecycle | `npm run test:e2e -- --coupons-only` |
| Ordinary app only | App, OTP and reminders as discovered by runner | `npm run test:e2e -- --app-only` |

[Testing flow diagram](../ci-cd/testing-flow.svg). The runner builds first, rejects nonlocal URLs, creates `kart_nard_orders_<12 hex>_test`, migrates, seeds independent accounts, tests with a temporary port, cleans up server and uploads, retains test DB. The ordinary E2E config enforces isolation and disables file parallelism. OTP/reminder suites require the appropriate Redis and SMTP test setup; verify environment and skips before reporting results.

## Suite inventory

| Suite | Intended scope |
|---|---|
| `src/app.controller.spec.ts` | AppController; root; should return  |
| `src/modules/assistant/actions/draft.store.spec.ts` | DraftStore; keeps one draft per user for 10 minutes and returns it once; never lets another user take a draft, and a wrong id does not delete it |
| `src/modules/assistant/actions/friendly-errors.spec.ts` | friendlyMessage; explains missing stock kindly, with the game name; hides anything unknown behind a generic friendly message |
| `src/modules/assistant/actions/order-actions.service.spec.ts` | OrderActionsService; prepare; uses the shared quote once, stores the exact payable amount and never creates the order |
| `src/modules/assistant/assistant-throttler.guard.spec.ts` | AssistantThrottlerGuard; replaces the generic throttler error with a friendly message |
| `src/modules/assistant/assistant-tools.service.spec.ts` | AssistantToolsService; exposure; hides the personal tool from anonymous visitors and shows it to a signed-in customer |
| `src/modules/assistant/assistant.controller.spec.ts` | AssistantController; requires a signed-in account (and rate limits) before anything runs; only a CUSTOMER can confirm or cancel an order draft |
| `src/modules/assistant/assistant.service.spec.ts` | AssistantService.chat; returns the model text when no tool is needed; runs a tool, feeds the result back as data and returns the final answer |
| `src/modules/assistant/gemini.client.spec.ts` | GeminiClient; answers 503 when no key is configured, without calling out; sends the key in a header (not the URL) and returns the first candidate |
| `src/modules/assistant/input-guard.spec.ts` | cleanText; removes control and zero-width characters and cuts to the limit; flattens database text to one short line |
| `src/modules/assistant/system-prompt.spec.ts` | system prompt; loads every knowledge file; carries the refusal, injection and recommendation rules |
| `src/modules/auth/auth.service.spec.ts` | AuthService.login; asks an unverified new account (INACTIVE) to verify its email; still says a suspended account is not active, even when unverified |
| `src/modules/auth/mail.service.spec.ts` | OTP SMTP delivery; uses the OS resolver and preserves TLS hostname and certificate verification; resolves a fresh address for the next delivery and keeps implicit TLS on port 465 |
| `src/modules/auth/otp/otp.crypto.spec.ts` | OTP cryptography; preserves the hash format, validates six digits, and separates users; encrypts the delivery payload using a random IV and authenticates it |
| `src/modules/cafe/cafe-management.guard.spec.ts` | CafeOwnerOrAdminGuard; allows an admin to manage any existing cafe; allows only the cafe owner among customers |
| `src/modules/cafe/cafes.service.spec.ts` | CafesService; findAll; returns [] and skips the media query when there are no cafes |
| `src/modules/cafe-application/cafe-applications.service.spec.ts` | CafeApplicationsService; submit; stores the application and returns it |
| `src/modules/cafe-application/dto/cafe-application-dtos.spec.ts` | CreateCafeApplicationDto; accepts a valid application; trims text fields and turns a blank description into  |
| `src/modules/cafe-reservations/cafe-reservations.service.spec.ts` | CafeReservationsService.findMine; maps rows to the exact snake_case contract, keeping the repository order; returns an empty array when the customer has no reservations |
| `src/modules/categories/categories.controller.spec.ts` | CategoriesController (HTTP); POST 201 returns the created category; POST 400 VALIDATION_FAILED on empty name and unknown fields |
| `src/modules/categories/categories.service.spec.ts` | CategoriesService; findAll sorts by name; findOne throws CATEGORY_NOT_FOUND when missing |
| `src/modules/games/arabic-search.spec.ts` | normalizeArabic; folds alef, teh marbuta, alef maqsura and hamza seats; drops diacritics and tatweel |
| `src/modules/games/games.controller.spec.ts` | GamesController; passes the query straight to the service |
| `src/modules/games/games.service.spec.ts` | GamesService.findAll; returns 10 newest games, a next_cursor and has_more when an 11th row exists; returns next_cursor null on the last page |
| `src/modules/infrastructure/cache/redis-cache.service.spec.ts` | RedisCacheService; without Redis (disabled) it just calls the loader; serves the second read from Redis as JSON |
| `src/modules/media/file-type.detector.spec.ts` | detectFileType; detects jpeg and png as IMAGE; detects webp, pdf, mp4 |
| `src/modules/media/media-storage.service.spec.ts` | MediaStorageService; saves under folder with a uuid name and returns relative path; delete removes the file and is idempotent |
| `src/modules/media/media.service.spec.ts` | MediaService; stores file then row with detected type (non-primary: no demote); new primary demotes the old one first, in the same transaction, without deleting it |
| `src/modules/orders/services/order-inventory.service.spec.ts` | OrderInventoryService.validateAvailability (purchase); lets anyone buy a game they never rented; still refuses a purchase when stock is short |
| `src/modules/orders/services/order-pricing.service.spec.ts` | Order pricing; uses exact cents; security deposit is 25% of the full rental subtotal; charges 50 on two copies at 100 per day; duration scales both fees |
| `src/modules/packages/dto/package-query.dto.spec.ts` | PackageQueryDto; accepts no filter |
| `src/modules/packages/packages.service.spec.ts` | PackagesService.findAll; lists ACTIVE packages only, in a stable order; adds the kind filter when provided |
| `src/modules/rental-reminders/reminder-message.spec.ts` | Rental reminder message; distinguishes actual return from requested pickup |
| `src/modules/subscriptions/guards/subscription-role.guard.spec.ts` | Subscription role guards; allows an authenticated customer; rejects an admin from customer subscription routes |
| `src/modules/subscriptions/policies/subscription-cancellation.policy.spec.ts` | SubscriptionCancellationPolicy; allows customer cancellation while PENDING; does not allow admin cancellation while PENDING |
| `src/modules/subscriptions/policies/subscription-game-selection.policy.spec.ts` | SubscriptionGameSelectionPolicy; allows edits while the order is confirmed and all items have not started dispatch; rejects edits when the order itself is DELIVERING |
| `src/modules/subscriptions/refund-strategies.spec.ts` | RefundStrategyFactory; returns 100% for an APPROVED customer cancellation; returns 100% for ACTIVE customer cancellation at exactly 24 hours |
| `src/modules/subscriptions/services/subscription-approval.service.spec.ts` | SubscriptionApprovalService; approves a pending B2C subscription and starts the 72-hour window; validates the owned active cafe for B2B subscriptions |
| `src/modules/subscriptions/services/subscription-cancellation.service.spec.ts` | SubscriptionCancellationService; allows the customer to cancel a PENDING subscription without a refund or order locks; does not allow an admin to cancel a PENDING subscription; admin must reject it |
| `src/modules/subscriptions/services/subscription-completion.service.spec.ts` | SubscriptionCompletionService; completes only after all four weekly orders have all items completed; does not complete while any weekly item remains incomplete |
| `src/modules/subscriptions/services/subscription-creation.service.spec.ts` | SubscriptionCreationService; creates a PENDING B2C subscription with a price snapshot and no cafe; creates a PENDING B2B subscription linked to the caller-owned cafe |
| `src/modules/subscriptions/services/subscription-expiration.service.spec.ts` | SubscriptionExpirationService; expires overdue APPROVED subscriptions with a full refund and no admin handler; does nothing when there are no overdue subscriptions |
| `src/modules/subscriptions/services/subscription-query.service.spec.ts` | SubscriptionQueryService; returns all statuses to admins with cursor pagination; returns the authenticated user subscriptions without accepting a user id from the request |
| `src/modules/subscriptions/services/subscription-refund.service.spec.ts` | SubscriptionRefundService; completes a pending refund and records refunded_at; returns not found for an unknown subscription |
| `src/modules/subscriptions/services/subscription-rejection.service.spec.ts` | SubscriptionRejectionService; rejects a pending subscription and records the admin handler; does not reject a subscription after approval |
| `src/modules/subscriptions/subscription-policies.spec.ts` | SubscriptionTransitionPolicy; allows the intended lifecycle transitions; rejects transitions out of terminal states |
| `test/statistics.spec.ts` | Statistics period validation; uses Damascus date even across UTC midnight; week is seven inclusive dates |
| `test/app.e2e-spec.ts` | AppController (e2e); / (GET) |
| `test/auth-otp.integration.e2e-spec.ts` | Auth OTP / real HTTP, PostgreSQL, Redis and SMTP; registers unverified, stores a 15-minute hash, and creates a session only after a real queued email; enforces expiry and resend cooldown; a new OTP differs and only the new one can verify |
| `test/coupons.integration.e2e-spec.ts` | Coupons / real scheduler and HTTP lifecycle; 01: four completed rentals + pending purchase do not qualify; completed purchase is the fifth; 02: subsequent real cron runs issue two rewards for 11 new orders, retain one, never re-credit old orders |
| `test/orders.integration.e2e-spec.ts` | Orders / time-based availability; one copy: two separate future periods both succeed; one copy: later reservation does not block an earlier non-overlapping order |
| `test/rental-reminders.integration.e2e-spec.ts` | Rental reminders / real HTTP, cron, PostgreSQL, Redis and SMTP; sends DELIVERING after commit, even with recovery stopped; repeated status does not duplicate; rolls back the status and does not send if the transactional notification insert fails |
| `test/coupons.integration.test.ts` | loyalty SQL: eligibility, rollback, repeat rewards and coupon expiry |

## Archived coverage evidence

The included `coverage/clover.xml` was generated **2026-12-03 UTC**, before the final December 6 cache and pricing snapshot. Its figures are historical and cannot establish coverage or success of the submitted version.

| Metric | Covered / total | Archived % |
|---|---:|---:|
| Statements | 820 / 1139 | 72.0% |
| Branches/conditionals | 430 / 690 | 62.3% |
| Methods | 159 / 293 | 54.3% |

## Submission action

Copy the original project test files into the evaluation repository (root `test/` or references to `project/test/`, as required). Keep co-located unit specs under `project/src/`. Run the full suite against the exact frozen version and attach the actual report. This documentation-only package intentionally does not copy any TypeScript test source.
