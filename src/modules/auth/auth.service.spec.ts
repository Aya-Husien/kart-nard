import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service.js';
import { UserStatus } from '../users/enums/user-status.enum.js';

const argon = vi.hoisted(() => ({ verify: vi.fn(), hash: vi.fn() }));
vi.mock('argon2', () => ({ verify: argon.verify, hash: argon.hash, argon2id: 2 }));

function serviceWith(user: Record<string, unknown> | null) {
  const users = { findOne: vi.fn().mockResolvedValue(user) };
  return new AuthService({} as never, users as never, {} as never, {} as never, {} as never);
}

async function loginError(user: Record<string, unknown>) {
  try {
    await serviceWith(user).login({ email: 'a@example.com', password: 'secret-123' } as never);
  } catch (error) {
    return error as ForbiddenException;
  }
  throw new Error('login did not throw');
}

describe('AuthService.login', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    argon.verify.mockResolvedValue(true);
  });

  it('asks an unverified new account (INACTIVE) to verify its email', async () => {
    const error = await loginError({ password: 'h', status: UserStatus.INACTIVE, email_verified_at: null });
    expect(error).toBeInstanceOf(ForbiddenException);
    expect(error.getResponse()).toEqual({ code: 'EMAIL_NOT_VERIFIED', message: 'Email verification required' });
  });

  it('still says a suspended account is not active, even when unverified', async () => {
    const error = await loginError({ password: 'h', status: UserStatus.SUSPENDED, email_verified_at: null });
    expect(error.message).toBe('Account is not active');
  });

  it('says a verified but inactive account is not active', async () => {
    const error = await loginError({ password: 'h', status: UserStatus.INACTIVE, email_verified_at: new Date() });
    expect(error.message).toBe('Account is not active');
  });
});
