import {
  AutoIncrement,
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';
import { Cafe } from '../../cafe/cafe.model.js';

@Table({
  tableName: 'cafe_booking_slots',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class CafeBookingSlot extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: number;

  @ForeignKey(() => Cafe)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare cafe_id: number;

  @BelongsTo(() => Cafe)
  declare cafe: Cafe;

  @Column({ type: DataType.TIME, allowNull: false })
  declare start_time: string;

  declare created_at: Date;
  declare updated_at: Date;
}
