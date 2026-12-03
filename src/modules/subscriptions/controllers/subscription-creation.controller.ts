import {
  Body,
  Controller,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOperation,
  ApiExtraModels,
  getSchemaPath,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import '../../auth/session.types.js';
import { ApiResponseDto } from '../../../common/dto/api-response.dto.js';
import { CreateSubscriptionDto } from '../dto/create-subscription.dto.js';
import { SubscriptionCreatedDto } from '../dto/subscription-created.dto.js';
import { CustomerSubscriptionsGuard } from '../guards/subscription-role.guard.js';
import { SubscriptionCreationService } from '../services/subscription-creation.service.js';

@ApiTags('Subscriptions')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@ApiConflictResponse({ type: ApiResponseDto })
@UseGuards(CustomerSubscriptionsGuard)
@Controller('subscriptions')
export class SubscriptionCreationController {
  constructor(private readonly creation: SubscriptionCreationService) {}

  @Post()
  @ApiOperation({
    summary: 'Create a B2C subscription request',
    description: 'Creates a PENDING request for an active B2C package. Admin approval and payment confirmation are handled separately.',
  })
  @ApiExtraModels(SubscriptionCreatedDto)
  @ApiCreatedResponse({
    schema: {
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        statusCode: { type: 'number', example: 201 },
        message: { type: 'string', example: 'Request successful' },
        data: { $ref: getSchemaPath(SubscriptionCreatedDto) },
      },
      required: ['success', 'statusCode', 'message', 'data'],
    },
  })
  createForCustomer(@Req() request: Request, @Body() dto: CreateSubscriptionDto) {
    const userId = request.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return this.creation.createForCustomer(userId, dto.package_id);
  }
}
