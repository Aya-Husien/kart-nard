import { Body, Controller, Get, Param, ParseIntPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
  ApiBadRequestResponse, ApiNotFoundResponse, ApiUnauthorizedResponse, ApiForbiddenResponse, ApiConflictResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { PaginationDto } from '../game-interactions/dto/pagination.dto.js';
import { CustomerInteractionsGuard } from '../game-interactions/guards/interaction-role.guard.js';
import { sessionUserId } from '../game-interactions/interaction-policy.js';
import { CreateReviewDto } from './dto/create-review.dto.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('Reviews')
@ApiParam({ name: 'gameId', type: Number, example: 30 })
@ApiNotFoundResponse({ description: 'Active game not found' })
@ApiBadRequestResponse({ description: 'Invalid input' })
@Controller('games/:gameId/reviews')
export class GameReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get()
  @ApiOperation({ summary: 'List reviews of a game (public)' })
  @ApiOkResponse({ description: 'Paginated reviews, average_rating and reviews_count' })
  findAll(@Param('gameId', ParseIntPipe) gameId: number, @Query() query: PaginationDto) {
    return this.reviews.findByGame(gameId, query);
  }

  @Post()
  @UseGuards(CustomerInteractionsGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Review a game after a completed rental or purchase' })
  @ApiUnauthorizedResponse({ description: 'Valid session required' })
  @ApiForbiddenResponse({ description: 'Customer access and completed rental or purchase required' })
  @ApiConflictResponse({ description: 'One review per user and game' })
  @ApiCreatedResponse({ description: 'Review created' })
  @ApiBody({ type: CreateReviewDto, examples: {
    full: { summary: 'Rating and comment', value: { rating: 4, comment: 'Very enjoyable game!' } },
    ratingOnly: { summary: 'Rating only', value: { rating: 5 } },
    invalid: { summary: 'Invalid rating (400)', value: { rating: 6 } },
  } })
  create(@Req() req: Request, @Param('gameId', ParseIntPipe) gameId: number, @Body() dto: CreateReviewDto) {
    return this.reviews.create(sessionUserId(req), gameId, dto);
  }
}
