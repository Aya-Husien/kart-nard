import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import type { Request } from 'express';
import '../auth/session.types.js';
import type { PaginationDto } from './dto/pagination.dto.js';

export function validateId(id: number): void {
  if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) {
    throw new BadRequestException('Invalid ID');
  }
}

export function sessionUserId(req: Request): number {
  const id = req.session?.userId;
  if (!id) throw new UnauthorizedException();
  return id;
}

export function pagination(query: PaginationDto) {
  const { page, limit } = query;
  if (!Number.isInteger(page) || page < 1 || page > 1000000 ||
      !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new BadRequestException('Invalid pagination');
  }
  return { page, limit, offset: (page - 1) * limit };
}
