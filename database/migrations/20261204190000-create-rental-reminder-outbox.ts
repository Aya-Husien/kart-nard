import type { QueryInterface } from 'sequelize';

type Input = QueryInterface | { context: QueryInterface };
const qi = (input: Input) => 'context' in input ? input.context : input;

export async function up(input: Input): Promise<void> {
  const db = qi(input).sequelize;
  await db.transaction(async (transaction) => {
    await db.query(`
      CREATE TABLE rental_reminder_outbox (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        order_item_id integer NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
        kind text NOT NULL CHECK (kind IN ('DELIVERING','PICKUP','RETURN')),
        event_date date NOT NULL,
        state text NOT NULL DEFAULT 'PENDING' CHECK (state IN ('PENDING','SENT','SKIPPED','FAILED')),
        attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
        next_at timestamptz NOT NULL DEFAULT now(),
        processing_until timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        finished_at timestamptz,
        CONSTRAINT rental_reminder_event_uq UNIQUE (order_item_id,kind,event_date)
      );
      CREATE UNIQUE INDEX rental_reminder_delivering_uq ON rental_reminder_outbox(order_item_id)
        WHERE kind='DELIVERING';
      CREATE INDEX rental_reminder_pending_idx ON rental_reminder_outbox(next_at,id) WHERE state='PENDING';
      CREATE INDEX rental_reminder_pickup_idx ON order_items(requested_start_date,id)
        WHERE item_type='RENTAL' AND status IN ('CONFIRMED','PREPARING','DELIVERING');
      CREATE INDEX rental_reminder_due_idx ON rentals(due_date,order_item_id) WHERE actual_return_date IS NULL;
    `, { transaction });
  });
}

export async function down(input: Input): Promise<void> {
  const db = qi(input).sequelize;
  await db.transaction(async (transaction) => {
    await db.query(`DROP INDEX rental_reminder_due_idx; DROP INDEX rental_reminder_pickup_idx; DROP TABLE rental_reminder_outbox;`, { transaction });
  });
}
