// src/common/pipes/parse-id.pipe.ts
import { BadRequestException, Injectable, type PipeTransform } from '@nestjs/common';

const MAX_PG_INT = 2_147_483_647;

@Injectable()
export class ParseIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    const id = Number(value);
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(id) || id < 1 || id > MAX_PG_INT) {
      throw new BadRequestException({
        code: 'VALIDATION_FAILED',
        message: 'Validation failed',
        details: [{ field: 'id', message: 'must be a positive integer' }],
      });
    }
    return id;
  }
}