export const OTP_PURPOSE = 'EMAIL_VERIFICATION' as const;
export const OTP_TTL_MINUTES = 15;
export const OTP_TTL_MS = OTP_TTL_MINUTES * 60_000;
export const OTP_RESEND_MS = 60_000;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_QUEUE = 'auth-email-otp';
export const OTP_JOB = 'send-verification-code';
export const OTP_DELIVERY_ATTEMPTS = 3;
export const OTP_DISPATCH_BATCH = 50;

// The existing unified E2E runner sets these values before application import.
// Never trust a test flag alone to enable insecure SMTP or select Redis.
export function isolatedOtpTestDatabase(): string | undefined {
  const url = process.env.DATABASE_URL;
  if (!url) return undefined;
  const parsed = new URL(url);
  const name = decodeURIComponent(parsed.pathname.slice(1));
  const generated = /^kart_nard_orders_[a-f0-9]{12}_test$/.test(name);
  const confirmed = process.env.ORDERS_TEST_CONFIRM === 'YES';
  if (!generated && !confirmed) return undefined;
  if (!generated || !confirmed || !['development', 'test'].includes(process.env.NODE_ENV ?? '') ||
      !['postgres:', 'postgresql:'].includes(parsed.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) ||
      [...parsed.searchParams.keys()].some((key) => key !== 'sslmode')) {
    throw new Error('Unsafe OTP integration database configuration');
  }
  return name;
}

export function otpTestQueueOptions(database: string) {
  if (!/^kart_nard_orders_[a-f0-9]{12}_test$/.test(database)) throw new Error('Invalid OTP test database namespace');
  const url = new URL(process.env.OTP_E2E_REDIS_URL ?? 'redis://127.0.0.1:6379');
  if (url.protocol !== 'redis:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.username || url.password || url.search || url.hash || !/^\/(?:[0-9]|1[0-5])$|^\/?$/.test(url.pathname)) {
    throw new Error('OTP_E2E_REDIS_URL must be a plain local test Redis URL');
  }
  const port = Number(url.port || 6379);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid test Redis port');
  return {
    connection: { host: url.hostname === '[::1]' ? '::1' : url.hostname, port, db: Number(url.pathname.slice(1) || 0) },
    prefix: `kart-nard-otp-e2e-${database}`,
  };
}
