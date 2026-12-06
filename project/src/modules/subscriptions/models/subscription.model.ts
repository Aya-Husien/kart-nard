import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
  BelongsTo,
} from 'sequelize-typescript';
import { User } from '../../users/models/user.model.js';
import { Package } from '../../packages/package.model.js';
import { Cafe } from '../../cafe/cafe.model.js';
import { RefundReason, RefundStatus, SubscriptionStatus } from '../enums/subscription-status.enum.js';

@Table({
  tableName: 'subscriptions',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class Subscription extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @ForeignKey(() => User)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare user_id: number;

  @BelongsTo(() => User, 'user_id')
  declare user: User;

  @ForeignKey(() => Package)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare package_id: number;

  @BelongsTo(() => Package)
  declare package: Package;

  @ForeignKey(() => Cafe)
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare cafe_id: number | null;

  @BelongsTo(() => Cafe)
  declare cafe: Cafe | null;

  @Column({
    type: DataType.ENUM(...Object.values(SubscriptionStatus)),
    allowNull: false,
    defaultValue: SubscriptionStatus.PENDING,
  })
  declare status: SubscriptionStatus;

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare package_price_snapshot: string;

  // The latest admin who handled this subscription (approval, rejection,
  // or cancellation). No separate actor columns are maintained.
  @ForeignKey(() => User)
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare handled_by: number | null;

  @BelongsTo(() => User, 'handled_by')
  declare handler: User | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare admin_approved_at: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare selection_deadline_at: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare games_finalized_at: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare first_delivery_at: Date | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare cancelled_at: Date | null;


@Column({
  type: DataType.ENUM(...Object.values(RefundStatus)),
  allowNull: false,
  defaultValue: RefundStatus.NOT_REQUIRED,
})
declare refund_status: RefundStatus;

@Column({
  type: DataType.DECIMAL(12, 2),
  allowNull: false,
  defaultValue: 0,
})
declare refund_amount: string;

@Column({
  type: DataType.ENUM(...Object.values(RefundReason)),
  allowNull: true,
})
declare refund_reason: RefundReason | null;

@Column({
  type: DataType.DATE,
  allowNull: true,
})
declare refunded_at: Date | null;


  declare created_at: Date;
  declare updated_at: Date;
}
