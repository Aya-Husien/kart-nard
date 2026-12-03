import { ApiProperty } from '@nestjs/swagger';

export class SubscriptionCatalogGameDto {
  @ApiProperty() id!: number;
  @ApiProperty() name!: string;
  @ApiProperty({ nullable: true }) primary_image_url!: string | null;
  @ApiProperty({ enum: ['A', 'B', 'C'] }) subscription_tier!: 'A' | 'B' | 'C';
}

export class SubscriptionGameCatalogDto {
  @ApiProperty({ type: [SubscriptionCatalogGameDto] }) A!: SubscriptionCatalogGameDto[];
  @ApiProperty({ type: [SubscriptionCatalogGameDto] }) B!: SubscriptionCatalogGameDto[];
  @ApiProperty({ type: [SubscriptionCatalogGameDto] }) C!: SubscriptionCatalogGameDto[];
}
