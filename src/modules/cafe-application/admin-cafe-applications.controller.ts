import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Query,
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
import '../auth/session.types.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { AdminOrdersGuard } from '../orders/guards/order-role.guard.js';
import { CafeApplicationsService } from './cafe-applications.service.js';
import { AdminCafeApplicationQueryDto } from './dto/admin-cafe-application-query.dto.js';
import { RejectCafeApplicationDto } from './dto/reject-cafe-application.dto.js';

@ApiTags('Admin Cafe Applications')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(AdminOrdersGuard)
@Controller('admin/cafe-applications')
export class AdminCafeApplicationsController {
  constructor(private readonly applications: CafeApplicationsService) {}

  @Get()
  @ApiOperation({ summary: 'List cafe applications, newest first (cursor pagination, optional status filter)' })
  @ApiOkResponse({ type: ApiResponseDto })
  list(@Query() query: AdminCafeApplicationQueryDto) {
    return this.applications.listForAdmin(query);
  }

  @Patch(':id/approve')
  @ApiOperation({ summary: 'Approve: creates the cafe owned by the applicant' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  approve(@Req() req: Request, @Param('id', ParseIntPipe) id: number) {
    return this.applications.approve(id, this.adminId(req));
  }

  @Patch(':id/reject')
  @ApiOperation({ summary: 'Reject with a reason shown to the applicant' })
  @ApiOkResponse({ type: ApiResponseDto })
  @ApiNotFoundResponse({ type: ApiResponseDto })
  @ApiConflictResponse({ type: ApiResponseDto })
  reject(@Req() req: Request, @Param('id', ParseIntPipe) id: number, @Body() dto: RejectCafeApplicationDto) {
    return this.applications.reject(id, this.adminId(req), dto.reason);
  }

  private adminId(req: Request): number {
    const userId = req.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return userId;
  }
}
