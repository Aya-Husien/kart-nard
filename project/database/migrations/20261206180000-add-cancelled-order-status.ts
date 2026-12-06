import type { QueryInterface } from 'sequelize';

type Input = QueryInterface | { context: QueryInterface };
const qi = (input: Input) => ('context' in input ? input.context : input);

// Orders can be cancelled before dispatch (POST /orders/{id}/cancel, POST /admin/orders/{id}/cancel).
// ADD VALUE cannot be used in the same transaction that adds it, so no transaction here.
export async function up(input: Input): Promise<void> {
  const db = qi(input).sequelize;
  await db.query(`ALTER TYPE "enum_orders_status" ADD VALUE IF NOT EXISTS 'CANCELLED'`);
  await db.query(`ALTER TYPE "enum_order_items_status" ADD VALUE IF NOT EXISTS 'CANCELLED'`);
}

// Postgres cannot drop an enum value. Cancelled rows stay readable; nothing to undo.
export async function down(): Promise<void> {}
