import {
  Controller,
  HttpCode,
  Get,
  Query,
  HttpStatus,
  Param,
  ParseIntPipe,
  Patch,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import type { Request } from 'express';
import '../../auth/session.types.js';
import { ApiResponseDto } from '../../../common/dto/api-response.dto.js';
import { SubscriptionCancellationService } from '../services/subscription-cancellation.service.js';
import { AdminSubscriptionsGuard } from '../guards/subscription-role.guard.js';
import { CancelSubscriptionResponseDto } from '../dto/cancel-subscription-response.dto.js';
import { SubscriptionApprovalService } from '../services/subscription-approval.service.js';
import { SubscriptionApprovedDto } from '../dto/subscription-approved.dto.js';
import { SubscriptionQueryService } from '../services/subscription-query.service.js';
import { AdminSubscriptionQueryDto } from '../dto/admin-subscription-query.dto.js';
import { SubscriptionRejectionService } from '../services/subscription-rejection.service.js';
import { SubscriptionRejectedDto } from '../dto/subscription-rejected.dto.js';
import { SubscriptionRefundService } from '../services/subscription-refund.service.js';
import { SubscriptionRefundCompletedDto } from '../dto/subscription-refund-completed.dto.js';


@ApiTags('Admin Subscriptions')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(AdminSubscriptionsGuard)
@Controller('admin/subscriptions')
export class AdminSubscriptionsController {
  constructor(
    private readonly cancellations: SubscriptionCancellationService,
    private readonly approvals: SubscriptionApprovalService,
    private readonly queries: SubscriptionQueryService,
    private readonly rejections: SubscriptionRejectionService,
    private readonly refunds: SubscriptionRefundService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'List all subscription requests with their statuses',
    description: 'Cursor-paginated admin listing. Optionally filter by any subscription status.',
  })
  @ApiOkResponse({ type: ApiResponseDto })
  list(@Query() query: AdminSubscriptionQueryDto) {
    return this.queries.listForAdmin(query);
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Get one subscription with its four weekly game selections',
    description:
      'Returns the same fields as the list plus weeks: for each of the 4 weeks the order id/status, scheduled delivery and the selected games. Weeks that were not selected yet come back with empty games.',
  })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  getOne(@Param('id', ParseIntPipe) subscriptionId: number) {
    return this.queries.getForAdmin(subscriptionId);
  }

  @Patch(':id/approve')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Approve a pending subscription',
    description:
      'Confirms that the admin has received the subscription payment outside the system, validates the package and customer/cafe eligibility, and opens the 72-hour game-selection window.',
  })
  @ApiExtraModels(SubscriptionApprovedDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 200 },
        message: { type: 'string', example: 'Request successful' },
        data: { $ref: getSchemaPath(SubscriptionApprovedDto) },
      },
      required: ['success', 'statusCode', 'message', 'data'],
    },
  })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  @ApiBadRequestResponse({ type: ApiResponseDto })
  approve(
    @Req() request: Request,
    @Param('id', ParseIntPipe) subscriptionId: number,
  ) {
    const adminId = request.session?.userId;
    if (!adminId) throw new UnauthorizedException();

    return this.approvals.approve(subscriptionId, adminId);
  }

  @Patch(':id/reject')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Reject a pending subscription request',
    description:
      'Rejects a PENDING subscription request. Rejection is only allowed before approval; the admin is recorded in handled_by.',
  })
  @ApiExtraModels(SubscriptionRejectedDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 200 },
        message: { type: 'string', example: 'Request successful' },
        data: { $ref: getSchemaPath(SubscriptionRejectedDto) },
      },
      required: ['success', 'statusCode', 'message', 'data'],
    },
  })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  reject(
    @Req() request: Request,
    @Param('id', ParseIntPipe) subscriptionId: number,
  ) {
    const adminId = request.session?.userId;
    if (!adminId) throw new UnauthorizedException();

    return this.rejections.reject(subscriptionId, adminId);
  }

  @Patch(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a subscription as admin',
    description:
      'Admin cancellation is subject to the delivery lock policy. When allowed before the first dispatch/delivery, the cancellation policy calculates the full refund.',
  })
  @ApiExtraModels(CancelSubscriptionResponseDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 200 },
        message: { type: 'string', example: 'Request successful' },
        data: { $ref: getSchemaPath(CancelSubscriptionResponseDto) },
      },
      required: ['success', 'statusCode', 'message', 'data'],
    },
  })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  cancel(
    @Req() request: Request,
    @Param('id', ParseIntPipe) subscriptionId: number,
  ): Promise<CancelSubscriptionResponseDto> {
    const adminId = request.session?.userId;
    if (!adminId) throw new UnauthorizedException();

    return this.cancellations.cancelByAdmin(subscriptionId, adminId);
  }

  @Patch(':id/refund')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Mark a pending subscription refund as completed',
    description:
      'Confirms the admin has paid the refund outside the system. Only allowed while refund_status is PENDING; sets it to COMPLETED and records refunded_at.',
  })
  @ApiExtraModels(SubscriptionRefundCompletedDto)
  @ApiOkResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 200 },
        message: { type: 'string', example: 'Request successful' },
        data: { $ref: getSchemaPath(SubscriptionRefundCompletedDto) },
      },
      required: ['success', 'statusCode', 'message', 'data'],
    },
  })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  completeRefund(@Param('id', ParseIntPipe) subscriptionId: number) {
    return this.refunds.completeRefund(subscriptionId);
  }
}
