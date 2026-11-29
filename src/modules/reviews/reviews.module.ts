// src/modules/reviews/reviews.module.ts
import { Module } from '@nestjs/common';
import { ReviewsService } from './reviews.service.js';

@Module({ providers: [ReviewsService], exports: [ReviewsService] })
export class ReviewsModule {}