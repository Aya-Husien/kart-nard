// Each request represents one distinct game. A null upper bound means a permanent purchase.
// Game rows MUST already be locked in a separate READ COMMITTED statement.
// The return day is excluded ([)); an unreturned/unchecked overdue rental is unbounded.
export const AVAILABILITY_SQL = `
WITH requests AS (
  SELECT game_id, exclude_item_id, exclude_order_id,
         daterange(start_date, end_date, '[)') AS wanted
  FROM jsonb_to_recordset($requests::jsonb) AS x(
    game_id integer, start_date date, end_date date, exclude_item_id integer, exclude_order_id integer
  )
), active AS (
  SELECT q.game_id, oi.id AS item_id, oi.quantity,
         CASE
           WHEN r.id IS NULL OR r.actual_return_date IS NOT NULL
             OR (r.due_date AT TIME ZONE 'Asia/Damascus')::date <= $today::date
           THEN daterange($today::date, NULL, '[)')
           ELSE daterange($today::date, (r.due_date AT TIME ZONE 'Asia/Damascus')::date, '[)')
         END AS span
  FROM requests q
  JOIN order_items oi ON oi.game_id = q.game_id
  LEFT JOIN rentals r ON r.order_item_id = oi.id
  WHERE oi.item_type = 'RENTAL' AND oi.status = 'DELIVERED'
    AND oi.order_id IS DISTINCT FROM q.exclude_order_id
), dispatch AS (
  SELECT q.game_id, SUM(oi.quantity) AS quantity
  FROM requests q JOIN order_items oi ON oi.game_id = q.game_id
  WHERE oi.status = 'DELIVERING' AND oi.id IS DISTINCT FROM q.exclude_item_id
    AND oi.order_id IS DISTINCT FROM q.exclude_order_id
  GROUP BY q.game_id
), active_totals AS (
  SELECT game_id, SUM(quantity) AS quantity FROM active GROUP BY game_id
), commitments AS (
  -- Undelivered purchases reduce capacity permanently, from today onward.
  SELECT q.game_id, oi.quantity, daterange($today::date, NULL, '[)') AS span
  FROM requests q JOIN order_items oi ON oi.game_id = q.game_id
  WHERE oi.item_type = 'PURCHASE'
    AND oi.status IN ('PENDING','CONFIRMED','PREPARING','DELIVERING')
    AND oi.id IS DISTINCT FROM q.exclude_item_id
    AND oi.order_id IS DISTINCT FROM q.exclude_order_id
  UNION ALL
  -- On-time, not-yet-dispatched rentals: the indexed requested daterange.
  SELECT q.game_id, oi.quantity, oi.requested_period AS span
  FROM requests q JOIN order_items oi ON oi.game_id = q.game_id
  WHERE oi.item_type = 'RENTAL'
    AND oi.status IN ('PENDING','CONFIRMED','PREPARING')
    AND oi.requested_start_date >= $today::date
    AND oi.requested_period && q.wanted
    AND oi.id IS DISTINCT FROM q.exclude_item_id
    AND oi.order_id IS DISTINCT FROM q.exclude_order_id
  UNION ALL
  -- A missed start is projected from today. A dispatched rental occupies stock
  -- from today even if the customer's requested receipt date is later.
  SELECT q.game_id, oi.quantity,
         daterange($today::date,
           GREATEST($today::date, oi.requested_start_date) + oi.rental_duration, '[)') AS span
  FROM requests q JOIN order_items oi ON oi.game_id = q.game_id
  WHERE oi.item_type = 'RENTAL'
    AND (oi.status = 'DELIVERING' OR (
      oi.status IN ('PENDING','CONFIRMED','PREPARING') AND oi.requested_start_date < $today::date
    ))
    AND oi.id IS DISTINCT FROM q.exclude_item_id
    AND oi.order_id IS DISTINCT FROM q.exclude_order_id
  UNION ALL
  SELECT a.game_id, a.quantity, a.span FROM active a
  JOIN requests q USING (game_id)
  WHERE a.item_id IS DISTINCT FROM q.exclude_item_id
), clipped AS (
  SELECT c.game_id, c.quantity, c.span * q.wanted AS span
  FROM commitments c JOIN requests q USING (game_id)
  WHERE c.span && q.wanted
), events AS (
  SELECT game_id, lower(span) AS day, quantity::bigint AS delta FROM clipped
  UNION ALL
  SELECT game_id, upper(span) AS day, -quantity::bigint AS delta
  FROM clipped WHERE NOT upper_inf(span)
), daily AS (
  SELECT game_id, day, SUM(delta) AS delta FROM events GROUP BY game_id, day
), running AS (
  SELECT game_id, SUM(delta) OVER (PARTITION BY game_id ORDER BY day ROWS UNBOUNDED PRECEDING) AS used
  FROM daily
), peaks AS (
  SELECT game_id, MAX(used) AS peak_reserved FROM running GROUP BY game_id
)
SELECT q.game_id, COALESCE(p.peak_reserved, 0) AS peak_reserved,
       COALESCE(a.quantity, 0) AS active_quantity,
       COALESCE(d.quantity, 0) AS dispatched_quantity
FROM requests q
LEFT JOIN peaks p USING (game_id)
LEFT JOIN active_totals a USING (game_id)
LEFT JOIN dispatch d USING (game_id)
`;
