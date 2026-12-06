import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MediaResponseDto } from '../../media/dto/media-response.dto.js';
import { CafeApplicationStatus } from '../enums/cafe-application-status.enum.js';

/** One cafe application as the applicant sees it. opens_at / closes_at are 'HH:mm'. */
export class CafeApplicationResponseDto {
  @ApiProperty({ example: 4 }) id!: number;
  @ApiProperty({ example: 'Lumen Café' }) name!: string;
  @ApiPropertyOptional({ type: String, nullable: true }) description!: string | null;
  @ApiProperty({ example: '10:00' }) opens_at!: string;
  @ApiProperty({ example: '23:00' }) closes_at!: string;
  @ApiProperty({ example: 'دمشق - المزة' }) address!: string;
  @ApiProperty({ example: '0991234567' }) phone!: string;
  @ApiProperty({ enum: CafeApplicationStatus }) status!: CafeApplicationStatus;
  @ApiPropertyOptional({ type: String, nullable: true, description: 'Set when REJECTED' }) rejection_reason!: string | null;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'The cafe created on approval' }) cafe_id!: number | null;
  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true }) reviewed_at!: string | null;
  @ApiProperty({ type: String, format: 'date-time' }) created_at!: string;
  @ApiPropertyOptional({
    type: [MediaResponseDto],
    description: "The application's image, or the cafe's once approved (not sent by the reject route)",
  })
  media?: MediaResponseDto[];
}

/** GET /cafe-applications: my applications, newest first (not paginated). */
export class MyCafeApplicationsDto {
  @ApiProperty({ type: [CafeApplicationResponseDto] }) items!: CafeApplicationResponseDto[];
}

/** One application as the admin sees it: the applicant's view plus who applied and who reviewed. */
export class AdminCafeApplicationResponseDto extends CafeApplicationResponseDto {
  @ApiProperty({ example: 28 }) user_id!: number;
  @ApiPropertyOptional({ type: Number, nullable: true, description: 'Admin user id' }) reviewed_by!: number | null;
  @ApiProperty({ example: 'Aya' }) applicant_name!: string;
  @ApiProperty({ example: 'owner@example.com' }) applicant_email!: string;
  @ApiProperty({ example: '0991234567' }) applicant_phone!: string;
}

/** GET /admin/cafe-applications: one page, newest first. */
export class AdminCafeApplicationPageDto {
  @ApiProperty({ type: [AdminCafeApplicationResponseDto] }) items!: AdminCafeApplicationResponseDto[];
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    example: 12,
    description: 'Pass it as ?cursor= for the next page; null on the last page',
  })
  next_cursor!: number | null;
  @ApiProperty() has_more!: boolean;
}
