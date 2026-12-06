import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { PackageQueryDto } from './package-query.dto.js';

const errorsFor = (plain: object) => validate(plainToInstance(PackageQueryDto, plain));

describe('PackageQueryDto', () => {
  it('accepts no filter', async () => {
    expect(await errorsFor({})).toHaveLength(0);
  });

  it.each(['B2C', 'B2B'])('accepts kind=%s', async (kind) => {
    expect(await errorsFor({ kind })).toHaveLength(0);
  });

  it.each(['b2c', 'ALL', '', 'B2B; DROP TABLE packages'])('rejects kind=%j', async (kind) => {
    expect(await errorsFor({ kind })).not.toHaveLength(0);
  });
});
