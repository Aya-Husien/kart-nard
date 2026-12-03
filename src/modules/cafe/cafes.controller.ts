import { Body, Controller, Delete, Get, Param, Patch, Post, UploadedFiles, UseGuards, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Express } from 'express';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js';
import { CafesService } from './cafes.service.js';
import { CafeDetailDto } from './dto/cafe-detail.dto.js';
import { CafeListItemDto } from './dto/cafe-list-item.dto.js';
import { UpdateCafeDto } from './dto/update-cafe.dto.js';
import { AddCafeMediaDto } from './dto/add-cafe-media.dto.js';
import { CafeOwnerOrAdminGuard } from './cafe-management.guard.js';
import { ApiBody, ApiConsumes, ApiForbiddenResponse, ApiCookieAuth } from '@nestjs/swagger';

@ApiTags('cafes')
@Controller('cafes')
export class CafesController {
  constructor(private readonly cafesService: CafesService) {}

  @Get()
  @ApiOperation({ summary: 'List active cafes with their primary image' })
  @ApiOkResponse({ type: CafeListItemDto, isArray: true })
  findAll(): Promise<CafeListItemDto[]> {
    return this.cafesService.findAll();
  }

  @Patch(':id')
  @UseGuards(CafeOwnerOrAdminGuard)
  @ApiCookieAuth()
  @ApiForbiddenResponse({ description: 'Only the cafe owner or an admin can update this cafe' })
  @ApiOperation({ summary: 'Update cafe information (owner or admin)' })
  update(@Param('id', ParseIdPipe) id: number, @Body() dto: UpdateCafeDto) {
    return this.cafesService.update(id, dto);
  }

  @Patch(':id/deactivate')
  @UseGuards(CafeOwnerOrAdminGuard)
  @ApiCookieAuth()
  @ApiForbiddenResponse({ description: 'Only the cafe owner or an admin can deactivate this cafe' })
  @ApiOperation({ summary: 'Set cafe status to INACTIVE (owner or admin)' })
  deactivate(@Param('id', ParseIdPipe) id: number) {
    return this.cafesService.deactivate(id);
  }

  @Post(':id/media')
  @UseGuards(CafeOwnerOrAdminGuard)
  @UseInterceptors(FilesInterceptor('files', 20, {
    storage: memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 20 },
  }))
  @ApiCookieAuth()
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload cafe images (owner or admin)' })
  @ApiBody({ schema: { type: 'object', required: ['files'], properties: {
    files: { type: 'array', items: { type: 'string', format: 'binary' } },
    primary_index: { type: 'integer', minimum: 0, nullable: true },
  } } })
  addMedia(
    @Param('id', ParseIdPipe) id: number,
    @Body() dto: AddCafeMediaDto,
    @UploadedFiles() files: Express.Multer.File[],
  ) {
    return this.cafesService.addMedia(id, files ?? [], dto);
  }

  @Delete(':id/media/:mediaId')
  @UseGuards(CafeOwnerOrAdminGuard)
  @ApiCookieAuth()
  @ApiForbiddenResponse({ description: 'Only the cafe owner or an admin can delete cafe images' })
  @ApiOperation({ summary: 'Delete a cafe image and replace the primary image when possible' })
  removeMedia(
    @Param('id', ParseIdPipe) id: number,
    @Param('mediaId', ParseIdPipe) mediaId: number,
  ) {
    return this.cafesService.removeMedia(id, mediaId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Cafe details: all images + its games (primary image only)' })
  @ApiOkResponse({ type: CafeDetailDto })
  @ApiNotFoundResponse({ description: 'CAFE_NOT_FOUND' })
  findOne(@Param('id', ParseIdPipe) id: number): Promise<CafeDetailDto> {
    return this.cafesService.findOne(id);
  }
}
