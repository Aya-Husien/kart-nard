import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { friendlyMessage, GENERIC_FAILURE } from './friendly-errors.js';

const names = new Map([[5, 'Catan']]);

describe('friendlyMessage', () => {
  it('explains missing stock kindly, with the game name', () => {
    const msg = friendlyMessage(new ConflictException('Insufficient stock for game 5 during the requested period'), names);
    expect(msg).toContain('Catan');
    expect(msg).toContain('كمية');
    expect(msg).not.toMatch(/Insufficient|game 5/);
  });
  it.each([
    [new BadRequestException('Game 5: Rental start must be today or within the next 7 days'), '7 أيام'],
    [new BadRequestException('Game 5: Rental duration must be between 1 and 30 days'), '30 يوم'],
    [new ConflictException('Game 5 is inactive'), 'مو متاحة'],
    [new ForbiddenException('Complete a rental of game 5 before purchasing it'), 'تستأجر'],
    [new ConflictException('Coupon already used'), 'انستعمل'],
    [new BadRequestException('Minimum coupon order amount not met'), 'الحد الأدنى'],
    [new NotFoundException('Coupon not found'), 'كوبون'],
    [new BadRequestException('Duplicate game IDs are not allowed'), 'مرتين'],
  ])('maps %# to a friendly Arabic message', (error, expected) => {
    const msg = friendlyMessage(error, names);
    expect(msg).toContain(expected);
    expect(msg).not.toMatch(/[A-Za-z]{6,}.*[A-Za-z]{6,}.*[A-Za-z]{6,}/);
  });
  it('hides anything unknown behind a generic friendly message', () => {
    expect(friendlyMessage(new Error('connection to db-prod.internal:5432 refused'))).toBe(GENERIC_FAILURE);
    expect(friendlyMessage(new BadRequestException('some unknown rule'))).toBe(GENERIC_FAILURE);
    expect(friendlyMessage(undefined)).toBe(GENERIC_FAILURE);
  });
});
