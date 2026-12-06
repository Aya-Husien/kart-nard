import { Controller, Delete, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
  ApiUnauthorizedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiBadRequestResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { PaginationDto } from '../game-interactions/dto/pagination.dto.js';
import { CustomerInteractionsGuard } from '../game-interactions/guards/interaction-role.guard.js';
import { sessionUserId } from '../game-interactions/interaction-policy.js';
import { FavoritesService } from './favorites.service.js';

@ApiTags('Favorites')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Valid session required' })
@ApiForbiddenResponse({ description: 'Customer access required' })
@ApiBadRequestResponse({ description: 'Invalid ID or pagination' })
@UseGuards(CustomerInteractionsGuard)
@Controller('favorites')
export class FavoritesController {
  constructor(private readonly favorites: FavoritesService) {}

  @Post(':gameId')
  @ApiOperation({ summary: 'Add a game to my favorites', description: 'Idempotent. No request body. Game must be active.' })
  @ApiParam({ name: 'gameId', type: Number, example: 30 })
  @ApiCreatedResponse({ description: 'Favorite state is true' })
  @ApiNotFoundResponse({ description: 'Active game not found' })
  add(@Req() req: Request, @Param('gameId', ParseIntPipe) gameId: number) {
    return this.favorites.add(sessionUserId(req), gameId);
  }

  @Delete(':gameId')
  @ApiOperation({ summary: 'Remove a game from my favorites', description: 'Idempotent. No request body.' })
  @ApiParam({ name: 'gameId', type: Number, example: 30 })
  @ApiOkResponse({ description: 'Favorite state is false' })
  remove(@Req() req: Request, @Param('gameId', ParseIntPipe) gameId: number) {
    return this.favorites.remove(sessionUserId(req), gameId);
  }

  @Get()
  @ApiOperation({ summary: 'List my favorite games' })
  @ApiOkResponse({ description: 'Paginated favorite games' })
  findAll(@Req() req: Request, @Query() query: PaginationDto) {
    return this.favorites.findAll(sessionUserId(req), query);
  }
}
