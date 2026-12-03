import {
  BadRequestException, Body, Controller, Delete, Param, Patch, Post,
  UploadedFiles, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { memoryStorage } from 'multer';
import { ApiBearerAuth, ApiBody, ApiConsumes, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags, ApiParam } from '@nestjs/swagger';
import type { Express } from 'express';
import { AdminGamesService } from '../services/admin-games.service.js';
import { AdminCreateGameDto } from '../dto/admin-create-game.dto.js';
import { AdminUpdateGameDto } from '../dto/admin-update-game.dto.js';
import { AdminGameResponseDto } from '../dto/admin-game-response.dto.js';
// Adjust only this import filename if your guard file has a different name; class is the existing AdminOrdersGuard.
import { AdminOrdersGuard } from '../../modules/orders/guards/order-role.guard.js'
import { AddGameMediaDto } from '../dto/add-game-media.dto.js';

@ApiTags('Admin - Games')
@ApiBearerAuth()
@Controller('admin/games')
//@UseGuards(AdminOrdersGuard)
export class AdminGamesController {
  constructor(private readonly adminGames: AdminGamesService) { }

  @Post()
  @UseInterceptors(FilesInterceptor('files', 20, {
    storage: memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 20 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Create a game; files[] must contain a primary image at primary_index' })
  @ApiCreatedResponse({ type: AdminGameResponseDto })
  @ApiBody({
    schema: {
      type: 'object', required: ['name', 'description', 'category_id', 'purchase_price', 'rental_price_per_day', 'stock_quantity', 'min_age', 'level_game', 'min_players', 'max_players', 'play_duration_minutes', 'subscription_tier', 'primary_index', 'files'], properties: {
        name: { type: 'string' }, description: { type: 'string' }, category_id: { type: 'integer' },
        purchase_price: { type: 'string' }, rental_price_per_day: { type: 'string' }, stock_quantity: { type: 'integer' },
        status: { type: 'string', enum: ['ACTIVE', 'INACTIVE'] }, min_age: { type: 'integer' }, level_game: { type: 'string', enum: ['EASY', 'MEDIUM', 'HARD'] },
        min_players: { type: 'integer' }, max_players: { type: 'integer' }, play_duration_minutes: { type: 'integer' },
        subscription_tier: { type: 'string', enum: ['A', 'B', 'C'] }, primary_index: { type: 'integer', minimum: 0 },
        files: { type: 'array', items: { type: 'string', format: 'binary' } },
      }
    }
  })
  create(@Body() dto: AdminCreateGameDto, @UploadedFiles() files: Express.Multer.File[]) {
    if (!files?.length) throw new BadRequestException('At least one image and a primary image are required');
    return this.adminGames.create(dto, files);
  }

  @Patch(':id')
  @ApiOperation({ summary: 'Update game fields; rented_quantity cannot be changed here' })
  @ApiOkResponse({ type: AdminGameResponseDto })
  update(@Param('id', ParseIdPipe) id: number, @Body() dto: AdminUpdateGameDto) {
    return this.adminGames.update(id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Soft-delete game; blocked while rental/order work is pending' })
  remove(@Param('id', ParseIdPipe) id: number) { return this.adminGames.remove(id); }


  @Post(':id/media')
  @UseInterceptors(
    FilesInterceptor('files', 20, {
      storage: memoryStorage(),
      limits: {
        fileSize: 50 * 1024 * 1024,
        files: 20,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiParam({
    name: 'id',
    type: Number,
    description: 'Game ID',
  })
  @ApiOperation({
    summary: 'Attach media to a game and optionally set a new primary image',
  })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['files'],
      properties: {
        files: {
          type: 'array',
          items: {
            type: 'string',
            format: 'binary',
          },
        },
        primary_index: {
          type: 'integer',
          minimum: 0,
          nullable: true,
          description:
            'Index of the uploaded image to become primary. Omit to keep the current primary image.',
        },
      },
    },
  })
  addMedia(
    @Param('id', ParseIdPipe) id: number,
    @Body() dto: AddGameMediaDto,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return this.adminGames.addMedia(
      id,
      files ?? [],
      dto,
    );
  }


  @Delete(':id/media/:mediaId')
  @ApiOperation({ summary: 'Remove a game media item; replace primary with the next image when available' })
  removeMedia(@Param('id', ParseIdPipe) id: number, @Param('mediaId', ParseIdPipe) mediaId: number) {
    return this.adminGames.removeMedia(id, mediaId);
  }

  @Post(':id/restore')
  @ApiOperation({ summary: 'Restore a soft-deleted game as INACTIVE' })
  restore(@Param('id', ParseIdPipe) id: number) { return this.adminGames.restore(id); }
}
