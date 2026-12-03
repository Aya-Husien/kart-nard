import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { CouponsQueryDto } from './coupons-query.dto.js';
import { LOYALTY } from './loyalty.config.js';
import { COUPON_STATUS_SQL, ISSUE_LOYALTY_SQL } from './coupons.sql.js';

type CouponRow = {
  id: number;
  coupon_id: number;
  user_id: number;
  code?: string;
  name: string;
  discount_type: string;
  discount_value: string;
  min_order_amount: string;
  applicable_to: string;
  status: string;
  valid_from: Date;
  expires_at: Date;
  used_at: Date | null;
  created_at: Date;
  is_loyalty: boolean;
};

@Injectable()
export class CouponsRepository {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  issueBatch(): Promise<number | null> {
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        // Test-only safety check against the actual connection, not just the URL.
        if (process.env.COUPONS_E2E_CRON === 'true') {
          const expected = new URL(process.env.DATABASE_URL!).pathname.slice(1);
          const [target] = await this.db.query<{ name: string }>(
            'SELECT current_database() AS name', { type: QueryTypes.SELECT, transaction },
          );
          if (target?.name !== expected || !/^kart_nard_orders_[0-9a-f]{12}_test$/.test(expected)) {
            throw new Error('Refusing to issue test rewards outside the isolated database');
          }
        }
        // Transaction-scoped lock shared by every API replica. No extra Redis service.
        const [lock] = await this.db.query<{ locked: boolean }>(
          'SELECT pg_try_advisory_xact_lock(7012026, 1) AS locked',
          { type: QueryTypes.SELECT, transaction },
        );
        if (!lock?.locked) return null;

        const [result] = await this.db.query<{ issued: number; credited: number }>(
          ISSUE_LOYALTY_SQL,
          { type: QueryTypes.SELECT, transaction, bind: {
            ordersRequired: LOYALTY.ordersRequired,
            discountPercent: LOYALTY.discountPercent,
            validityDays: LOYALTY.validityDays,
            minOrderAmount: LOYALTY.minOrderAmount,
            batchSize: LOYALTY.batchSize,
          } },
        );
        if (!result || result.credited !== result.issued * LOYALTY.ordersRequired) {
          throw new Error('Loyalty reward/order mismatch; transaction rolled back');
        }
        return result.issued;
      },
    );
  }

  async list(query: CouponsQueryDto, userId: number | undefined, showCode: boolean) {
    const bind: Record<string, string | number> = { limit: query.limit + 1 };
    const filters: string[] = [];
    if (userId !== undefined) {
      bind.userId = userId;
      filters.push('uc.user_id = $userId');
    }
    if (query.before_id !== undefined) {
      bind.beforeId = query.before_id;
      filters.push('uc.id < $beforeId');
    }
    if (query.status !== undefined) {
      bind.status = query.status;
      filters.push(`(${COUPON_STATUS_SQL}) = $status`);
    }
    // Only fixed SQL fragments are interpolated; every user value is bound.
    const where = filters.length ? `WHERE ${filters.join(' AND ')}` : '';
    const rows = await this.db.query<CouponRow>(`
      SELECT uc.id, uc.coupon_id, uc.user_id, ${showCode ? 'uc.code,' : ''}
        c.name, c.discount_type, c.discount_value, c.min_order_amount, c.applicable_to,
        ${COUPON_STATUS_SQL} AS status, c.valid_from,
        LEAST(uc.expires_at, c.valid_until) AS expires_at, uc.used_at, uc.created_at,
        EXISTS (SELECT 1 FROM orders o WHERE o.loyalty_user_coupon_id = uc.id) AS is_loyalty
      FROM user_coupons uc JOIN coupons c ON c.id = uc.coupon_id
      ${where} ORDER BY uc.id DESC LIMIT $limit
    `, { type: QueryTypes.SELECT, bind });
    const items = rows.slice(0, query.limit);
    return { items, next_cursor: rows.length > query.limit ? items[items.length - 1]!.id : null };
  }

  async deactivate(couponId: number): Promise<boolean> {
    // A definition issued by this job belongs to just one reward. Do not disable legacy/shared campaigns.
    const [row] = await this.db.query<{ id: number }>(`
      WITH changed AS (
        UPDATE coupons c SET status = 'INACTIVE'
        WHERE c.id = $couponId AND EXISTS (
          SELECT 1 FROM user_coupons uc JOIN orders o ON o.loyalty_user_coupon_id = uc.id
          WHERE uc.coupon_id = c.id
        )
        RETURNING c.id
      ) SELECT id FROM changed
    `, { type: QueryTypes.SELECT, bind: { couponId } });
    return Boolean(row);
  }
}
