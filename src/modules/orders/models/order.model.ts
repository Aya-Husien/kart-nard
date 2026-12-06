import { Table, Column, DataType, Model, ForeignKey, BelongsTo } from 'sequelize-typescript';
import { OrderType } from '../enums/order-type.enum.js';
import { OrderStatus } from '../enums/order-status.enum.js';
import { Subscription } from '../../subscriptions/models/subscription.model.js';

export type AddressSnapshot = string;

@Table({
  tableName: 'orders',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class Order extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare user_id: number;
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare address_id: number | null;
  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  declare address_snapshot: AddressSnapshot;

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare user_coupon_id: number | null;

  @ForeignKey(() => Subscription)
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare subscription_id: number | null;

  @BelongsTo(() => Subscription)
  declare subscription: Subscription | null;

  @Column({ type: DataType.SMALLINT, allowNull: true })
  declare week_number: number | null;

  @Column({ type: DataType.DATE, allowNull: true })
  declare scheduled_delivery_at: Date | null;

  @Column({
    type: DataType.ENUM(...Object.values(OrderType)),
    allowNull: false,
  })
  declare order_type: OrderType;
  @Column({
    type: DataType.ENUM(...Object.values(OrderStatus)),
    allowNull: false,
    defaultValue: OrderStatus.PENDING,
  })
  declare status: OrderStatus;
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false, defaultValue: 0 })
  declare discount_amount: string;
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false, defaultValue: 0 })
  declare security_deposit_total: string;
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare total_amount: string;
  declare created_at: Date;
  declare updated_at: Date;
}

