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
import type { CafeStatus } from './cafes.constants.js';
import { User } from '../users/models/user.model.js';

@Table({
  tableName: 'cafes',
  timestamps: true,
  createdAt: 'created_at',
  updatedAt: 'updated_at',
})
export class Cafe extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: number;

  @Column({ type: DataType.STRING(150), allowNull: false })
  declare name: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare description: string;

  // Postgres TIME comes back as 'HH:MM:SS'; the mapper trims it to 'HH:mm' for the API.
  @Column({ type: DataType.TIME, allowNull: false })
  declare opens_at: string;

  @Column({ type: DataType.TIME, allowNull: false })
  declare closes_at: string;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare address: string;

  @Column({ type: DataType.STRING(32), allowNull: false })
  declare phone: string;

  @Column({
    type: DataType.ENUM('ACTIVE', 'INACTIVE'),
    allowNull: false,
    defaultValue: 'ACTIVE',
  })
  declare status: CafeStatus;

  @ForeignKey(() => User)
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare user_id: number | null;

  @BelongsTo(() => User)
  declare owner: User | null;

  declare created_at: Date;
  declare updated_at: Date;
}
