// Change reward rules here. Existing issued coupons retain their original terms.
export const LOYALTY = {
  cron: '0 0 */6 * * *', // 00:00, 06:00, 12:00, 18:00 in Damascus
  ordersRequired: 5,
  discountPercent: 10,
  validityDays: 30,
  minOrderAmount: '0.00',
  batchSize: 100,
  maxBatchesPerRun: 10,
} as const;

export function validateLoyaltyConfig(): void {
  const integer = (n: number, min: number, max: number) =>
    Number.isInteger(n) && n >= min && n <= max;
  if (!integer(LOYALTY.ordersRequired, 1, 1000) ||
      !integer(LOYALTY.discountPercent, 1, 100) ||
      !integer(LOYALTY.validityDays, 1, 365) ||
      !integer(LOYALTY.batchSize, 1, 1000) ||
      !integer(LOYALTY.maxBatchesPerRun, 1, 100) ||
      !/^\d{1,10}(\.\d{1,2})?$/.test(LOYALTY.minOrderAmount)) {
    throw new Error('Invalid loyalty coupon configuration');
  }
}

// Accelerate only the dedicated local E2E process; never change the normal schedule.
export function loyaltyCron(): string {
  if (process.env.COUPONS_E2E_CRON !== 'true') return LOYALTY.cron;
  const url = new URL(process.env.DATABASE_URL ?? '');
  if (process.env.NODE_ENV !== 'development' ||
      process.env.ORDERS_TEST_CONFIRM !== 'YES' ||
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      !/^\/kart_nard_orders_[0-9a-f]{12}_test$/.test(url.pathname) ||
      ['host', 'hostaddr', 'dbname', 'database', 'service'].some(key => url.searchParams.has(key))) {
    throw new Error('Accelerated loyalty cron is restricted to the isolated E2E database');
  }
  return '*/2 * * * * *';
}
