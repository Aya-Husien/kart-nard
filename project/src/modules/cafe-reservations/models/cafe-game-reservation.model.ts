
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

import { CafeGame } from '../../cafe/cafe-game.model.js';
import { User } from '../../users/models/user.model.js';
import type { CafeReservationStatus } from '../cafe-reservation.constants.js';
import { OutboxEvent } from '../../infrastructure/outbox/models/outbox-event.model.js';

@Table({
  tableName: 'cafe_game_reservations',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class CafeGameReservation extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: number;

  @ForeignKey(() => User)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare user_id: number | null;

  @BelongsTo(() => User)
  declare user: User;

  @ForeignKey(() => User)
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare cancelled_by: number | null;

  @BelongsTo(() => User, 'cancelled_by')
  declare cancelledBy: User | null;

  @ForeignKey(() => CafeGame)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare cafe_game_id: number;

  @BelongsTo(() => CafeGame)
  declare cafeGame: CafeGame;

  @Column({ type: DataType.STRING(150), allowNull: false })
  declare customer_name: string;

  @Column({ type: DataType.STRING(32), allowNull: false })
  declare customer_phone: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare players_count: number;

  @Column({ type: DataType.DATE, allowNull: false })
  declare starts_at: Date;

  @Column({ type: DataType.DATE, allowNull: false })
  declare ends_at: Date;

  @Column({
    type: DataType.ENUM('CONFIRMED', 'CANCELLED', 'COMPLETED'),
    allowNull: false,
    defaultValue: 'CONFIRMED',
  })
  declare status: CafeReservationStatus;

  @Column({ type: DataType.DATE, allowNull: true })
  declare cancelled_at: Date | null;

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare cancellation_actor_type: 'USER' | 'ADMIN' | null;

  declare created_at: Date;
  declare updated_at: Date;
}
