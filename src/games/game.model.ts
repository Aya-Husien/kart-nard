import { Column, DataType, Model, Table ,DeletedAt} from 'sequelize-typescript';

export const GAME_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export const GAME_LEVELS = ['EASY', 'MEDIUM', 'HARD'] as const;
export type GameStatus = (typeof GAME_STATUSES)[number];
export type GameLevel = (typeof GAME_LEVELS)[number];
export const GAME_TIERS = ['A', 'B', 'C'] as const;
export type GameTier = (typeof GAME_TIERS)[number];

@Table({ tableName: 'games', underscored: true, timestamps: true, paranoid: true, deletedAt: 'deleted_at' })
export class Game extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @Column({ type: DataType.STRING(200), allowNull: false })
  declare name: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare description: string;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare category_id: number;

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare purchase_price: string;

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare rental_price_per_day: string;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare stock_quantity: number;

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare rented_quantity: number;

  @Column({ type: DataType.ENUM(...GAME_STATUSES), allowNull: false, defaultValue: 'ACTIVE' })
  declare status: GameStatus;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare min_age: number;

  @Column({ type: DataType.ENUM(...GAME_LEVELS), allowNull: false })
  declare level_game: GameLevel;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare min_players: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare max_players: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare play_duration_minutes: number;

  @Column({ type: DataType.ENUM(...GAME_TIERS), allowNull: false })
  declare subscription_tier: GameTier;

  declare createdAt: Date;
  declare updatedAt: Date;
 @DeletedAt
@Column({
  field: 'deleted_at',
  type: DataType.DATE,
})
declare deletedAt: Date | null;
}