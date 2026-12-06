import { Controller, Delete, Param, ParseIntPipe, UseGuards } from '@nestjs/common';
import { ApiCookieAuth, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
  ApiForbiddenResponse, ApiNotFoundResponse, ApiUnauthorizedResponse, ApiBadRequestResponse } from '@nestjs/swagger';
import { AdminInteractionsGuard } from '../game-interactions/guards/interaction-role.guard.js';
import { ReviewsService } from './reviews.service.js';

@ApiTags('Admin Reviews')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Valid session required' })
@ApiForbiddenResponse({ description: 'Admin access required' })
@ApiNotFoundResponse({ description: 'Review not found' })
@ApiBadRequestResponse({ description: 'Invalid review ID' })
@UseGuards(AdminInteractionsGuard)
@Controller('admin/reviews')
export class AdminReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Delete(':id')
  @ApiOperation({ summary: 'Delete an inappropriate review' })
  @ApiParam({ name: 'id', type: Number, example: 1 })
  @ApiOkResponse({ description: 'Review deleted' })
  remove(@Param('id', ParseIntPipe) id: number) {
    return this.reviews.adminRemove(id);
  }
}
