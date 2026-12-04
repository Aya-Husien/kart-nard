import { createCipheriv, createDecipheriv, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { OTP_PURPOSE } from './otp.config.js';

@Injectable()
export class OtpCrypto {
  private readonly secret: string;
  private readonly deliveryKey: Buffer;

  constructor() {
    const secret = process.env.OTP_SECRET;
    if (!secret || secret.length < 32) throw new Error('OTP_SECRET must have at least 32 characters');
    this.secret = secret;
    this.deliveryKey = createHmac('sha256', secret).update('kart-nard:otp-delivery:v1').digest();
  }

  digest(userId: number, otp: string): string {
    // Preserve the existing hash format so codes issued before deployment still work.
    return createHmac('sha256', this.secret).update(`${OTP_PURPOSE}:${userId}:${otp}`).digest('hex');
  }

  matches(userId: number, otp: string, hash: string): boolean {
    const expected = Buffer.from(hash, 'hex');
    const actual = Buffer.from(this.digest(userId, otp), 'hex');
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  generate(userId: number, previousHash?: string): string {
    let otp: string;
    do { otp = randomInt(0, 1_000_000).toString().padStart(6, '0'); }
    while (previousHash && this.matches(userId, otp, previousHash));
    return otp;
  }

  private aad(userId: number, hash: string): Buffer {
    return Buffer.from(`${OTP_PURPOSE}:${userId}:${hash}`);
  }

  seal(userId: number, otp: string, hash: string): string {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.deliveryKey, iv);
    cipher.setAAD(this.aad(userId, hash));
    const encrypted = Buffer.concat([cipher.update(otp, 'utf8'), cipher.final()]);
    return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
  }

  open(userId: number, hash: string, payload: string): string {
    const [version, ivText, tagText, encryptedText, ...extra] = payload.split('.');
    if (version !== 'v1' || !ivText || !tagText || !encryptedText || extra.length) throw new Error('Invalid OTP delivery payload');
    const iv = Buffer.from(ivText, 'base64url');
    const tag = Buffer.from(tagText, 'base64url');
    if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid OTP delivery payload');
    const decipher = createDecipheriv('aes-256-gcm', this.deliveryKey, iv);
    decipher.setAAD(this.aad(userId, hash));
    decipher.setAuthTag(tag);
    const otp = Buffer.concat([decipher.update(Buffer.from(encryptedText, 'base64url')), decipher.final()]).toString('utf8');
    if (!/^\d{6}$/.test(otp) || !this.matches(userId, otp, hash)) throw new Error('Invalid OTP delivery payload');
    return otp;
  }
}
