import type { MediaType } from './media.constants.js';

export interface DetectedFile {
  mediaType: MediaType;
  ext: string;
}

const at = (b: Buffer, bytes: number[], offset = 0) => b.length >= offset + bytes.length && bytes.every((v, i) => b[offset + i] === v);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const VIDEO_BRANDS = ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V '];
export function detectFileType(b: Buffer): DetectedFile | null {
  if (at(b, [0xff, 0xd8, 0xff])) return { mediaType: 'IMAGE', ext: 'jpg' };
  if (at(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mediaType: 'IMAGE', ext: 'png' };
  if (at(b, ascii('GIF8'))) return { mediaType: 'IMAGE', ext: 'gif' };
  if (at(b, ascii('RIFF')) && at(b, ascii('WEBP'), 8)) return { mediaType: 'IMAGE', ext: 'webp' };
  if (at(b, ascii('%PDF-'))) return { mediaType: 'PDF', ext: 'pdf' };
 if (at(b, ascii('ftyp'), 4) && VIDEO_BRANDS.includes(b.subarray(8, 12).toString('ascii'))) {
  return { mediaType: 'VIDEO', ext: 'mp4' };
}
  if (at(b, [0x1a, 0x45, 0xdf, 0xa3])) return { mediaType: 'VIDEO', ext: 'webm' };
  return null;
}