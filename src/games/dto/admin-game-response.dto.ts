import { ApiProperty } from '@nestjs/swagger';
import type { Game } from '../game.model.js';
import { MediaResponseDto } from '../../modules/media/dto/media-response.dto.js';
import type { Media } from '../../modules/media/media.model.js';

export class AdminGameResponseDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty() description!: string;
  @ApiProperty() category_id!: number;
  @ApiProperty() purchase_price!: string;
  @ApiProperty() rental_price_per_day!: string;
  @ApiProperty() stock_quantity!: number;
  @ApiProperty() rented_quantity!: number;
  @ApiProperty() available_quantity!: number;
  @ApiProperty() status!: string;
  @ApiProperty({ type: [MediaResponseDto] }) media!: MediaResponseDto[];

  static from(game: Game, media: Media[]): AdminGameResponseDto {
    return {
      id: game.id, name: game.name, description: game.description, category_id: game.category_id,
      purchase_price: game.purchase_price, rental_price_per_day: game.rental_price_per_day,
      stock_quantity: game.stock_quantity, rented_quantity: game.rented_quantity,
      available_quantity: game.stock_quantity - game.rented_quantity, status: game.status,
      media: media.map(MediaResponseDto.from),
    };
  }
}
