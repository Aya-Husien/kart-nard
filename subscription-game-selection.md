# Subscription game selection API

All routes require the authenticated CUSTOMER session cookie.

## 1. Browse the eligible catalog

`GET /api/v1/subscriptions/:id/games`

Returns active games grouped into `A`, `B`, and `C`. Each game contains only its primary image URL. For B2B subscriptions, the catalog is restricted to `cafe_games` for the subscribed cafe.

## 2. Read the saved four-week selections

`GET /api/v1/subscriptions/:id/selections`

Returns each week's selected games, its linked order state, and scheduled delivery time.

## 3. Finalize the initial selection

`POST /api/v1/subscriptions/:id/selections`

```json
{
  "first_delivery_at": "2026-12-10T10:00:00+03:00",
  "address": "Damascus, Al-Mazzeh, Building 12",
  "weeks": [
    { "week_number": 1, "games": [{ "game_id": 12, "quantity": 2 }] },
    { "week_number": 2, "games": [{ "game_id": 15, "quantity": 2 }] },
    { "week_number": 3, "games": [{ "game_id": 18, "quantity": 2 }] },
    { "week_number": 4, "games": [{ "game_id": 20, "quantity": 2 }] }
  ]
}
```

B2C requires `address`; B2B ignores a client-supplied address and snapshots the active cafe's address. Exactly four weeks are required. `games_per_week` and `max_c_games` are validated as sums of quantities independently for each week. The total may be lower than `games_per_week`, but cannot exceed it.

The first delivery must be at least 24 hours after finalization. The service creates one RENTAL order per week, scheduled seven days apart, and its order items have a seven-day requested rental period. Order/item monetary totals are zero because the subscription package is the paid product; the package price remains on the subscription snapshot.

## 4. Change one week's selection

`PATCH /api/v1/subscriptions/:id/weeks/:week/selections`

```json
{
  "games": [
    { "game_id": 12, "quantity": 1 },
    { "game_id": 18, "quantity": 1 }
  ]
}
```

The service permits editing only while the subscription is ACTIVE, more than 24 hours remain before that week's scheduled delivery, the order is not DELIVERING, and no order item is DELIVERING, DELIVERED, or COMPLETED. CONFIRMED and PROCESSING orders remain editable if all those conditions hold.

The subscription, weekly order, and its items are locked before game rows. This matches the `OrderStatusService` lock order. Selection rows and order items are replaced in the same database transaction. The order itself is retained; item status is mapped from its current order status.

## Rental lifecycle

A rental row is not created when a selection or weekly order is created. It is created by the existing `OrderInventoryService.deliver()` when the corresponding order item reaches DELIVERED. That creates one rental row per order item (not one per physical unit); quantity remains on the order item and is reflected in inventory counters.
