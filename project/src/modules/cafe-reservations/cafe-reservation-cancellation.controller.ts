import {
  Controller,
  Get,
  Patch,
  Param,
  Req,
  UseGuards,
} from '@nestjs/common';
import { ApiExtraModels, ApiOkResponse, ApiOperation, ApiTags, getSchemaPath } from '@nestjs/swagger';
import type { Request } from 'express';

import '../auth/session.types.js';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { CafeReservationsService } from './cafe-reservations.service.js';
import { MyCafeReservationDto } from './dto/my-cafe-reservation.dto.js';

// Import these guards from the file where you currently define them.
import { CustomerSubscriptionsGuard,AdminSubscriptionsGuard } from '../subscriptions/guards/subscription-role.guard.js';
@ApiTags('cafe-reservations')
@ApiExtraModels(MyCafeReservationDto)
@Controller('cafe-reservations')
export class CafeReservationCancellationController {
  constructor(
    private readonly reservations: CafeReservationsService,
  ) {}

  // Declared before any ':reservationId' route so 'me' is never read as an id.
  @Get('me')
  @UseGuards(CustomerSubscriptionsGuard)
  @ApiOperation({
    summary: 'List my cafe game reservations',
    description:
      'Returns the signed-in customer’s cafe game reservations (all statuses), latest booking date/time first, at most 100. ' +
      'date, start_time and end_time are in cafe local time (Asia/Damascus). The array is in data.items.',
  })
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 200 },
        message: { type: 'string', example: 'Request successful' },
        data: {
          type: 'object',
          nullable: true,
          properties: { items: { type: 'array', items: { $ref: getSchemaPath(MyCafeReservationDto) } } },
        },
      },
    },
  })
  findMine(@Req() req: Request) {
    return this.reservations.findMine(req.session.userId!);
  }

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