// Run only after acquiring the loyalty advisory lock in a READ COMMITTED transaction.
// One reward per eligible customer per batch; additional batches handle extra orders.
export const ISSUE_LOYALTY_SQL = `
  WITH eligible_users AS MATERIALIZED (
    SELECT o.user_id
    FROM orders o
    JOIN users u ON u.id = o.user_id
    JOIN roles r ON r.id = u.role_id
    WHERE o.status = 'COMPLETED'
      AND o.loyalty_user_coupon_id IS NULL AND o.total_amount > 0 AND o.total_amount > o.security_deposit_total
      AND u.status = 'ACTIVE' AND u.email_verified_at IS NOT NULL
      AND r.name = 'CUSTOMER'
    GROUP BY o.user_id
    HAVING COUNT(*) >= $ordersRequired::int
    ORDER BY o.user_id
    LIMIT $batchSize::int
  ), selected_orders AS MATERIALIZED (
    SELECT e.user_id, candidate.id AS order_id
    FROM eligible_users e
    CROSS JOIN LATERAL (
      SELECT o.id FROM orders o
      WHERE o.user_id = e.user_id AND o.status = 'COMPLETED'
        AND o.loyalty_user_coupon_id IS NULL AND o.total_amount > 0 AND o.total_amount > o.security_deposit_total
      ORDER BY o.id LIMIT $ordersRequired::int
    ) candidate
  ), rewards AS MATERIALIZED (
    SELECT user_id, nextval(pg_get_serial_sequence('coupons', 'id')::regclass)::int AS coupon_id
    FROM eligible_users
  ), created_coupons AS (
    INSERT INTO coupons (id, name, discount_type, discount_value,
      min_order_amount, applicable_to, usage_limit, valid_from, valid_until, status)
    SELECT coupon_id, 'Loyalty reward', 'PERCENTAGE', $discountPercent::numeric,
      $minOrderAmount::numeric, 'RENTAL', 1, NOW(),
      NOW() + $validityDays::int * INTERVAL '24 hours', 'ACTIVE'
    FROM rewards
    RETURNING id, valid_until
  ), assigned AS (
    INSERT INTO user_coupons (user_id, coupon_id, code, is_used, expires_at)
    SELECT r.user_id, c.id, 'LOYALTY-' || gen_random_uuid()::text, FALSE, c.valid_until
    FROM rewards r JOIN created_coupons c ON c.id = r.coupon_id
    RETURNING id, user_id
  ), credited AS (
    UPDATE orders o SET loyalty_user_coupon_id = a.id
    FROM selected_orders s JOIN assigned a ON a.user_id = s.user_id
    WHERE o.id = s.order_id AND o.loyalty_user_coupon_id IS NULL
      AND o.status = 'COMPLETED' AND o.total_amount > 0 AND o.total_amount > o.security_deposit_total
    RETURNING o.id
  )
  SELECT (SELECT COUNT(*)::int FROM assigned) AS issued,
         (SELECT COUNT(*)::int FROM credited) AS credited
`;

// Expiry is derived from dates; no need to update every expired coupon in a job.
export const COUPON_STATUS_SQL = `CASE
  WHEN uc.is_used THEN 'USED'
  WHEN NOW() >= uc.expires_at OR NOW() >= c.valid_until THEN 'EXPIRED'
  WHEN c.status <> 'ACTIVE' THEN 'INACTIVE'
  WHEN NOW() < c.valid_from THEN 'SCHEDULED'
  ELSE 'AVAILABLE'
END`;
