export const CAFE_STATUSES = ['ACTIVE', 'INACTIVE'] as const;
export type CafeStatus = (typeof CAFE_STATUSES)[number];
