import type { QueryInterface } from 'sequelize';

export async function up(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.sequelize.query(`
      ALTER TABLE orders ADD COLUMN fulfilled_at timestamptz NULL;

      -- Historical rental orders have reliable item handover times. Do not invent
      -- a timestamp for old purchases or incomplete/inconsistent rental history.
      WITH historical AS (
        SELECT o.id, max(r.start_date) AS fulfilled_at
        FROM orders o JOIN order_items oi ON oi.order_id=o.id
        LEFT JOIN rentals r ON r.order_item_id=oi.id
        WHERE o.order_type='RENTAL' AND o.status IN ('DELIVERED','COMPLETED')
        GROUP BY o.id
        HAVING bool_and(oi.item_type='RENTAL' AND oi.status IN ('DELIVERED','COMPLETED'))
           AND count(*)=count(r.start_date)
      )
      UPDATE orders o SET fulfilled_at=h.fulfilled_at FROM historical h WHERE o.id=h.id;

      CREATE FUNCTION kn_statistics_fulfilled_at() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='UPDATE' THEN
          IF OLD.fulfilled_at IS NOT NULL THEN
            NEW.fulfilled_at := OLD.fulfilled_at;
          ELSIF OLD.status IN ('DELIVERED','COMPLETED') THEN
            -- Never assign a guessed timestamp to an already fulfilled legacy order.
            NEW.fulfilled_at := OLD.fulfilled_at;
          ELSIF NEW.status IN ('DELIVERED','COMPLETED') THEN
            NEW.fulfilled_at := clock_timestamp();
          ELSE
            NEW.fulfilled_at := NULL;
          END IF;
        ELSIF NEW.status IN ('DELIVERED','COMPLETED') THEN
          -- Explicit historical timestamps are supported for development seed data.
          NEW.fulfilled_at := COALESCE(NEW.fulfilled_at, clock_timestamp());
        ELSE
          NEW.fulfilled_at := NULL;
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER kn_statistics_fulfilled_at_trigger
        BEFORE INSERT OR UPDATE OF status, fulfilled_at ON orders
        FOR EACH ROW EXECUTE FUNCTION kn_statistics_fulfilled_at();

      -- Add only reporting-specific indexes. Verify existing equivalent indexes
      -- before deployment to a large database; these builds take ordinary DDL locks.
      -- Reuse an existing usable leading-column B-tree index if present.
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
          JOIN pg_am a ON a.oid=c.relam JOIN pg_attribute col ON col.attrelid=i.indrelid AND col.attnum=i.indkey[0]
          WHERE i.indrelid='orders'::regclass AND col.attname='created_at' AND a.amname='btree'
            AND i.indisvalid AND i.indisready AND i.indpred IS NULL
        ) THEN
          CREATE INDEX kn_stats_orders_created_at_idx ON orders(created_at);
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid=i.indexrelid
          JOIN pg_am a ON a.oid=c.relam JOIN pg_attribute col ON col.attrelid=i.indrelid AND col.attnum=i.indkey[0]
          WHERE i.indrelid='order_items'::regclass AND col.attname='order_id' AND a.amname='btree'
            AND i.indisvalid AND i.indisready AND i.indpred IS NULL
        ) THEN
          CREATE INDEX kn_stats_order_items_order_id_idx ON order_items(order_id);
        END IF;
      END;
      $$;
      CREATE INDEX kn_stats_orders_fulfilled_at_idx ON orders (fulfilled_at)
        WHERE status IN ('DELIVERED','COMPLETED');
      CREATE INDEX kn_stats_rentals_open_due_idx ON rentals (due_date, id)
        WHERE actual_return_date IS NULL;
    `, { transaction });
  });
}

export async function down(queryInterface: QueryInterface): Promise<void> {
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.sequelize.query(`
      DROP TRIGGER kn_statistics_fulfilled_at_trigger ON orders;
      DROP FUNCTION kn_statistics_fulfilled_at();
      DROP INDEX kn_stats_rentals_open_due_idx;
      DROP INDEX kn_stats_orders_fulfilled_at_idx;
      DROP INDEX IF EXISTS kn_stats_order_items_order_id_idx;
      DROP INDEX IF EXISTS kn_stats_orders_created_at_idx;
      ALTER TABLE orders DROP COLUMN fulfilled_at;
    `, { transaction });
  });
}
