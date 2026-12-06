import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MailService } from './mail.service.js';

const mocks = vi.hoisted(() => ({
  lookup: vi.fn(), createTransport: vi.fn(), sendMail: vi.fn(), close: vi.fn(),
}));
vi.mock('node:dns/promises', () => ({ lookup: mocks.lookup }));
vi.mock('nodemailer', () => ({ default: { createTransport: mocks.createTransport } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('ORDERS_TEST_CONFIRM', '');
  vi.stubEnv('SMTP_HOST', 'smtp.example.com');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_SECURE', 'false');
  vi.stubEnv('SMTP_USER', 'sender@example.com');
  vi.stubEnv('SMTP_PASS', 'test-only-password');
  vi.stubEnv('MAIL_FROM', 'sender@example.com');
  mocks.lookup.mockResolvedValue({ address: '192.0.2.10', family: 4 });
  mocks.sendMail.mockResolvedValue({ accepted: ['recipient@example.com'] });
  mocks.createTransport.mockReturnValue({ sendMail: mocks.sendMail, close: mocks.close });
});

afterEach(() => { vi.unstubAllEnvs(); });

describe('OTP SMTP delivery', () => {
  it('uses the OS resolver and preserves TLS hostname and certificate verification', async () => {
    await new MailService().sendVerificationCode('recipient@example.com', '123456');
    expect(mocks.lookup).toHaveBeenCalledWith('smtp.example.com', { family: 4 });
    expect(mocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: '192.0.2.10', port: 587, secure: false, requireTLS: true,
      tls: { servername: 'smtp.example.com', rejectUnauthorized: true },
    }));
    expect(mocks.sendMail).toHaveBeenCalledTimes(1);
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it('resolves a fresh address for the next delivery and keeps implicit TLS on port 465', async () => {
    vi.stubEnv('SMTP_PORT', '465');
    vi.stubEnv('SMTP_SECURE', 'true');
    mocks.lookup.mockResolvedValueOnce({ address: '192.0.2.10', family: 4 })
      .mockResolvedValueOnce({ address: '192.0.2.11', family: 4 });
    const mail = new MailService();
    await mail.sendVerificationCode('recipient@example.com', '123456');
    await mail.sendVerificationCode('recipient@example.com', '654321');
    expect(mocks.lookup).toHaveBeenCalledTimes(2);
    expect(mocks.createTransport).toHaveBeenNthCalledWith(2, expect.objectContaining({
      host: '192.0.2.11', port: 465, secure: true, requireTLS: false,
      tls: { servername: 'smtp.example.com', rejectUnauthorized: true },
    }));
    expect(mocks.close).toHaveBeenCalledTimes(2);
  });

  it('keeps isolated E2E SMTP on loopback without DNS or real credentials', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ORDERS_TEST_CONFIRM', 'YES');
    vi.stubEnv('DATABASE_URL', 'postgresql://test:test@127.0.0.1/kart_nard_orders_123456abcdef_test');
    vi.stubEnv('OTP_E2E_SMTP_PORT', '2525');
    await new MailService().sendVerificationCode('recipient@example.com', '123456');
    expect(mocks.lookup).not.toHaveBeenCalled();
    expect(mocks.createTransport).toHaveBeenCalledWith(expect.objectContaining({
      host: '127.0.0.1', port: 2525, secure: false, ignoreTLS: true,
    }));
    expect(mocks.createTransport.mock.calls[0]?.[0]).not.toHaveProperty('auth');
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });

  it('propagates sanitized DNS and SMTP errors so BullMQ can retry', async () => {
    const mail = new MailService();
    mocks.lookup.mockRejectedValueOnce(new Error('DNS timed out'));
    await expect(mail.sendVerificationCode('recipient@example.com', '123456')).rejects.toThrow('OTP SMTP delivery failed');
    expect(mocks.createTransport).not.toHaveBeenCalled();
    mocks.sendMail.mockRejectedValueOnce(new Error('Sensitive SMTP response'));
    await expect(mail.sendVerificationCode('recipient@example.com', '123456')).rejects.toThrow('OTP SMTP delivery failed');
    expect(mocks.close).toHaveBeenCalledTimes(1);
  });
});
