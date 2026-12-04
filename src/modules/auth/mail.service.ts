import { Injectable, Logger } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import nodemailer from 'nodemailer';
import { isolatedOtpTestDatabase, OTP_TTL_MINUTES } from './otp/otp.config.js';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is missing`);
  return value;
}

function transportOptions(testMode: boolean) {
  const timeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 };
  if (testMode) {
    const port = Number(process.env.OTP_E2E_SMTP_PORT ?? 1);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid OTP test SMTP port');
    // Never use real credentials or SMTP hosts in integration tests.
    return { ...timeouts, host: '127.0.0.1', port, secure: false, ignoreTLS: true };
  }
  const port = Number(process.env.SMTP_PORT ?? 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid SMTP_PORT');
  const secure = process.env.SMTP_SECURE === 'true';
  return { ...timeouts, host: required('SMTP_HOST'), port, secure, requireTLS: !secure,
    auth: { user: required('SMTP_USER'), pass: required('SMTP_PASS') } };
}

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly testMode = Boolean(isolatedOtpTestDatabase());
  private readonly from = this.testMode ? 'otp-test@example.com' : required('MAIL_FROM');
  private readonly options = transportOptions(this.testMode);

  private async createTransport(reminder = false) {
    if (this.testMode) {
      if (!reminder) return nodemailer.createTransport(this.options);
      // Dedicated local SMTP sink; never reuse OTP tests' port or real credentials.
      const port = Number(process.env.RENTAL_REMINDER_E2E_SMTP_PORT ?? 0);
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid reminder test SMTP port');
      return nodemailer.createTransport({ ...this.options, port });
    }

    // Use the OS resolver, not Nodemailer's DNS resolver (which can time out on VPNs).
    // Resolve on each delivery attempt so SMTP address changes do not leave a stale IP.
    const hostname = this.options.host;
    const { address } = await lookup(hostname, { family: 4 });
    return nodemailer.createTransport({
      ...this.options,
      host: address,
      tls: { servername: hostname, rejectUnauthorized: true },
    });
  }

  async sendRentalReminder(email: string, subject: string, text: string): Promise<void> {
    try {
      const transporter = await this.createTransport(true);
      try {
        const info = await transporter.sendMail({ from: this.from, to: email, subject, text });
        if (!info.accepted.length) throw new Error('SMTP rejected recipient');
      } finally {
        transporter.close();
      }
    } catch {
      throw new Error('Rental reminder SMTP delivery failed');
    }
  }

  async sendVerificationCode(email: string, otp: string): Promise<void> {
    // No pool: each send owns its transport and can close it without affecting other workers.
    try {
      const transporter = await this.createTransport();
      try {
        const info = await transporter.sendMail({
          from: this.from, to: email, subject: 'Kart Nard - Verify your email',
          text: `Your verification code is ${otp}. It expires ${OTP_TTL_MINUTES} minutes after it was requested. If you did not request it, ignore this email.`,
        });
        if (!info.accepted.length) throw new Error('SMTP rejected recipient');
        this.logger.log('OTP email accepted by SMTP');
      } finally {
        transporter.close();
      }
    } catch {
      // Do not leak recipient, credentials, OTP, message body or SMTP response into job logs.
      throw new Error('OTP SMTP delivery failed');
    }
  }
}
