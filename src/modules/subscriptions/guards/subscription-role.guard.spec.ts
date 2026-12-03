import {
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthService } from '../../auth/auth.service.js';
import {
  AdminSubscriptionsGuard,
  CustomerSubscriptionsGuard,
} from './subscription-role.guard.js';

function executionContext(userId?: number) {
  const request = { session: userId ? { userId } : {} };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as never;
}

describe('Subscription role guards', () => {
  it('allows an authenticated customer', async () => {
    const auth = {
      currentUser: vi.fn().mockResolvedValue({ id: 12, role: 'CUSTOMER' }),
    } as unknown as AuthService;
    const guard = new CustomerSubscriptionsGuard(auth);

    await expect(guard.canActivate(executionContext(12))).resolves.toBe(true);
  });

  it('rejects an admin from customer subscription routes', async () => {
    const auth = {
      currentUser: vi.fn().mockResolvedValue({ id: 12, role: 'ADMIN' }),
    } as unknown as AuthService;
    const guard = new CustomerSubscriptionsGuard(auth);

    await expect(guard.canActivate(executionContext(12))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('allows an authenticated admin', async () => {
    const auth = {
      currentUser: vi.fn().mockResolvedValue({ id: 1, role: 'ADMIN' }),
    } as unknown as AuthService;
    const guard = new AdminSubscriptionsGuard(auth);

    await expect(guard.canActivate(executionContext(1))).resolves.toBe(true);
  });

  it('rejects a customer from admin subscription routes', async () => {
    const auth = {
      currentUser: vi.fn().mockResolvedValue({ id: 12, role: 'CUSTOMER' }),
    } as unknown as AuthService;
    const guard = new AdminSubscriptionsGuard(auth);

    await expect(guard.canActivate(executionContext(12))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('rejects requests without a session', async () => {
    const auth = { currentUser: vi.fn() } as unknown as AuthService;
    const guard = new CustomerSubscriptionsGuard(auth);

    await expect(guard.canActivate(executionContext())).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(auth.currentUser).not.toHaveBeenCalled();
  });
});
