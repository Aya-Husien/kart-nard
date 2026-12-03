import { ApiProperty } from '@nestjs/swagger';
import { PACKAGE_KINDS, type Package, type PackageKind } from '../package.model.js';

export class PackageDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  name!: string;

  @ApiProperty({ enum: PACKAGE_KINDS })
  kind!: PackageKind;

  @ApiProperty({ description: 'Exactly this many games in every weekly set' })
  games_per_week!: number;

  @ApiProperty({ description: 'At most this many tier-C games per weekly set; A/B are always allowed' })
  max_c_games!: number;

  @ApiProperty({ example: '35.00', description: 'Price of one subscription period (4 deliveries)' })
  monthly_price!: string;

  static of(p: Package): PackageDto {
    return {
      id: p.id,
      name: p.name,
      kind: p.kind,
      games_per_week: p.games_per_week,
      max_c_games: p.max_c_games,
      monthly_price: p.monthly_price,
    };
  }
}
