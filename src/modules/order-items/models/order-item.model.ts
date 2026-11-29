import { Table, Column, DataType, Model } from 'sequelize-typescript';
import { OrderType } from '../../orders/enums/order-type.enum.js';
import { OrderItemStatus } from '../enums/order-item-status.enum.js';

@Table({ tableName: 'order_items', timestamps: false })
export class OrderItem extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare order_id: number;
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare game_id: number;
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare quantity: number;
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare unit_price: string;
  @Column({
    type: DataType.ENUM(...Object.values(OrderType)),
    allowNull: false,
  })
  declare item_type: OrderType;
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare rental_duration: number | null;
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare subtotal: string;
  @Column({
    type: DataType.ENUM(...Object.values(OrderItemStatus)),
    allowNull: false,
    defaultValue: OrderItemStatus.PENDING,
  })
  declare status: OrderItemStatus;
}
