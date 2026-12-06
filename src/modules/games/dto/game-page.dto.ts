import { ApiProperty } from '@nestjs/swagger';
import { GameListItemDto } from './game-list-item.dto.js';

export class GamePageDto {
  @ApiProperty({
    type: () => GameListItemDto,
    isArray: true,
    description: 'Newest first',
  })
  items!: GameListItemDto[];

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Pass as ?cursor= to get the next page; null on the last page',
  })
  next_cursor!: string | null;

  @ApiProperty()
  has_more!: boolean;

  @ApiProperty({
    type: Number,
    description: 'Number of games matching the filters across all pages (ignores cursor)',
  })
  total!: number;
}
