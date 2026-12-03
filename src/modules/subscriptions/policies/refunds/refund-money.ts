const MAX_MINOR_UNITS = 999_999_999_999n;

/** Converts a DECIMAL(12,2) value to exact minor units without floating point. */
export function toMinorUnits(value: string): bigint {
  const match = /^(0|[1-9]\d{0,9})(?:\.(\d{1,2}))?$/.exec(value);
  if (!match) throw new RangeError('Invalid DECIMAL(12,2) amount');
  const amount = BigInt(match[1]!) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'));
  if (amount > MAX_MINOR_UNITS) throw new RangeError('Amount exceeds DECIMAL(12,2)');
  return amount;
}

export function fromMinorUnits(value: bigint): string {
  if (value < 0n || value > MAX_MINOR_UNITS) {
    throw new RangeError('Amount exceeds DECIMAL(12,2)');
  }
  return `${value / 100n}.${String(value % 100n).padStart(2, '0')}`;
}

export function percentageOf(amount: bigint, percentage: 0 | 90 | 100): bigint {
  // Round half up to the nearest minor unit.
  return (amount * BigInt(percentage) + 50n) / 100n;
}
