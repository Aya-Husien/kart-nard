import { ApiProperty } from '@nestjs/swagger';
import { IsDateString, Matches } from 'class-validator';

export class CafeAvailabilityQueryDto {
  @ApiProperty({ example: '2026-12-10', description: 'Local business date (Asia/Damascus).' })
  @IsDateString({ strict: true }, { message: 'date must be a valid YYYY-MM-DD date' })
  date!: string;
}
