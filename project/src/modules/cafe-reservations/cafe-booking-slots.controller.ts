import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { AdminCafeBookingSlotsGuard } from './guards/admin-cafe-booking-slots.guard.js';
import { CafeBookingSlotsService } from './cafe-booking-slots.service.js';
import { UpdateCafeBookingSlotsDto } from './dto/update-cafe-booking-slots.dto.js';

@ApiTags('admin-cafe-booking-slots')
@Controller('admin/cafes/:cafeId/booking-slots')
@UseGuards(AdminCafeBookingSlotsGuard)
@ApiCookieAuth()
export class CafeBookingSlotsController {
  constructor(private readonly service: CafeBookingSlotsService) {}

  @Get()
  @ApiOperation({ summary: 'Get configured booking start times for a cafe (admin only)' })
  @ApiOkResponse()
  list(@Param('cafeId', ParseIdPipe) cafeId: number) {
    return this.service.list(cafeId);
  }

  @Put()
  @ApiOperation({ summary: 'Replace the complete weekly booking start-time list (admin only)' })
  replace(
    @Param('cafeId', ParseIdPipe) cafeId: number,
    @Body() dto: UpdateCafeBookingSlotsDto,
  ) {
    return this.service.replace(cafeId, dto);
  }
}
