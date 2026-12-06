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

@ApiTags('Cafe Subscriptions')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@ApiConflictResponse({ type: ApiResponseDto })
@UseGuards(CustomerSubscriptionsGuard)
@Controller('cafes/me/subscription')
export class CafeSubscriptionController {
  constructor(private readonly creation: SubscriptionCreationService) {}

  @Post()
  @ApiOperation({
    summary: 'Create a B2B subscription request for my approved cafe',
    description: 'Requires an active cafe owned by the signed-in customer and an active B2B package.',
  })
  @ApiConflictResponse({
    type: ApiResponseDto,
    description:
      'code: CAFE_NOT_REGISTERED (no approved cafe owned by this user), CAFE_INACTIVE (the cafe is not ACTIVE), ' +
      'or ACTIVE_SUBSCRIPTION_EXISTS. A wrong or inactive package is 400 INVALID_PACKAGE.',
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
  createForCafeOwner(@Req() request: Request, @Body() dto: CreateSubscriptionDto) {
    const userId = request.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return this.creation.createForCafeOwner(userId, dto.package_id);
  }
}
