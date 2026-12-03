import {
  Table,
  Column,
  Model,
  DataType,
  ForeignKey,
  BelongsTo,
} from 'sequelize-typescript';
import { Subscription } from './subscription.model.js';
import { Game } from '../../../games/game.model.js';

@Table({
  tableName: 'subscription_week_selections',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class SubscriptionWeekSelection extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @ForeignKey(() => Subscription)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare subscription_id: number;

  @BelongsTo(() => Subscription)
  declare subscription: Subscription;

  @Column({ type: DataType.SMALLINT, allowNull: false })
  declare week_number: number;

  @ForeignKey(() => Game)
  @Column({ type: DataType.INTEGER, allowNull: false })
  declare game_id: number;

  @BelongsTo(() => Game)
  declare game: Game;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 1 })
  declare quantity: number;

  declare created_at: Date;
  declare updated_at: Date;
}
