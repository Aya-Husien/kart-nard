export const BOOKING_TIME_ZONE = 'Asia/Damascus';
export const MAX_ADVANCE_DAYS = 7;
export const MAX_RENTAL_DAYS = 30;
export const MAX_ORDER_ITEMS = 7;
export const DAY_MS = 86_400_000;

const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: BOOKING_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
});

// Business dates are date-only; use UTC arithmetic to avoid host timezone/DST errors.
export function bookingToday(now = new Date()): string {
  const parts = formatter.formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function dateDay(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const ms = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value) return null;
  return ms / DAY_MS;
}

export function addDays(date: string, days: number): string {
  const day = dateDay(date);
  if (day === null) throw new RangeError('Invalid booking date');
  return new Date((day + days) * DAY_MS).toISOString().slice(0, 10);
}

// Returns a validation message, or null when the requested period is valid.
export function rentalWindowError(start: unknown, end: unknown, duration: unknown, today: string): string | null {
  const first = dateDay(start);
  const last = dateDay(end);
  const current = dateDay(today);
  if (current === null) throw new RangeError('Invalid business date');
  if (first === null || last === null) return 'Rental dates must be valid YYYY-MM-DD dates';
  if (first < current || first > current + MAX_ADVANCE_DAYS) return 'Rental start must be today or within the next 7 days';
  if (last - first < 1 || last - first > MAX_RENTAL_DAYS) return 'Rental duration must be between 1 and 30 days';
  if (duration !== last - first) return 'Rental duration must equal the difference between the requested dates';
  return null;
}
