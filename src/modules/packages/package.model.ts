import { Column, DataType, Model, Table } from 'sequelize-typescript';

export const PACKAGE_KINDS = ['B2C', 'B2B'] as const;
export const PACKAGE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type PackageKind = (typeof PACKAGE_KINDS)[number];
export type PackageStatus = (typeof PACKAGE_STATUSES)[number];

@Table({ tableName: 'packages', underscored: true, timestamps: true })
export class Package extends Model {
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare name: string;

  @Column({ type: DataType.ENUM(...PACKAGE_KINDS), allowNull: false })
  declare kind: PackageKind;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare games_per_week: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare max_c_games: number;

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: false })
  declare monthly_price: string;

  @Column({ type: DataType.ENUM(...PACKAGE_STATUSES), allowNull: false, defaultValue: 'ACTIVE' })
  declare status: PackageStatus;

  declare createdAt: Date;
  declare updatedAt: Date;
}
