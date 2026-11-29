import { Column, DataType, Model, Table } from 'sequelize-typescript';
import { MEDIA_TYPES, type MediaOwnerType, type MediaType } from './media.constants.js';

@Table({ tableName: 'media', underscored: true, timestamps: true, updatedAt: false })
export class Media extends Model {
    
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number;

  @Column({ type: DataType.STRING(50), allowNull: false })
  declare owner_type: MediaOwnerType;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare owner_id: number;

  @Column({ type: DataType.TEXT, allowNull: false })
  declare media_url: string;

  @Column({ type: DataType.ENUM(...MEDIA_TYPES), allowNull: false })
  declare media_type: MediaType;

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare is_primary: boolean;

  declare createdAt: Date;
}