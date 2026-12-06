import { Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Op, QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Subscription } from '../models/subscription.model.js';
import type { PackageKind } from '../../packages/package.model.js';
import {
  RefundReason,
  RefundStatus,
  SubscriptionStatus,
} from '../enums/subscription-status.enum.js';

export interface SubscriptionPackageForCreation {
  id: number;
  kind: PackageKind;
  status: 'ACTIVE' | 'INACTIVE';
  monthly_price: string;
}

export interface OwnedCafeForSubscription {
  id: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface LockedSubscriptionOrder {
  id: number;
  status: string;
  has_dispatch_started: boolean;
  has_delivered_item: boolean;
}
export interface SubscriptionPackageForApproval {
  id: number;
  kind: PackageKind;
  status: 'ACTIVE' | 'INACTIVE';
  monthly_price: string;
}

export interface SubscriptionUserForApproval {
  id: number;
  status: string;
  role: string;
}

export interface SubscriptionCafeForApproval {
  id: number;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface MarkSubscriptionApprovedData {
  adminId: number;
  approvedAt: Date;
  selectionDeadlineAt: Date;
}
const ADMIN_SUBSCRIPTION_SELECT = `SELECT
         s.id, s.user_id, s.package_id, s.cafe_id, s.status,
         s.package_price_snapshot, s.handled_by, s.admin_approved_at,
         s.selection_deadline_at, s.games_finalized_at, s.first_delivery_at,
         s.cancelled_at, s.refund_status, s.refund_amount, s.refund_reason,
         s.refunded_at, s.created_at, s.updated_at,
         u.name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
         p.name AS package_name, p.kind AS package_kind,
         p.games_per_week, p.max_c_games,
         c.name AS cafe_name,
         h.name AS handled_by_name
       FROM subscriptions s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN packages p ON p.id = s.package_id
       LEFT JOIN cafes c ON c.id = s.cafe_id
       LEFT JOIN users h ON h.id = s.handled_by`;

@Injectable()
export class SubscriptionsRepository {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Subscription)
    private readonly subscriptions: typeof Subscription,
  ) {}

  listForAdmin(filter: { status?: SubscriptionStatus; cursor?: number; limit: number }) {
    return this.db.query<Record<string, unknown>>(
      `${ADMIN_SUBSCRIPTION_SELECT}
       WHERE ($status::text IS NULL OR s.status::text = $status::text)
         AND ($cursor::int IS NULL OR s.id < $cursor::int)
       ORDER BY s.id DESC
       LIMIT $limit`,
      {
        bind: {
          status: filter.status ?? null,
          cursor: filter.cursor ?? null,
          limit: filter.limit,
        },
        type: QueryTypes.SELECT,
      },
    );
  }

  async findOneForAdmin(id: number): Promise<Record<string, unknown> | undefined> {
    const rows = await this.db.query<Record<string, unknown>>(
      `${ADMIN_SUBSCRIPTION_SELECT}
       WHERE s.id = $id`,
      { bind: { id }, type: QueryTypes.SELECT },
    );
    return rows[0];
  }

  listMine(userId: number) {
    return this.db.query<Record<string, unknown>>(
      `SELECT
         s.id, s.user_id, s.package_id, s.cafe_id, s.status,
         s.package_price_snapshot, s.handled_by, s.admin_approved_at,
         s.selection_deadline_at, s.games_finalized_at, s.first_delivery_at,
         s.cancelled_at, s.refund_status, s.refund_amount, s.refund_reason,
         s.refunded_at, s.created_at, s.updated_at,
         p.name AS package_name, p.kind AS package_kind,
         p.games_per_week, p.max_c_games,
         c.name AS cafe_name
       FROM subscriptions s
       INNER JOIN packages p ON p.id = s.package_id
       LEFT JOIN cafes c ON c.id = s.cafe_id
       WHERE s.user_id = $userId
       ORDER BY s.id DESC
       LIMIT 50`,
      { bind: { userId }, type: QueryTypes.SELECT },
    );
  }

