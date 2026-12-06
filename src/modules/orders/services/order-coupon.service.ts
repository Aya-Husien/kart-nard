import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Transaction } from 'sequelize';
import { cents, discountFor } from '../order-policy.js';
import { OrdersRepository } from '../repositories/orders.repository.js';

@Injectable()
export class OrderCouponService {
  constructor(private readonly repository: OrdersRepository) {}

  async apply(
    userId: number,
    code: string,
    total: bigint,
    transaction: Transaction,
    consume = true,
  ) {
    // Always lock the coupon definition before the assigned user coupon.
    const reference = await this.repository.findCouponReference(
      userId,
      code,
      transaction,
    );
    if (!reference) throw new NotFoundException('Coupon not found');
    const coupon = await this.repository.lockCoupon(
      reference.coupon_id,
      transaction,
      consume,
    );
    if (!coupon) throw new NotFoundException('Coupon not found');
    const assigned = await this.repository.lockUserCoupon(
      reference.id,
      userId,
      code,
      transaction,
      consume,
    );
    if (!assigned || assigned.coupon_id !== coupon.id)
      throw new NotFoundException('Coupon not found');
    if (assigned.is_used) throw new ConflictException('Coupon already used');
    const now = Date.now();
    if (
      coupon.status !== 'ACTIVE' ||
      !['RENTAL', 'BOTH'].includes(coupon.applicable_to) ||
      now < new Date(coupon.valid_from).getTime() ||
      now >= new Date(coupon.valid_until).getTime() ||
      now >= new Date(assigned.expires_at).getTime()
    ) {
      throw new ConflictException('Coupon is not valid for this order');
    }
    if (total < cents(coupon.min_order_amount))
      throw new BadRequestException('Minimum coupon order amount not met');
    const usage = await this.repository.countUsedCoupons(
      coupon.id,
      transaction,
    );
    if (usage >= coupon.usage_limit)
      throw new ConflictException('Coupon usage limit reached');
    const discount = discountFor(
      total,
      coupon.discount_type,
      cents(coupon.discount_value),
    );
    if (consume) await this.repository.markCouponUsed(assigned.id, transaction);
    return { id: assigned.id, discount };
  }
}
