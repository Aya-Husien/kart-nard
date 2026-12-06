import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { SubscriptionStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionTransitionPolicy } from '../policies/subscription-transition.policy.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

const SELECTION_WINDOW_HOURS = 72;

@Injectable()
export class SubscriptionApprovalService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  async approve(subscriptionId: number, adminId: number) {
    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        // Lock order is Subscription -> Package -> User -> Cafe.
        const subscription = await this.repository.lockById(subscriptionId, transaction);
        if (!subscription) {
          throw new NotFoundException({
            code: 'SUBSCRIPTION_NOT_FOUND',
            message: 'Subscription not found',
          });
        }

        SubscriptionTransitionPolicy.assertAllowed(
          subscription.status,
          SubscriptionStatus.APPROVED,
        );

        const pkg = await this.repository.findPackageForApproval(
          subscription.package_id,
          transaction,
        );
        const user = await this.repository.findUserForApproval(
          subscription.user_id,
          transaction,
        );

        if (!pkg || pkg.status !== 'ACTIVE') {
          throw new ConflictException({
            code: 'PACKAGE_NOT_ACTIVE',
            message: 'The subscription package is no longer active',
          });
        }

        if (!user || user.status !== 'ACTIVE' || user.role !== 'CUSTOMER') {
          throw new ConflictException({
            code: 'CUSTOMER_NOT_ELIGIBLE',
            message: 'The customer account must be active to approve this subscription',
          });
        }

        if (subscription.cafe_id === null) {
          if (pkg.kind !== 'B2C') {
            throw new BadRequestException({
              code: 'SUBSCRIPTION_PACKAGE_KIND_MISMATCH',
              message: 'A B2C subscription must reference a B2C package',
            });
          }
        } else {
          if (pkg.kind !== 'B2B') {
            throw new BadRequestException({
              code: 'SUBSCRIPTION_PACKAGE_KIND_MISMATCH',
              message: 'A B2B subscription must reference a B2B package',
            });
          }

          const cafe = await this.repository.findCafeForApproval(
            subscription.cafe_id,
            subscription.user_id,
            transaction,
          );
          if (!cafe || cafe.status !== 'ACTIVE') {
            throw new ConflictException({
              code: 'CAFE_NOT_ELIGIBLE',
              message: 'The cafe must exist, belong to the customer, and be active',
            });
          }
        }

        const approvedAt = await this.repository.getDatabaseNow(transaction);
        const selectionDeadlineAt = new Date(
          approvedAt.getTime() + SELECTION_WINDOW_HOURS * 60 * 60 * 1000,
        );

        await this.repository.markApproved(
          subscription,
          { adminId, approvedAt, selectionDeadlineAt },
          transaction,
        );

        return {
          message: 'Subscription approved and payment confirmed successfully',
          id: subscription.id,
          status: SubscriptionStatus.APPROVED,
          handled_by: adminId,
          admin_approved_at: approvedAt,
          selection_deadline_at: selectionDeadlineAt,
        };
      },
    );
  }
}
