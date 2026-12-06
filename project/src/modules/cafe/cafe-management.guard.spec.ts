import { describe, expect, it, vi } from 'vitest';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { CafeOwnerOrAdminGuard } from './cafe-management.guard.js';

function context(userId: number, cafeId = '8') {
  return {
    switchToHttp: () => ({ getRequest: () => ({ session: { userId }, params: { id: cafeId } }) }),
  } as any;
}

describe('CafeOwnerOrAdminGuard', () => {
  it('allows an admin to manage any existing cafe', async () => {
    const auth = { currentUser: vi.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const cafes = { findByPk: vi.fn().mockResolvedValue({ id: 8, user_id: 21 }) };
    const guard = new CafeOwnerOrAdminGuard(auth as any, cafes as any);

    await expect(guard.canActivate(context(3))).resolves.toBe(true);
  });

  it('allows only the cafe owner among customers', async () => {
    const auth = { currentUser: vi.fn().mockResolvedValue({ role: 'CUSTOMER' }) };
    const cafes = { findByPk: vi.fn().mockResolvedValue({ id: 8, user_id: 21 }) };
    const guard = new CafeOwnerOrAdminGuard(auth as any, cafes as any);

    await expect(guard.canActivate(context(21))).resolves.toBe(true);
    await expect(guard.canActivate(context(22))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('returns not found for an unknown cafe', async () => {
    const auth = { currentUser: vi.fn().mockResolvedValue({ role: 'ADMIN' }) };
    const cafes = { findByPk: vi.fn().mockResolvedValue(null) };
    const guard = new CafeOwnerOrAdminGuard(auth as any, cafes as any);

    await expect(guard.canActivate(context(3))).rejects.toBeInstanceOf(NotFoundException);
  });
});
