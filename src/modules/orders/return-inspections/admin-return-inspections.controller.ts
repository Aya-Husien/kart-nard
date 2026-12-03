import { Body, Controller, Param, ParseIntPipe, Post, Req, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ApiBadRequestResponse, ApiBody, ApiConflictResponse, ApiCookieAuth, ApiCreatedResponse, ApiForbiddenResponse, ApiNotFoundResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import type { Request } from 'express';
import '../../auth/session.types.js';
import { ApiResponseDto } from '../../../common/dto/api-response.dto.js';
import { AdminOrdersGuard } from '../guards/order-role.guard.js';
import { CreateReturnInspectionDto } from './return-inspection.dto.js';
import { ReturnCondition } from './return-inspection.policy.js';
import { ReturnInspectionService, type ReturnInspectionResult } from './return-inspection.service.js';

@ApiTags('Admin Return Inspections')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(AdminOrdersGuard)
@Controller('admin/orders/:orderId/items/:itemId/return-inspection')
export class AdminReturnInspectionsController {
  constructor(private readonly inspections: ReturnInspectionService) {}

  @Post()
  @ApiOperation({
    summary: 'Inspect a returned rental and complete the order item',
    description: 'Admin only. All rented copies must be returned and inspected. Records the actual return time and updates inventory atomically. Early return is allowed.',
  })
  @ApiBody({ type: CreateReturnInspectionDto, examples: {
    good: { summary: 'One copy, returned in good condition', value: {
      condition: ReturnCondition.GOOD, good_quantity: 1, damaged_quantity: 0,
    } },
    damaged: { summary: 'Two copies, one damaged', value: {
      condition: ReturnCondition.DAMAGED, good_quantity: 1, damaged_quantity: 1,
      notes: 'One game has a broken board.',
    } },
    missing: { summary: 'One copy, missing parts', value: {
      condition: ReturnCondition.MISSING_PARTS, good_quantity: 0, damaged_quantity: 1,
      notes: 'Two pieces are missing.',
    } },
    unusable: { summary: 'One copy, unusable', value: {
      condition: ReturnCondition.UNUSABLE, good_quantity: 0, damaged_quantity: 1,
      notes: 'Water damage; game cannot be used.',
    } },
  } })
  @ApiCreatedResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  create(
    @Req() req: Request,
    @Param('orderId', ParseIntPipe) orderId: number,
    @Param('itemId', ParseIntPipe) itemId: number,
    @Body() dto: CreateReturnInspectionDto,
  ): Promise<ReturnInspectionResult> {
    const adminId = req.session?.userId;
    if (!adminId) throw new UnauthorizedException();
    return this.inspections.create(orderId, itemId, adminId, dto);
  }
}
