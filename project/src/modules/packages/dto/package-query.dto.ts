import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { PACKAGE_KINDS, type PackageKind } from '../package.model.js';

export class PackageQueryDto {
  @ApiPropertyOptional({ enum: PACKAGE_KINDS })
  @IsOptional() @IsIn(PACKAGE_KINDS)
  kind?: PackageKind;
}
