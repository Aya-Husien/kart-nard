export const toPublicUrl = (path: string): string =>
  `${(process.env.MEDIA_BASE_URL ?? 'http://localhost:3000/uploads').replace(/\/$/, '')}/${path}`;