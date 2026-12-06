// SQL is composed exclusively from these static fragments. Request data is bound.
// Amounts are returned as decimal strings; counts are JSON integers.
export type Section = 'overview' | 'revenue' | 'top_games' | 'orders' | 'inventory';
export const ALL_SECTIONS: readonly Section[] = ['overview', 'revenue', 'top_games', 'orders', 'inventory'];
const bounds = `bounds AS NOT MATERIALIZED (
  SELECT COALESCE($from::date::timestamp AT TIME ZONE 'Asia/Damascus', '-infinity'::timestamptz) AS from_ts,
         $toExclusive::date::timestamp AT TIME ZONE 'Asia/Damascus' AS to_ts,
         $asOf::timestamptz AS as_of,
         $monthFrom::date::timestamp AT TIME ZONE 'Asia/Damascus' AS month_from,
         $previousFrom::date::timestamp AT TIME ZONE 'Asia/Damascus' AS previous_from,
         $previousTo::date::timestamp AT TIME ZONE 'Asia/Damascus' AS previous_to,
         $today::date::timestamp AT TIME ZONE 'Asia/Damascus' AS today_from,
         ($today::date + 1)::timestamp AT TIME ZONE 'Asia/Damascus' AS tomorrow_from
)`;
const created = `created_orders AS (
  SELECT o.id, o.user_id, o.order_type, o.status
  FROM orders o CROSS JOIN bounds b
  WHERE o.created_at >= b.from_ts AND o.created_at < b.to_ts AND o.created_at <= b.as_of
)`;
const fulfilled = `fulfilled_orders AS (
  SELECT o.id, o.user_id, o.order_type, (o.total_amount - o.security_deposit_total) AS total_amount, o.discount_amount, o.fulfilled_at
  FROM orders o CROSS JOIN bounds b
  WHERE o.status IN ('DELIVERED', 'COMPLETED')
    AND o.fulfilled_at >= b.from_ts AND o.fulfilled_at < b.to_ts AND o.fulfilled_at <= b.as_of
)`;
const items = `fulfilled_items AS (
  SELECT oi.game_id, oi.quantity, oi.item_type, oi.order_id
  FROM fulfilled_orders o JOIN order_items oi ON oi.order_id = o.id
  WHERE oi.status IN ('DELIVERED', 'COMPLETED')
)`;
const createdTotals = `created_totals AS (
  SELECT count(*) AS total_orders,
    count(*) FILTER (WHERE order_type = 'PURCHASE') AS purchase_orders,
    count(*) FILTER (WHERE order_type = 'RENTAL') AS rental_orders,
    count(DISTINCT user_id) AS unique_customers
  FROM created_orders
)`;
const revenueTotals = `revenue_totals AS (
  SELECT count(*) AS fulfilled_orders,
    count(*) FILTER (WHERE order_type = 'PURCHASE') AS fulfilled_purchase_orders,
    count(*) FILTER (WHERE order_type = 'RENTAL') AS fulfilled_rental_orders,
    coalesce(sum(total_amount) FILTER (WHERE order_type = 'PURCHASE'),0)::numeric(24,2)::text AS sales_amount,
    coalesce(sum(total_amount) FILTER (WHERE order_type = 'RENTAL'),0)::numeric(24,2)::text AS rental_amount,
    coalesce(sum(total_amount),0)::numeric(24,2)::text AS total_amount,
    coalesce(sum(discount_amount),0)::numeric(24,2)::text AS discount_amount
  FROM fulfilled_orders
)`;
const unitTotals = `unit_totals AS (
  SELECT coalesce(sum(quantity) FILTER (WHERE item_type = 'PURCHASE'),0) AS sold_quantity,
         coalesce(sum(quantity) FILTER (WHERE item_type = 'RENTAL'),0) AS rented_quantity_in_period
  FROM fulfilled_items
)`;
const compare = `comparison_base AS (
  SELECT CASE WHEN o.fulfilled_at >= b.month_from THEN 'current' ELSE 'previous' END AS period,
         count(*) AS fulfilled_orders,
         coalesce(sum(total_amount) FILTER (WHERE order_type = 'PURCHASE'),0) AS sales_amount,
         coalesce(sum(total_amount) FILTER (WHERE order_type = 'RENTAL'),0) AS rental_amount,
         coalesce(sum(total_amount),0) AS total_amount
  FROM orders o CROSS JOIN bounds b
  WHERE o.status IN ('DELIVERED','COMPLETED') AND o.fulfilled_at >= b.previous_from
    AND o.fulfilled_at <= b.as_of
    AND (o.fulfilled_at < b.previous_to OR o.fulfilled_at >= b.month_from)
  GROUP BY 1
), comparison AS (
  SELECT p.period, coalesce(c.fulfilled_orders,0) AS fulfilled_orders,
         coalesce(c.sales_amount,0) AS sales_amount, coalesce(c.rental_amount,0) AS rental_amount,
         coalesce(c.total_amount,0) AS total_amount
  FROM (VALUES ('current'), ('previous')) p(period) LEFT JOIN comparison_base c USING(period)
), comparison_json AS (
  SELECT jsonb_object_agg(period, jsonb_build_object('fulfilled_orders',fulfilled_orders,
       'sales_amount',sales_amount::numeric(24,2)::text,'rental_amount',rental_amount::numeric(24,2)::text,
       'total_amount',total_amount::numeric(24,2)::text)) || jsonb_build_object(
       'revenue_change_percent', (SELECT CASE WHEN p.total_amount=0 THEN NULL
          ELSE round((c.total_amount-p.total_amount)*100/p.total_amount,2) END
          FROM comparison c CROSS JOIN comparison p WHERE c.period='current' AND p.period='previous'),
       'orders_change_percent', (SELECT CASE WHEN p.fulfilled_orders=0 THEN NULL
          ELSE round((c.fulfilled_orders-p.fulfilled_orders)::numeric*100/p.fulfilled_orders,2) END
          FROM comparison c CROSS JOIN comparison p WHERE c.period='current' AND p.period='previous')) AS value
  FROM comparison
)`;
const legacy = `undated AS (
  SELECT count(*) AS undated_fulfilled_orders,
         coalesce(sum(total_amount - security_deposit_total),0)::numeric(24,2)::text AS undated_fulfilled_amount,
         coalesce(sum(total_amount - security_deposit_total) FILTER (WHERE order_type='PURCHASE'),0)::numeric(24,2)::text AS undated_sales_amount,
         coalesce(sum(total_amount - security_deposit_total) FILTER (WHERE order_type='RENTAL'),0)::numeric(24,2)::text AS undated_rental_amount
  FROM orders WHERE status IN ('DELIVERED','COMPLETED') AND fulfilled_at IS NULL
)`;
const revenueSeries = `revenue_buckets AS (
  SELECT date_trunc($bucket::text, fulfilled_at AT TIME ZONE 'Asia/Damascus') AS bucket_start,
         coalesce(sum(total_amount) FILTER (WHERE order_type='PURCHASE'),0) AS sales_amount,
         coalesce(sum(total_amount) FILTER (WHERE order_type='RENTAL'),0) AS rental_amount,
         coalesce(sum(total_amount),0) AS total_amount,
         count(*) AS fulfilled_orders
  FROM fulfilled_orders GROUP BY 1
), calendar AS (
  SELECT generate_series(
    date_trunc($bucket::text, COALESCE($from::date::timestamp, (SELECT min(bucket_start) FROM revenue_buckets), $to::date::timestamp)),
    date_trunc($bucket::text, $to::date::timestamp),
    CASE $bucket::text WHEN 'day' THEN interval '1 day' WHEN 'month' THEN interval '1 month' ELSE interval '1 year' END
  ) AS bucket_start
), revenue_series AS (
  SELECT to_char(c.bucket_start,'YYYY-MM-DD') AS bucket_start,
         coalesce(r.sales_amount,0)::numeric(24,2)::text AS sales_amount,
         coalesce(r.rental_amount,0)::numeric(24,2)::text AS rental_amount,
         coalesce(r.total_amount,0)::numeric(24,2)::text AS total_amount,
         coalesce(r.fulfilled_orders,0) AS fulfilled_orders
  FROM calendar c LEFT JOIN revenue_buckets r USING(bucket_start)
)`;
const rankings = `game_totals AS (
  SELECT game_id, item_type, sum(quantity) AS quantity, count(DISTINCT order_id) AS orders_count
  FROM fulfilled_items GROUP BY game_id,item_type
), best_sales AS (
  SELECT t.game_id,g.name,t.quantity,t.orders_count FROM game_totals t JOIN games g ON g.id=t.game_id
  WHERE t.item_type='PURCHASE' ORDER BY t.quantity DESC,t.game_id LIMIT $limit::int
), best_rentals AS (
  SELECT t.game_id,g.name,t.quantity,t.orders_count FROM game_totals t JOIN games g ON g.id=t.game_id
  WHERE t.item_type='RENTAL' ORDER BY t.quantity DESC,t.game_id LIMIT $limit::int
), category_totals AS (
  SELECT g.category_id, sum(i.quantity) AS quantity,
      coalesce(sum(i.quantity) FILTER (WHERE i.item_type='PURCHASE'),0) AS sold_quantity,
      coalesce(sum(i.quantity) FILTER (WHERE i.item_type='RENTAL'),0) AS rented_quantity,
      count(DISTINCT i.order_id) AS orders_count
  FROM fulfilled_items i JOIN games g ON g.id=i.game_id GROUP BY g.category_id
), best_categories AS (
  SELECT t.category_id,c.name,t.quantity,t.sold_quantity,t.rented_quantity,t.orders_count
  FROM category_totals t JOIN categories c ON c.id=t.category_id
  ORDER BY t.quantity DESC,t.category_id LIMIT $limit::int
), customer_totals AS (
  SELECT user_id,count(*) AS orders_count,
      count(*) FILTER (WHERE order_type='PURCHASE') AS purchase_orders,
      count(*) FILTER (WHERE order_type='RENTAL') AS rental_orders
  FROM created_orders GROUP BY user_id
), best_customers AS (
  SELECT t.user_id,u.name,t.orders_count,t.purchase_orders,t.rental_orders
  FROM customer_totals t JOIN users u ON u.id=t.user_id
  ORDER BY t.orders_count DESC,t.user_id LIMIT $limit::int
)`;
const orderStatuses = `order_statuses AS (
  SELECT status::text AS status,count(*) AS count FROM created_orders GROUP BY status
), all_statuses AS (
  SELECT s.status,coalesce(o.count,0) AS count FROM (VALUES
    ('PENDING'),('CONFIRMED'),('PROCESSING'),('DELIVERING'),('DELIVERED'),('COMPLETED'),('CANCELLED')
  ) s(status) LEFT JOIN order_statuses o USING(status)
)`;
const inventory = `stock AS (
  SELECT count(*) AS total_games,count(*) FILTER (WHERE status='ACTIVE') AS active_games,
    coalesce(sum(stock_quantity),0) AS total_stock_quantity,
    coalesce(sum(rented_quantity),0) AS physically_rented_quantity,
    coalesce(sum(stock_quantity-rented_quantity),0) AS stock_not_rented_quantity,
    count(*) FILTER (WHERE status='ACTIVE' AND stock_quantity=0) AS out_of_stock_games,
    count(*) FILTER (WHERE status='ACTIVE' AND stock_quantity-rented_quantity<=0) AS no_unrented_stock_games,
    count(*) FILTER (WHERE status='ACTIVE' AND stock_quantity-rented_quantity BETWEEN 1 AND 2) AS low_unrented_stock_games
  FROM games
), open_rentals AS (
  SELECT count(*) AS open_rental_items,
    count(*) FILTER (WHERE r.actual_return_date IS NULL AND r.due_date < b.as_of) AS overdue_rental_items,
    coalesce(sum(oi.quantity) FILTER (WHERE r.actual_return_date IS NULL AND r.due_date < b.as_of),0) AS overdue_quantity,
    count(*) FILTER (WHERE r.actual_return_date IS NULL AND r.due_date >= b.today_from AND r.due_date < b.tomorrow_from) AS due_today_rental_items,
    count(*) FILTER (WHERE r.actual_return_date IS NOT NULL) AS returned_waiting_completion
  FROM rentals r JOIN order_items oi ON oi.id=r.order_item_id CROSS JOIN bounds b
  WHERE oi.item_type='RENTAL' AND oi.status='DELIVERED'
), overdue_list AS (
  SELECT r.id AS rental_id,oi.id AS item_id,oi.order_id,oi.game_id,g.name AS game_name,
         o.user_id,u.name AS customer_name,oi.quantity,r.due_date,
         greatest(0, floor(extract(epoch FROM (b.as_of-r.due_date))/86400))::int AS days_overdue
  FROM rentals r JOIN order_items oi ON oi.id=r.order_item_id JOIN orders o ON o.id=oi.order_id
  JOIN games g ON g.id=oi.game_id JOIN users u ON u.id=o.user_id CROSS JOIN bounds b
  WHERE oi.item_type='RENTAL' AND oi.status='DELIVERED' AND r.actual_return_date IS NULL AND r.due_date < b.as_of
  ORDER BY r.due_date,r.id LIMIT $limit::int
), current_orders AS (
  SELECT count(*) AS pending_orders FROM orders WHERE status IN ('PENDING','CONFIRMED','PROCESSING','DELIVERING')
), customer_count AS (
  SELECT count(*) AS registered_customers FROM users u JOIN roles r ON r.id=u.role_id WHERE r.name='CUSTOMER'
)`;
const array = (table: string, order: string) => `(SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY ${order}),'[]'::jsonb) FROM ${table} x)`;
export function statisticsSql(sections: readonly Section[]): string {
  const has = (s: Section) => sections.includes(s);
  const ctes = [bounds];
  const fields: string[] = [];
  if (has('overview') || has('orders') || has('top_games')) ctes.push(created);
  if (has('overview') || has('revenue') || has('top_games')) ctes.push(fulfilled);
  if (has('overview') || has('top_games')) ctes.push(items);
  if (has('overview')) {
    ctes.push(createdTotals,revenueTotals,unitTotals,compare,legacy);
    fields.push(`'overview',(SELECT to_jsonb(c)||to_jsonb(r)||to_jsonb(u)||to_jsonb(l) FROM created_totals c CROSS JOIN revenue_totals r CROSS JOIN unit_totals u CROSS JOIN undated l)`, `'comparison',(SELECT value FROM comparison_json)`);
  }
  if (has('revenue')) {
    ctes.push(revenueSeries);
    fields.push(`'revenue',${array('revenue_series','x.bucket_start')}`);
  }
  if (has('top_games')) {
    ctes.push(rankings);
    fields.push(`'top_games',jsonb_build_object('sales',${array('best_sales','x.quantity DESC,x.game_id')},'rentals',${array('best_rentals','x.quantity DESC,x.game_id')})`, `'top_categories',${array('best_categories','x.quantity DESC,x.category_id')}`, `'top_customers',${array('best_customers','x.orders_count DESC,x.user_id')}`);
  }
  if (has('orders')) {
    ctes.push(orderStatuses);
    fields.push(`'orders',jsonb_build_object('by_status',(SELECT jsonb_object_agg(status,count) FROM all_statuses),'total_orders',(SELECT count(*) FROM created_orders))`);
  }
  if (has('inventory')) {
    ctes.push(inventory);
    fields.push(`'inventory',(SELECT to_jsonb(s)||to_jsonb(r)||to_jsonb(o)||to_jsonb(c) FROM stock s CROSS JOIN open_rentals r CROSS JOIN current_orders o CROSS JOIN customer_count c)`, `'overdue_rentals',${array('overdue_list','x.due_date,x.rental_id')}`);
  }
  return `WITH ${ctes.join(',\n')} SELECT jsonb_build_object(${fields.join(',\n')}) AS data`;
}
