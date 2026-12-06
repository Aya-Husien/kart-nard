import {
  AutoIncrement,
  Column,
  DataType,
  Model,
  PrimaryKey,
  Table,
} from 'sequelize-typescript';

@Table({ tableName: 'cafe_games', timestamps: false })
export class CafeGame extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column(DataType.INTEGER)
  declare id: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare cafe_id: number;

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare game_id: number;
}
