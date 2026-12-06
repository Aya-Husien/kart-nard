// Shared by create review and game-details metadata. The SQL references the
// bound $userId and $gameId values; neither is interpolated into the SQL.
// A completed item is sufficient even when other items in its order are pending.
export const REVIEW_ELIGIBILITY = `EXISTS (
  SELECT 1
  FROM orders o
  JOIN order_items oi ON oi.order_id = o.id
  WHERE o.user_id = $userId::integer
    AND oi.game_id = $gameId::integer
    AND oi.status = 'COMPLETED'
    AND (
      oi.item_type = 'PURCHASE'
      OR (
        oi.item_type = 'RENTAL' AND EXISTS (
          SELECT 1
          FROM rentals r
          JOIN return_inspections ri ON ri.rental_id = r.id
          WHERE r.order_item_id = oi.id AND r.actual_return_date IS NOT NULL
        )
      )
    )
)`;
