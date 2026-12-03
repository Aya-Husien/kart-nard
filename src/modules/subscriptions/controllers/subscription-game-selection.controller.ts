
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import '../../auth/session.types.js';

import { ApiResponseDto } from '../../../common/dto/api-response.dto.js';
import { CustomerSubscriptionsGuard } from '../guards/subscription-role.guard.js';
import { SubscriptionGameSelectionService } from '../services/subscription-game-selection.service.js';
import {
  FinalizeSubscriptionSelectionsDto,
  UpdateSubscriptionWeekSelectionDto,
} from '../dto/save-subscription-selections.dto.js';
import { SubscriptionGameCatalogDto } from '../dto/subscription-game-catalog.dto.js';

@ApiTags('Subscription Game Selection')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(CustomerSubscriptionsGuard)
@Controller('subscriptions')
export class SubscriptionGameSelectionController {
  constructor(
    private readonly selections: SubscriptionGameSelectionService,
  ) {}

  @Get('games/catalog')
  @ApiOperation({
    summary: 'Get game catalog grouped by tier',
    description:
      'Returns all active games grouped into A, B and C, with the primary image only. The catalog is independent of subscriptions and subscription types.',
  })
  @ApiOkResponse({
    type: SubscriptionGameCatalogDto,
    description: 'Game catalog grouped by tier',
  })
  getCatalog(@Req() request: Request) {
    const customerId = request.session?.userId;

    if (!customerId) {
      throw new UnauthorizedException();
    }

    return this.selections.getCatalog();
  }

  @Get(':id/selections')
  @ApiOperation({
    summary: 'Get saved subscription game selections',
    description:
      'Returns the saved games and delivery state for each of the four weeks.',
  })
  @ApiOkResponse({ description: 'Saved weekly selections' })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  getSavedSelections(
    @Req() request: Request,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const customerId = request.session?.userId;

    if (!customerId) {
      throw new UnauthorizedException();
    }

    return this.selections.getSavedSelections(id, customerId);
  }

  @Post(':id/selections')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Finalize four weekly game selections',
    description:
      'Creates the four weekly rental orders atomically and activates the approved subscription.',
  })
  @ApiOkResponse({
    description: 'Selections finalized and four orders created',
  })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  finalize(
    @Req() request: Request,
    @Param('id', ParseIntPipe) id: number,
    @Body() dto: FinalizeSubscriptionSelectionsDto,
  ) {
    const customerId = request.session?.userId;

    if (!customerId) {
      throw new UnauthorizedException();
    }

    return this.selections.finalize(id, customerId, dto);
  }

  @Patch(':id/weeks/:week/selections')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Update one weekly game selection',
    description:
      'Allowed until 24 hours before the scheduled delivery, provided neither the order nor any item has entered DELIVERING.',
  })
  @ApiOkResponse({ description: 'Weekly selection updated' })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  updateWeek(
    @Req() request: Request,
    @Param('id', ParseIntPipe) id: number,
    @Param('week', ParseIntPipe) week: number,
    @Body() dto: UpdateSubscriptionWeekSelectionDto,
  ) {
    const customerId = request.session?.userId;

    if (!customerId) {
      throw new UnauthorizedException();
    }

    return this.selections.updateWeek(id, week, customerId, dto);
  }
}
