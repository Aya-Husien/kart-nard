export const CAFE_BOOKING_DURATION_MINUTES = 180;
export const CAFE_BOOKING_TIME_ZONE = 'Asia/Damascus';

export const CAFE_RESERVATION_STATUSES = [
  'CONFIRMED',
  'CANCELLED',
  'COMPLETED',
] as const;

export type CafeReservationStatus =
  (typeof CAFE_RESERVATION_STATUSES)[number];
