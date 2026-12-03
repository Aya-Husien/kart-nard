import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const trimOrUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || undefined : value;

const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;
const PHONE_REGEX = /^\+?[0-9][0-9 ()-]{5,30}$/;

export class CreateCafeApplicationDto {
  @ApiProperty({ maxLength: 150 })
  @Transform(trim) @IsString() @MinLength(2) @MaxLength(150)
  name!: string;

  @ApiPropertyOptional({ maxLength: 2000 })
  @Transform(trimOrUndefined) @IsOptional() @IsString() @MaxLength(2000)
  description?: string;

  @ApiProperty({ example: '09:00', description: 'Local time, 24h HH:mm' })
  @Matches(TIME_REGEX, { message: 'opens_at must be a 24h time like "09:00"' })
  opens_at!: string;

  @ApiProperty({ example: '23:30', description: 'Local time, 24h HH:mm. May be earlier than opens_at (overnight)' })
  @Matches(TIME_REGEX, { message: 'closes_at must be a 24h time like "23:30"' })
  closes_at!: string;

  @ApiProperty({ example: 'Damascus, Al-Mazzeh, Building 12' })
  @Transform(trim) @IsString() @MinLength(3) @MaxLength(500)
  address!: string;

  @ApiProperty({ example: '+963 11 123 4567' })
  @Transform(trim) @Matches(PHONE_REGEX, { message: 'phone is not a valid phone number' })
  phone!: string;
}
