import { Body, Controller, Get, Post, Req, UnauthorizedException, UseGuards, UploadedFile, UseInterceptors } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import type { Request } from 'express';
import type { Express } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import '../auth/session.types.js';
import { ApiResponseDto } from '../../common/dto/api-response.dto.js';
import { CustomerOrdersGuard } from '../orders/guards/order-role.guard.js';
import { CafeApplicationsService } from './cafe-applications.service.js';
import { CreateCafeApplicationDto } from './dto/create-cafe-application.dto.js';
import { CafeApplicationResponseDto, MyCafeApplicationsDto } from './dto/cafe-application-response.dto.js';

@ApiTags('Cafe Applications')
@ApiCookieAuth()
@ApiBadRequestResponse({ type: ApiResponseDto })
@ApiUnauthorizedResponse({ type: ApiResponseDto })
@ApiForbiddenResponse({ type: ApiResponseDto })
@UseGuards(CustomerOrdersGuard)
@Controller('cafe-applications')
export class CafeApplicationsController {
  constructor(private readonly applications: CafeApplicationsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('image', {
    storage: memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
  }))
  @ApiConsumes('multipart/form-data')
  @ApiBody({ schema: { type: 'object', required: ['name', 'opens_at', 'closes_at', 'address', 'phone'], properties: {
    name: { type: 'string' }, description: { type: 'string' },
    opens_at: { type: 'string', example: '09:00' }, closes_at: { type: 'string', example: '23:00' },
    address: { type: 'string' }, phone: { type: 'string' },
    image: { type: 'string', format: 'binary', description: 'Optional cafe image (max 10 MB)' },
  } } })
  @ApiOperation({ summary: 'Submit a cafe application with an optional image' })
  @ApiCreatedResponse({ type: CafeApplicationResponseDto, description: 'The new application, status PENDING' })
  @ApiConflictResponse({
    type: ApiResponseDto,
    description:
      'code: APPLICATION_ALREADY_PENDING (one pending application per user) or ' +
      'CAFE_ALREADY_REGISTERED (this user already owns a cafe)',
  })
  submit(
    @Req() req: Request,
    @Body() dto: CreateCafeApplicationDto,
    @UploadedFile() image?: Express.Multer.File,
  ) {
    return this.applications.submit(this.userId(req), dto, image);
  }

  @Get()
  @ApiOperation({ summary: 'List my cafe applications' })
  @ApiOkResponse({ type: MyCafeApplicationsDto })
  listMine(@Req() req: Request) {
    return this.applications.listMine(this.userId(req));
  }

  private userId(req: Request): number {
    const userId = req.session?.userId;
    if (!userId) throw new UnauthorizedException();
    return userId;
  }
}
