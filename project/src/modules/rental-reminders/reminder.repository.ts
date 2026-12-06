import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { REMINDER_ATTEMPTS, REMINDER_BATCH, type ReminderKind } from './reminder.config.js';

export type ReminderMessage = { id: number; kind: ReminderKind; order_id: number; game_name: string; quantity: number; email: string; event_date: string; attempts: number };

@Injectable()
export class ReminderRepository {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  // Part of the existing order-status transaction. The unique constraint makes replay safe.
  async recordDelivering(itemId: number, transaction: Transaction): Promise<number | undefined> {
    const [row] = await this.db.query<{ id: number }>(`
      INSERT INTO rental_reminder_outbox(order_item_id,kind,event_date)
      VALUES ($itemId,'DELIVERING',(now() AT TIME ZONE 'Asia/Damascus')::date)
      ON CONFLICT DO NOTHING RETURNING id
    `, { bind: { itemId }, transaction, type: QueryTypes.SELECT });
    return row?.id;
  }

  // One set-based write for both kinds; no per-item query or eager loading.
  async createDaily(): Promise<void> {
    await this.db.query(`
      INSERT INTO rental_reminder_outbox(order_item_id,kind,event_date)
      SELECT i.id,'PICKUP',i.requested_start_date
      FROM order_items i JOIN orders o ON o.id=i.order_id JOIN users u ON u.id=o.user_id
      LEFT JOIN subscriptions s ON s.id=o.subscription_id
      WHERE i.item_type='RENTAL' AND i.status IN ('CONFIRMED','PREPARING','DELIVERING')
        AND i.requested_start_date=(now() AT TIME ZONE 'Asia/Damascus')::date+1
        AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL
        AND (o.subscription_id IS NULL OR s.status='ACTIVE')
      UNION ALL
      SELECT i.id,'RETURN',(r.due_date AT TIME ZONE 'Asia/Damascus')::date
      FROM rentals r JOIN order_items i ON i.id=r.order_item_id JOIN orders o ON o.id=i.order_id
      JOIN users u ON u.id=o.user_id
      WHERE r.actual_return_date IS NULL AND i.item_type='RENTAL' AND i.status='DELIVERED'
        AND r.due_date >= (((now() AT TIME ZONE 'Asia/Damascus')::date+1)::timestamp AT TIME ZONE 'Asia/Damascus')
        AND r.due_date < (((now() AT TIME ZONE 'Asia/Damascus')::date+2)::timestamp AT TIME ZONE 'Asia/Damascus')
        AND u.status='ACTIVE' AND u.email_verified_at IS NOT NULL
      ON CONFLICT DO NOTHING
    `, { type: QueryTypes.INSERT });
  }

  // Atomic bounded lease; no DB lock is held during Redis calls. Recovery across replicas.
  async leasePending(): Promise<{ id: number }[]> {
    return this.db.query<{ id: number }>(`
      WITH due AS (
        SELECT id FROM rental_reminder_outbox WHERE state='PENDING' AND next_at<=now()
          AND (processing_until IS NULL OR processing_until<=now())
        ORDER BY next_at,id LIMIT $batch FOR UPDATE SKIP LOCKED
      )
      UPDATE rental_reminder_outbox n SET next_at=now()+interval '90 seconds'
      FROM due WHERE n.id=due.id RETURNING n.id
    `, { bind: { batch: REMINDER_BATCH }, type: QueryTypes.SELECT });
  }

  // A claim, recipient lookup, and eligibility recheck in one SQL statement.
  // Mark ineligible or exhausted records terminal instead of polling indefinitely.
  async claim(id: number): Promise<ReminderMessage | undefined> {
    const [row] = await this.db.query<ReminderMessage>(`
      WITH candidate AS (
        SELECT n.id, n.kind, n.event_date, n.attempts, o.id AS order_id, g.name AS game_name,
          i.quantity, u.email,
          (u.status='ACTIVE' AND u.email_verified_at IS NOT NULL AND CASE n.kind
            WHEN 'DELIVERING' THEN i.status='DELIVERING' AND (o.subscription_id IS NULL OR s.status='ACTIVE')
            WHEN 'PICKUP' THEN i.item_type='RENTAL' AND i.status IN ('CONFIRMED','PREPARING','DELIVERING')
              AND i.requested_start_date=n.event_date AND n.event_date>(now() AT TIME ZONE 'Asia/Damascus')::date
              AND (o.subscription_id IS NULL OR s.status='ACTIVE')
            WHEN 'RETURN' THEN i.item_type='RENTAL' AND i.status='DELIVERED' AND r.id IS NOT NULL
              AND r.actual_return_date IS NULL AND (r.due_date AT TIME ZONE 'Asia/Damascus')::date=n.event_date
              AND n.event_date>(now() AT TIME ZONE 'Asia/Damascus')::date
            ELSE false END) IS TRUE AS eligible
        FROM rental_reminder_outbox n JOIN order_items i ON i.id=n.order_item_id
        JOIN orders o ON o.id=i.order_id JOIN users u ON u.id=o.user_id JOIN games g ON g.id=i.game_id
        LEFT JOIN rentals r ON r.order_item_id=i.id LEFT JOIN subscriptions s ON s.id=o.subscription_id
        WHERE n.id=$id AND n.state='PENDING' AND (n.processing_until IS NULL OR n.processing_until<=now())
        FOR UPDATE OF n
      ), claimed AS (
        UPDATE rental_reminder_outbox n SET
          state=CASE WHEN NOT c.eligible THEN 'SKIPPED' WHEN c.attempts >= $max THEN 'FAILED' ELSE 'PENDING' END,
          attempts=CASE WHEN c.eligible AND c.attempts<$max THEN c.attempts+1 ELSE c.attempts END,
          processing_until=CASE WHEN c.eligible AND c.attempts<$max THEN now()+interval '5 minutes' ELSE NULL END,
          finished_at=CASE WHEN NOT c.eligible OR c.attempts >= $max THEN now() ELSE NULL END
        FROM candidate c WHERE n.id=c.id
        RETURNING n.id,n.state,n.attempts,c.kind,c.event_date::text AS event_date,c.order_id,c.game_name,c.quantity,c.email
      ) SELECT id,kind,event_date,order_id,game_name,quantity,email,attempts FROM claimed WHERE state='PENDING'
    `, { bind: { id, max: REMINDER_ATTEMPTS }, type: QueryTypes.SELECT });
    return row;
  }

  async sent(row: ReminderMessage): Promise<void> {
    await this.db.query(`UPDATE rental_reminder_outbox SET state='SENT',finished_at=now(),processing_until=NULL
      WHERE id=$id AND state='PENDING' AND attempts=$attempt`, { bind: { id: row.id, attempt: row.attempts }, type: QueryTypes.UPDATE });
  }

  async failed(row: ReminderMessage): Promise<void> {
    await this.db.query(`UPDATE rental_reminder_outbox SET
      state=CASE WHEN attempts >= $max THEN 'FAILED' ELSE 'PENDING' END,
      finished_at=CASE WHEN attempts >= $max THEN now() ELSE NULL END,
      processing_until=NULL,next_at=now()+interval '1 minute'
      WHERE id=$id AND state='PENDING' AND attempts=$attempt`,
      { bind: { id: row.id, attempt: row.attempts, max: REMINDER_ATTEMPTS }, type: QueryTypes.UPDATE });
  }
}
