import { Controller, Get, Param } from '@nestjs/common';
import {
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { ParseIdPipe } from '../../common/pipes/parse-id.pipe.js'; // adjust to your real path
import { CafesService } from './cafes.service.js';
import { CafeDetailDto } from './dto/cafe-detail.dto.js';
import { CafeListItemDto } from './dto/cafe-list-item.dto.js';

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

  @Get(':id')
  @ApiOperation({ summary: 'Cafe details: all images + its games (primary image only)' })
  @ApiOkResponse({ type: CafeDetailDto })
  @ApiNotFoundResponse({ description: 'CAFE_NOT_FOUND' })
  findOne(@Param('id', ParseIdPipe) id: number): Promise<CafeDetailDto> {
    return this.cafesService.findOne(id);
  }
}
