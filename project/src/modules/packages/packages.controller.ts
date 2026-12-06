import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PackageDto } from './dto/package.dto.js';
import { PackageQueryDto } from './dto/package-query.dto.js';
import { PackagesService } from './packages.service.js';

@ApiTags('packages')
@Controller('packages')
export class PackagesController {
  constructor(private readonly packagesService: PackagesService) {}

  @Get()
  @ApiOperation({ summary: 'List active subscription packages, optionally filtered by kind (B2C / B2B)' })
  @ApiOkResponse({ type: PackageDto, isArray: true })
  findAll(@Query() query: PackageQueryDto): Promise<PackageDto[]> {
    return this.packagesService.findAll(query);
  }
}
