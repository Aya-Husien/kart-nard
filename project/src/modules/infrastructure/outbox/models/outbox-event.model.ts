import {
  AutoIncrement,
  Column,
  DataType,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

@Table({
  tableName: 'outbox_events',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class OutboxEvent extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.BIGINT)
  declare id: string;

  @Column({
    type: DataType.STRING(100),
    allowNull: false,
  })
  declare event_type: string;

  @Column({
    type: DataType.STRING(100),
    allowNull: false,
  })
  declare aggregate_type: string;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
  })
  declare aggregate_id: number;

  @Column({
    type: DataType.JSONB,
    allowNull: false,
  })
  declare payload: Record<string, unknown>;

  @Column({
    type: DataType.DATE,
    allowNull: false,
    defaultValue: DataType.NOW,
  })
  declare available_at: Date;

  @Column({
    type: DataType.DATE,
    allowNull: true,
  })
  declare published_at: Date | null;

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: 0,
  })
  declare attempts: number;

  @Column({
    type: DataType.DATE,
    allowNull: true,
  })
  declare locked_at: Date | null;

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  declare last_error: string | null;

  declare created_at: Date;
  declare updated_at: Date;
}