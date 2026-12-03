export const MEDIA_OWNER_TYPES = ['GAME', 'CAFE', 'CAFE_APPLICATION'] as const;
export const MEDIA_TYPES = ['IMAGE', 'VIDEO', 'PDF'] as const;
export type MediaOwnerType = (typeof MEDIA_OWNER_TYPES)[number];
export type MediaType = (typeof MEDIA_TYPES)[number];
