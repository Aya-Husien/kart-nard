import {
  Controller,
  Patch,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';

import '../auth/session.types.js';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { CafeReservationsService } from './cafe-reservations.service.js';

// Import these guards from the file where you currently define them.
import { CustomerSubscriptionsGuard,AdminSubscriptionsGuard } from '../subscriptions/guards/subscription-role.guard.js';
@ApiTags('cafe-reservations')
@Controller('cafe-reservations')
export class CafeReservationCancellationController {
  constructor(
    private readonly reservations: CafeReservationsService,
  ) {}

  @Patch(':reservationId/cancel')
  @UseGuards(CustomerSubscriptionsGuard )
  @ApiOperation({ summary: 'Cancel own cafe game reservation' })
  cancelByUser(
    @Param('reservationId', ParseIdPipe) reservationId: number,
    @Req() req: Request,
  ) {
    return this.reservations.cancelByUser(
      reservationId,
      req.session.userId!,
    );
  }
}

@ApiTags('admin-cafe-reservations')
@Controller('admin/cafe-reservations')
export class AdminCafeReservationCancellationController {
  constructor(
    private readonly reservations: CafeReservationsService,
  ) {}

  @Patch(':reservationId/cancel')
  @UseGuards(AdminSubscriptionsGuard)
  @ApiOperation({ summary: 'Cancel a cafe game reservation as admin' })
  cancelByAdmin(
    @Param('reservationId', ParseIdPipe) reservationId: number,
    @Req() req: Request,
  ) {
    return this.reservations.cancelByAdmin(
      reservationId,
      req.session.userId!,
    );
  }
}