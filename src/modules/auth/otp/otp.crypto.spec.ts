import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OtpCrypto } from './otp.crypto.js';
import { OTP_TTL_MS, isolatedOtpTestDatabase, otpTestQueueOptions } from './otp.config.js';

beforeEach(() => { vi.stubEnv('OTP_SECRET', 'test-secret-which-is-longer-than-32-characters'); });
afterEach(() => { vi.unstubAllEnvs(); });

describe('OTP cryptography', () => {
  it('preserves the hash format, validates six digits, and separates users', () => {
    const crypto = new OtpCrypto();
    const otp = crypto.generate(1);
    expect(otp).toMatch(/^\d{6}$/);
    const hash = crypto.digest(1, otp);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(crypto.matches(1, otp, hash)).toBe(true);
    expect(crypto.matches(2, otp, hash)).toBe(false);
    expect(crypto.generate(1, hash)).not.toBe(otp);
    expect(OTP_TTL_MS).toBe(900_000);
  });
  it('encrypts the delivery payload using a random IV and authenticates it', () => {
    const crypto = new OtpCrypto();
    const hash = crypto.digest(7, '012345');
    const payload = crypto.seal(7, '012345', hash);
    expect(crypto.open(7, hash, payload)).toBe('012345');
    expect(crypto.seal(7, '012345', hash)).not.toBe(payload);
    expect(() => crypto.open(8, hash, payload)).toThrow();
    expect(() => crypto.open(7, crypto.digest(7, '543210'), payload)).toThrow();
    expect(() => crypto.open(7, hash, `${payload}.extra`)).toThrow();
  });
  it('rejects a short or missing secret', () => {
    vi.stubEnv('OTP_SECRET', 'short');
    expect(() => new OtpCrypto()).toThrow('OTP_SECRET');
  });
});

describe('OTP test environment', () => {
  it('uses a unique Redis prefix only for a guarded local test database', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ORDERS_TEST_CONFIRM', 'YES');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@127.0.0.1/kart_nard_orders_123456abcdef_test');
    vi.stubEnv('OTP_E2E_REDIS_URL', 'redis://127.0.0.1:6380');
    const db = isolatedOtpTestDatabase();
    expect(db).toBe('kart_nard_orders_123456abcdef_test');
    expect(otpTestQueueOptions(db!).connection.port).toBe(6380);
    expect(otpTestQueueOptions(db!).prefix).toContain(db);
  });
  it('rejects remote and production database or Redis test overrides', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ORDERS_TEST_CONFIRM', 'YES');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@127.0.0.1/kart_nard_orders_123456abcdef_test');
    expect(isolatedOtpTestDatabase).toThrow();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@remote.example.com/kart_nard_orders_123456abcdef_test');
    expect(isolatedOtpTestDatabase).toThrow();
    vi.stubEnv('OTP_E2E_REDIS_URL', 'redis://remote.example.com:6379');
    expect(() => otpTestQueueOptions('kart_nard_orders_123456abcdef_test')).toThrow();
  });
});
