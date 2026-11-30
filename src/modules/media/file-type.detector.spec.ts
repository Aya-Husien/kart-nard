import { describe, expect, it } from 'vitest';
import { detectFileType } from './file-type.detector.js';

const buf = (...b: number[]) => Buffer.from(b);
const pad = (b: Buffer) => Buffer.concat([b, Buffer.alloc(16)]);

describe('detectFileType', () => {
  it('detects jpeg and png as IMAGE', () => {
    expect(detectFileType(pad(buf(0xff, 0xd8, 0xff)))).toEqual({ mediaType: 'IMAGE', ext: 'jpg' });
    expect(detectFileType(pad(buf(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)))?.ext).toBe('png');
  });
  it('detects webp, pdf, mp4', () => {
    expect(detectFileType(Buffer.from('RIFF\0\0\0\0WEBPVP8 '))?.ext).toBe('webp');
    expect(detectFileType(Buffer.from('%PDF-1.7'))?.mediaType).toBe('PDF');
    expect(detectFileType(Buffer.from('\0\0\0\x18ftypmp42'))?.mediaType).toBe('VIDEO');
  });
  it('rejects unknown, spoofed and tiny buffers', () => {
    expect(detectFileType(Buffer.from('<?php echo 1; ?>'))).toBeNull();
    expect(detectFileType(Buffer.alloc(0))).toBeNull();
    expect(detectFileType(buf(0xff))).toBeNull();
  });
});
it('treats mp4 brands as VIDEO but rejects HEIC/AVIF images', () => {
  expect(detectFileType(Buffer.from('\0\0\0\x18ftypisom'))?.mediaType).toBe('VIDEO');
  expect(detectFileType(Buffer.from('\0\0\0\x18ftypheic'))).toBeNull();
  expect(detectFileType(Buffer.from('\0\0\0\x18ftypavif'))).toBeNull();
});