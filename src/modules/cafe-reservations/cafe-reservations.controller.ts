import { Body, Controller, Get, Param, Post, Query, UseGuards,Req, UnauthorizedException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { CafeAvailabilityQueryDto } from './dto/cafe-availability-query.dto.js';
import { CreateCafeGameReservationDto } from './dto/create-cafe-game-reservation.dto.js';
import { CafeAvailabilityService } from './cafe-availability.service.js';
import { CafeReservationsService } from './cafe-reservations.service.js';
import type { Request } from 'express';
import { SessionGuard } from '../auth/guards/session.guard.js';
import { CustomerSubscriptionsGuard } from '../subscriptions/guards/subscription-role.guard.js';

@ApiTags('cafe-reservations')
@UseGuards(CustomerSubscriptionsGuard)
@Controller('cafes/:cafeId/games/:gameId')
export class CafeReservationsController {
  constructor(
    private readonly availability: CafeAvailabilityService,
    private readonly reservations: CafeReservationsService,
  ) {}

  @Get('availability')
  @ApiOperation({ summary: 'Get available booking start times for a cafe game on a date' })
  @ApiOkResponse()
  getAvailability(
    @Param('cafeId', ParseIdPipe) cafeId: number,
    @Param('gameId', ParseIdPipe) gameId: number,
    @Query() query: CafeAvailabilityQueryDto,
  ) {
    return this.availability.getAvailability(cafeId, gameId, query.date);
  }

  @Post('reservations')
@ApiOperation({
  summary: 'Create and immediately confirm a cafe game reservation',
})
create(
  @Param('cafeId', ParseIdPipe) cafeId: number,
  @Param('gameId', ParseIdPipe) gameId: number,
  @Body() dto: CreateCafeGameReservationDto,
  @Req() request: Request,
) {
  const userId = request.session.userId;

  if (!userId) {
    throw new UnauthorizedException();
  }

  return this.reservations.create(
    cafeId,
    gameId,
    userId,
    dto,
  );
}
}