  lockById(id: number, transaction: Transaction) {
    return this.subscriptions.findByPk(id, {
      transaction,
      lock: transaction.LOCK.UPDATE,
    });
  }
  findPackageForApproval(
    packageId: number,
    transaction: Transaction,
  ): Promise<SubscriptionPackageForApproval | undefined> {
    return this.db
      .query<SubscriptionPackageForApproval>(
        `SELECT id, kind, status, monthly_price
         FROM packages
         WHERE id = $packageId
         FOR SHARE`,
        {
          bind: { packageId },
          transaction,
          type: QueryTypes.SELECT,
        },
      )
      .then((rows) => rows[0]);
  }

  findUserForApproval(
    userId: number,
    transaction: Transaction,
  ): Promise<SubscriptionUserForApproval | undefined> {
    return this.db
      .query<SubscriptionUserForApproval>(
        `SELECT
           u.id,
           u.status,
           r.name AS role
         FROM users u
         INNER JOIN roles r ON r.id = u.role_id
         WHERE u.id = $userId
         FOR SHARE OF u`,
        {
          bind: { userId },
          transaction,
          type: QueryTypes.SELECT,
        },
      )
      .then((rows) => rows[0]);
  }

  findCafeForApproval(
    cafeId: number,
    userId: number,
    transaction: Transaction,
  ): Promise<SubscriptionCafeForApproval | undefined> {
    return this.db
      .query<SubscriptionCafeForApproval>(
        `SELECT id, status
         FROM cafes
         WHERE id = $cafeId
           AND user_id = $userId
         FOR SHARE`,
        {
          bind: { cafeId, userId },
          transaction,
          type: QueryTypes.SELECT,
        },
      )
      .then((rows) => rows[0]);
  }

  async getDatabaseNow(transaction: Transaction): Promise<Date> {
    const rows = await this.db.query<{ now: Date | string }>(
      `SELECT clock_timestamp() AS now`,
      {
        transaction,
        type: QueryTypes.SELECT,
      },
    );

    return new Date(rows[0].now);
  }

