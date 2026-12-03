import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { RefundStatus } from '../enums/subscription-status.enum.js';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';

const ACTIVE_SUBSCRIPTION_INDEX = 'subscriptions_one_non_ended_per_user';

type SubscriptionKind = 'B2C' | 'B2B';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof UniqueConstraintError)) return false;
  return (error.parent as { constraint?: string } | undefined)?.constraint === constraint;
}

@Injectable()
export class SubscriptionCreationService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: SubscriptionsRepository,
  ) {}

  createForCustomer(userId: number, packageId: number) {
    return this.create(userId, packageId, 'B2C');
  }

  createForCafeOwner(userId: number, packageId: number) {
    return this.create(userId, packageId, 'B2B');
  }

  private async create(userId: number, packageId: number, kind: SubscriptionKind) {
    try {
      return await this.db.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
        async (transaction) => {
          const pkg = await this.repository.findPackageForCreation(packageId, transaction);
          if (!pkg || pkg.status !== 'ACTIVE' || pkg.kind !== kind) {
            throw new BadRequestException({
              code: 'INVALID_PACKAGE',
              message: `Choose an active ${kind} package`,
            });
          }

          let cafeId: number | null = null;
          if (kind === 'B2B') {
            const cafe = await this.repository.findOwnedCafeForSubscription(userId, transaction);
            if (!cafe) {
              throw new ConflictException({
                code: 'CAFE_NOT_REGISTERED',
                message: 'An approved cafe is required before creating a B2B subscription',
              });
            }
            if (cafe.status !== 'ACTIVE') {
              throw new ConflictException({
                code: 'CAFE_INACTIVE',
                message: 'The cafe must be active to create a B2B subscription',
              });
            }
            cafeId = cafe.id;
          }

          const subscription = await this.repository.createPendingSubscription(
            {
              user_id: userId,
              package_id: pkg.id,
              cafe_id: cafeId,
              package_price_snapshot: pkg.monthly_price,
            },
            transaction,
          );

          return {
            message: 'Subscription request created successfully',
            id: subscription.id,
            user_id: subscription.user_id,
            package_id: subscription.package_id,
            cafe_id: subscription.cafe_id,
            status: subscription.status,
            package_price_snapshot: subscription.package_price_snapshot,
            created_at: subscription.created_at,
          };
        },
      );
    } catch (error) {
      if (isUniqueViolation(error, ACTIVE_SUBSCRIPTION_INDEX)) {
        throw new ConflictException({
          code: 'ACTIVE_SUBSCRIPTION_EXISTS',
          message: 'You already have a subscription that has not ended',
        });
      }
      throw error;
    }
  }
}
