import type { QueryInterface } from 'sequelize';

// Supports both Sequelize CLI (QueryInterface) and the earlier Umzug context wrapper.
type MigrationInput = QueryInterface | { context: QueryInterface };
function queryInterface(input: MigrationInput): QueryInterface {
  return 'context' in input ? input.context : input;
}

export async function up(input: MigrationInput): Promise<void> {
  const qi = queryInterface(input);
  await qi.sequelize.transaction(async (transaction) => {
    await qi.sequelize.query(`
      ALTER TABLE order_items
        ADD COLUMN requested_start_date DATE,
        ADD COLUMN requested_end_date DATE;

      -- Legacy orders previously booked immediately without user-selected dates.
      -- Preserve duration and infer their original planned window from order creation.
      UPDATE order_items oi
      SET requested_start_date = (o.created_at AT TIME ZONE 'Asia/Damascus')::date,
          requested_end_date = (o.created_at AT TIME ZONE 'Asia/Damascus')::date + oi.rental_duration
      FROM orders o
      WHERE o.id = oi.order_id AND oi.item_type = 'RENTAL';

      ALTER TABLE order_items ADD COLUMN requested_period DATERANGE
        GENERATED ALWAYS AS (
          CASE WHEN requested_start_date IS NOT NULL AND requested_end_date > requested_start_date
               THEN daterange(requested_start_date, requested_end_date, '[)') ELSE NULL END
        ) STORED;

      ALTER TABLE order_items ADD CONSTRAINT order_items_booking_dates_ck CHECK (
        (item_type = 'PURCHASE' AND requested_start_date IS NULL AND requested_end_date IS NULL AND rental_duration IS NULL)
        OR (item_type = 'RENTAL' AND requested_start_date IS NOT NULL AND requested_end_date IS NOT NULL
            AND rental_duration IS NOT NULL AND rental_duration >= 1
            AND requested_end_date - requested_start_date = rental_duration)
      );

      -- Enforce the new 30-day maximum on new/edited bookings, without truncating older
      -- historical rentals or preventing status updates to legacy rentals longer than 30 days.
      CREATE FUNCTION kart_nard_check_booking_duration() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.item_type = 'RENTAL' AND NEW.rental_duration > 30 THEN
          RAISE EXCEPTION 'Rental duration must not exceed 30 days' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END;
      $$;
      CREATE TRIGGER order_items_booking_duration_trg
        BEFORE INSERT OR UPDATE OF item_type, rental_duration, requested_start_date, requested_end_date
        ON order_items FOR EACH ROW EXECUTE FUNCTION kart_nard_check_booking_duration();

      CREATE INDEX order_items_requested_period_gist_idx
        ON order_items USING GIST (requested_period)
        WHERE item_type = 'RENTAL' AND status IN ('PENDING','CONFIRMED','PREPARING');
      CREATE INDEX order_items_booking_game_status_idx
        ON order_items (game_id, status, item_type)
        WHERE status IN ('PENDING','CONFIRMED','PREPARING','DELIVERING','DELIVERED');
    `, { transaction });
  });
}

export async function down(input: MigrationInput): Promise<void> {
  const qi = queryInterface(input);
  await qi.sequelize.transaction(async (transaction) => {
    await qi.sequelize.query(`
      DROP TRIGGER order_items_booking_duration_trg ON order_items;
      DROP FUNCTION kart_nard_check_booking_duration();
      DROP INDEX order_items_booking_game_status_idx;
      DROP INDEX order_items_requested_period_gist_idx;
      ALTER TABLE order_items DROP CONSTRAINT order_items_booking_dates_ck,
        DROP COLUMN requested_period, DROP COLUMN requested_end_date, DROP COLUMN requested_start_date;
    `, { transaction });
  });
}