  async markApproved(
    subscription: Subscription,
    data: MarkSubscriptionApprovedData,
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        status: SubscriptionStatus.APPROVED,
        handled_by: data.adminId,
        admin_approved_at: data.approvedAt,
        selection_deadline_at: data.selectionDeadlineAt,
      },
      { transaction },
    );
  }

  async markRejected(
    subscription: Subscription,
    adminId: number,
    rejectedAt: Date,
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        status: SubscriptionStatus.REJECTED,
        handled_by: adminId,
        updated_at: rejectedAt,
      },
      { transaction, silent: true },
    );
  }

  lockOverdueApproved(
    now: Date,
    limit: number,
    transaction: Transaction,
  ): Promise<Subscription[]> {
    return this.subscriptions.findAll({
      where: {
        status: SubscriptionStatus.APPROVED,
        selection_deadline_at: { [Op.lte]: now },
      },
      order: [['id', 'ASC']],
      limit,
      transaction,
      lock: transaction.LOCK.UPDATE,
      skipLocked: true,
    });
  }

  async markExpired(
    subscription: Subscription,
    data: {
      refundStatus: RefundStatus;
      refundAmount: string;
      refundReason: RefundReason;
      expiredAt: Date;
    },
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        status: SubscriptionStatus.EXPIRED,
        handled_by: null,
        refund_status: data.refundStatus,
        refund_amount: data.refundAmount,
        refund_reason: data.refundReason,
        refunded_at: null,
        updated_at: data.expiredAt,
      },
      { transaction, silent: true },
    );
  }

  async allWeeklyOrderItemsCompleted(
    subscriptionId: number,
    transaction: Transaction,
  ): Promise<boolean> {
    const rows = await this.db.query<{ completed: boolean }>(
      `SELECT
         COUNT(DISTINCT o.id) = 4
         AND COUNT(DISTINCT o.week_number)
             FILTER (WHERE o.week_number IN (1, 2, 3, 4)) = 4
         AND COUNT(DISTINCT o.id) FILTER (WHERE oi.id IS NOT NULL) = 4
         AND COUNT(oi.id)
             FILTER (WHERE oi.status IS DISTINCT FROM 'COMPLETED') = 0
         AS completed
       FROM orders o
       LEFT JOIN order_items oi ON oi.order_id = o.id
       WHERE o.subscription_id = $subscriptionId`,
      {
        bind: { subscriptionId },
        transaction,
        type: QueryTypes.SELECT,
      },
    );

    return rows[0]?.completed === true;
  }

  async markCompleted(
    subscription: Subscription,
    completedAt: Date,
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        status: SubscriptionStatus.COMPLETED,
        updated_at: completedAt,
      },
      { transaction, silent: true },
    );
  }
  findPackageForCreation(
    packageId: number,
    transaction: Transaction,
  ): Promise<SubscriptionPackageForCreation | undefined> {
    return this.db.query<SubscriptionPackageForCreation>(
      `SELECT id, kind, status, monthly_price
       FROM packages
       WHERE id = $packageId
       FOR SHARE`,
      { bind: { packageId }, transaction, type: QueryTypes.SELECT },
    ).then((rows) => rows[0]);
  }

  findOwnedCafeForSubscription(
    userId: number,
    transaction: Transaction,
  ): Promise<OwnedCafeForSubscription | undefined> {
    return this.db.query<OwnedCafeForSubscription>(
      `SELECT id, status
       FROM cafes
       WHERE user_id = $userId
       FOR SHARE`,
      { bind: { userId }, transaction, type: QueryTypes.SELECT },
    ).then((rows) => rows[0]);
  }

  createPendingSubscription(
    data: {
      user_id: number;
      package_id: number;
      cafe_id: number | null;
      package_price_snapshot: string;
    },
    transaction: Transaction,
  ): Promise<Subscription> {
    return this.subscriptions.create(
      {
        ...data,
        status: SubscriptionStatus.PENDING,
        handled_by: null,
        admin_approved_at: null,
        selection_deadline_at: null,
        games_finalized_at: null,
        cancelled_at: null,
        refund_status: RefundStatus.NOT_REQUIRED,
        refund_amount: '0.00',
        refund_reason: null,
        refunded_at: null,
      },
      { transaction },
    );
  }

  /**
   * Reads the immutable subscription link before acquiring locks. Callers must
   * then lock the subscription row before locking/updating the order row.
   */
  async findOrderSubscriptionId(
    orderId: number,
    transaction: Transaction,
  ): Promise<number | null> {
    const rows = await this.db.query<{ subscription_id: number | null }>(
      'SELECT subscription_id FROM orders WHERE id = $orderId',
      {
        bind: { orderId },
        transaction,
        type: QueryTypes.SELECT,
      },
    );
    return rows[0]?.subscription_id ?? null;
  }

  /**
   * Locks every weekly order in deterministic ID order. The subscription row
   * must already be locked by the caller. This is the same lock order used by
   * OrderStatusService when an order belongs to a subscription.
   */
  lockOrdersForCancellation(
    subscriptionId: number,
    transaction: Transaction,
  ): Promise<LockedSubscriptionOrder[]> {
    return this.db.query<LockedSubscriptionOrder>(
      `SELECT
         o.id,
         o.status,
         (
           o.status = 'DELIVERING'
           OR EXISTS (
             SELECT 1
             FROM order_items oi
             WHERE oi.order_id = o.id
               AND oi.status = 'DELIVERING'
           )
         ) AS has_dispatch_started,
         EXISTS (
           SELECT 1
           FROM order_items oi
           WHERE oi.order_id = o.id
             AND oi.status IN ('DELIVERED', 'COMPLETED')
         ) AS has_delivered_item
       FROM orders o
       WHERE o.subscription_id = $subscriptionId
       ORDER BY o.id ASC
       FOR UPDATE OF o`,
      {
        bind: { subscriptionId },
        transaction,
        type: QueryTypes.SELECT,
      },
    );
  }

  async cancel(
    subscription: Subscription,
    data: {
      handledBy: number | null;
      cancelledAt: Date;
      refundStatus: RefundStatus;
      refundAmount: string;
      refundReason: RefundReason | null;
    },
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        status: SubscriptionStatus.CANCELLED,
        handled_by: data.handledBy,
        cancelled_at: data.cancelledAt,
        refund_status: data.refundStatus,
        refund_amount: data.refundAmount,
        refund_reason: data.refundReason,
      },
      { transaction },
    );
  }

  async markRefundCompleted(
    subscription: Subscription,
    refundedAt: Date,
    transaction: Transaction,
  ): Promise<void> {
    await subscription.update(
      {
        refund_status: RefundStatus.COMPLETED,
        refunded_at: refundedAt,
      },
      { transaction },
    );
  }
}
