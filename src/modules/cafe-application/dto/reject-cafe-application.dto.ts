import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class RejectCafeApplicationDto {
  @ApiProperty({ minLength: 3, maxLength: 500, description: 'Shown to the applicant' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString() @MinLength(3) @MaxLength(500)
  reason!: string;
}
