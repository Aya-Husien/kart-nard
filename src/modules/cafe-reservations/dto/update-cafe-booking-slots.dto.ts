import { ApiProperty } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsString,
  Matches,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class UpdateCafeBookingSlotsDto {
  @ApiProperty({
    type: [String],
    example: ['09:00', '12:00', '15:00', '18:00', '21:00'],
    description: 'Complete weekly set of local cafe booking start times.',
  })
  @IsArray()
  @ArrayMaxSize(48)
  @ArrayUnique()
  @Type(() => String)
  @Transform(({ value }) =>
    Array.isArray(value) ? value.map((item) => String(item).trim()) : value,
  )
  @IsString({ each: true })
  @Matches(/^([01]\d|2[0-3]):[0-5]\d$/, {
    each: true,
    message: 'Every slot must use 24-hour HH:mm format',
  })
  slots!: string[];
}
