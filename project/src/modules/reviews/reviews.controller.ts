import { Body, Controller, Delete, Param, ParseIntPipe, Patch, Req, UseGuards } from '@nestjs/common';
import { ApiBody, ApiCookieAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags, ApiBadRequestResponse,
  ApiForbiddenResponse, ApiNotFoundResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import { CustomerInteractionsGuard } from '../game-interactions/guards/interaction-role.guard.js';
import { sessionUserId } from '../game-interactions/interaction-policy.js';
import { UpdateReviewDto } from './dto/update-review.dto.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('Reviews')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Valid session required' })
@ApiForbiddenResponse({ description: 'Customer access required' })
@ApiNotFoundResponse({ description: 'Review not found or not owned by current user' })
@ApiBadRequestResponse({ description: 'Invalid input' })
@ApiParam({ name: 'id', type: Number, example: 1 })
@UseGuards(CustomerInteractionsGuard)
@Controller('reviews')
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Patch(':id')
  @ApiOperation({ summary: 'Update my review', description: 'At least one field. Null comment clears it. Omitted fields are unchanged.' })
  @ApiBody({ type: UpdateReviewDto, examples: {
    both: { summary: 'Update rating and comment', value: { rating: 5, comment: 'Excellent!' } },
    rating: { summary: 'Update rating only', value: { rating: 3 } },
    clear: { summary: 'Remove comment', value: { comment: null } },
  } })
  @ApiOkResponse({ description: 'Review updated' })
  update(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Body() dto: UpdateReviewDto) {
    return this.reviews.update(sessionUserId(req), id, dto);
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Delete my review' })
  @ApiOkResponse({ description: 'Review deleted' })
  remove(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.reviews.remove(sessionUserId(req), id);
  }
}
