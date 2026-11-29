import { Table, Column, DataType, Model } from 'sequelize-typescript';
import { OrderType } from '../enums/order-type.enum.js';
import { OrderStatus } from '../enums/order-status.enum.js';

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
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare total_amount: string;
  declare created_at: Date;
  declare updated_at: Date;
}
