import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { AdminCafeApplicationQueryDto } from './admin-cafe-application-query.dto.js';
import { CreateCafeApplicationDto } from './create-cafe-application.dto.js';
import { RejectCafeApplicationDto } from './reject-cafe-application.dto.js';

const valid = {
  name: 'Cafe Nour',
  opens_at: '09:00',
  closes_at: '23:30',
  address: 'Damascus, Mazzeh',
  phone: '+963 11 123 4567',
};
const create = (over: object = {}) => plainToInstance(CreateCafeApplicationDto, { ...valid, ...over });
const failedFields = async (instance: object) => (await validate(instance)).map((e) => e.property);

describe('CreateCafeApplicationDto', () => {
  it('accepts a valid application', async () => {
    expect(await validate(create())).toHaveLength(0);
  });

  it('trims text fields and turns a blank description into "no description"', async () => {
    const dto = create({ name: '  Cafe Nour ', address: '  Damascus  ', description: '   ' });

    expect(dto.name).toBe('Cafe Nour');
    expect(dto.address).toBe('Damascus');
    expect(dto.description).toBeUndefined();
    expect(await validate(dto)).toHaveLength(0);
  });

  it.each(['9:00', '24:00', '12:60', '9am', '', '09:00:00'])('rejects opens_at=%j', async (opens_at) => {
    expect(await failedFields(create({ opens_at }))).toContain('opens_at');
  });

  it.each(['abc', '123', '+963-ABC-123', '0'.repeat(40)])('rejects phone=%j', async (phone) => {
    expect(await failedFields(create({ phone }))).toContain('phone');
  });

  it('rejects a too short name and a too long description', async () => {
    expect(await failedFields(create({ name: 'a' }))).toContain('name');
    expect(await failedFields(create({ description: 'x'.repeat(2001) }))).toContain('description');
  });

  it('requires every mandatory field', async () => {
    expect((await failedFields(plainToInstance(CreateCafeApplicationDto, {}))).sort()).toEqual(
      ['address', 'closes_at', 'name', 'opens_at', 'phone'],
    );
  });
});

describe('RejectCafeApplicationDto', () => {
  const reject = (reason: unknown) => plainToInstance(RejectCafeApplicationDto, { reason });

  it('accepts and trims a reason', async () => {
    const dto = reject('  Address unclear  ');

    expect(await validate(dto)).toHaveLength(0);
    expect(dto.reason).toBe('Address unclear');
  });

  it.each(['', '  ', 'ab', 'x'.repeat(501), 5, undefined])('rejects reason=%j', async (reason) => {
    expect(await validate(reject(reason))).not.toHaveLength(0);
  });
});

describe('AdminCafeApplicationQueryDto', () => {
  const query = (plain: object) => plainToInstance(AdminCafeApplicationQueryDto, plain);

  it('accepts no filter and converts numeric strings from the query string', async () => {
    const dto = query({ limit: '10', cursor: '5', status: 'PENDING' });

    expect(await validate(dto)).toHaveLength(0);
    expect(dto).toMatchObject({ limit: 10, cursor: 5 });
    expect(await validate(query({}))).toHaveLength(0);
  });

  it.each([{ limit: '0' }, { limit: '51' }, { limit: 'abc' }, { cursor: '0' }, { cursor: '2147483648' }, { status: 'DONE' }])(
    'rejects %j',
    async (plain) => {
      expect(await validate(query(plain))).not.toHaveLength(0);
    },
  );
});
