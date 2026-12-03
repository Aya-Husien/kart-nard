import {
  Controller,
  HttpCode,
  Get,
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
import { CustomerSubscriptionsGuard } from '../guards/subscription-role.guard.js';
import { CancelSubscriptionResponseDto } from '../dto/cancel-subscription-response.dto.js';
import { SubscriptionQueryService } from '../services/subscription-query.service.js';

@ApiTags('Subscriptions')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(CustomerSubscriptionsGuard)
@Controller('subscriptions')
export class SubscriptionsController {
  constructor(
    private readonly cancellations: SubscriptionCancellationService,
    private readonly queries: SubscriptionQueryService,
  ) {}

  @Get('me')
  @ApiOperation({
    summary: 'Get my subscription information and statuses',
    description: 'Returns the authenticated customer’s latest 50 subscriptions, including package, cafe, lifecycle and refund information.',
  })
  @ApiOkResponse({ type: ApiResponseDto })
  getMine(@Req() request: Request) {
    const customerId = request.session?.userId;
    if (!customerId) throw new UnauthorizedException();
    return this.queries.getMine(customerId);
  }

  @Patch(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel my subscription',
    description:
      'Applies the subscription cancellation policy and calculates the refund. A refund marked PENDING must be completed and confirmed by an admin outside the payment system.',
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
    const customerId = request.session?.userId;
    if (!customerId) throw new UnauthorizedException();

    return this.cancellations.cancelByCustomer(subscriptionId, customerId);
  }
}
