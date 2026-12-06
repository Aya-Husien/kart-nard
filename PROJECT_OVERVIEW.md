# Kart Nard | Project overview

**Backend engineering evaluation · snapshot: December 6, 2026**

Kart Nard is a board-game commerce and cafe-booking platform. It supports catalog discovery, direct rental and eligible purchases, management of fulfillment and returns, cafe applications and bookings, membership packages, weekly subscription selections, loyalty rewards, statistics and a website AI assistant. This dossier describes the supplied `last_version.zip` exactly as a static code snapshot; it does not claim successful deployment or tests.

## Stack and architecture

| Layer | Implementation |
|---|---|
| API | NestJS 12, Express, TypeScript, REST under `/api/v1` |
| Data | PostgreSQL, Sequelize 6 / sequelize-typescript, migrations; `synchronize: false` |
| Security | Argon2id, email OTP, PostgreSQL session store, CORS/CSRF, guards |
| Cache | Redis cache-aside for categories and cafe lists, TTL/versioned invalidation, database fallback |
| Async | Redis-backed BullMQ, Nest Schedule, subscription interval, durable outbox and retries |
| HTTP | Express compression, Helmet, CORS, validation and response interceptor |
| Storage | Local uploaded media, metadata in PostgreSQL |
| AI runtime | Gemini REST function calling, website assistant, Redis drafts |
| Testing / delivery | Vitest, node:test, PostgreSQL integration, GitHub Actions, SSH/PM2 |

The architecture is a **modular monolith**: domain separation and dependency injection without separate services or a broker-based microservice topology. This reduces deployment overhead and enables relational transactions while keeping service boundaries explicit. See [architecture](system-design.svg).

## Main capabilities

| Domain | Implemented behavior |
|---|---|
| Identity | Registration, OTP, login/logout, session-based access, profile/me, addresses |
| Catalog | Categories, games, filtering, Arabic search, media, favorites, ratings/reviews, soft-delete |
| Commerce | Rental quote and creation, purchase after completed rental, availability across dates, order history, admin fulfillment, returns/inspections |
| Pricing | Daily rental rate × quantity × days, 25% per-item security deposit before discount; coupon only reduces rental fees. No delivery fee. Historical deposits are not reconstructed. |
| Loyalty | Every 5 eligible completed orders earn 10% discount coupon valid 30 days; scheduler and transaction/advisory lock prevent duplicate credit. |
| Cafes | Applications, ownership, game mappings, booking slots, reservations, cancellation and recovery |
| Subscriptions | Packages, approval, weekly selections, generated orders, expiry and refund states |
| Statistics | Dashboard, revenue, top games, order status and inventory; fulfilled revenue excludes refundable security deposit |
| Assistant | Website chat, bounded tool calls, recommendations and confirmation-based draft flow |

## Engineering rationale

- Transactions and explicit row locks enforce stock and coupon invariants under concurrent writes.
- Calendar booking commitments and physical rented stock are modeled separately.
- Money uses integer minor-unit arithmetic with DECIMAL storage; the backend is the pricing authority.
- Migrations define durable constraints, generated columns and indexes; the ORM does not auto-sync schema.
- Public list caching reduces redundant PostgreSQL reads; version bumps after writes prevent older in-flight reads from replacing the current cache version.
- Background delivery uses durable records, Redis queues and scheduled recovery rather than relying only on an in-memory notification.
- Subscription completion is checked after item completion while holding the subscription lock; all four weekly orders must have completed items.
- CI in the earlier supplied snapshot separates quality, integration, dependency, migration and hygiene checks; the latest deployment script still builds, migrates and reloads via PM2. The latest ZIP omits hidden workflow files.

## Scope and limitations

Ordinary customer order cancellation and Telegram assistant are intentionally excluded. Existing subscription/cafe cancellation and website assistant draft cancellation are separate features. No local LLM, semantic embeddings, Kafka broker, CDN, image compression, payment gateway, or dedicated microservice deployment is evidenced in this archive. Tables for rental extensions/notifications/complaints exist without dedicated API controllers. Source does not prove production configuration, branch protection, external AI availability, successful migration or latest test results. See the associated documentation for precise evidence and outstanding submission steps.
