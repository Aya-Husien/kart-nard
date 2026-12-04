import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { Transaction } from 'sequelize';
import { User } from '../users/models/user.model.js';
import { UserStatus } from '../users/enums/user-status.enum.js';
import { VerificationCode } from './models/verification-code.model.js';
import { OtpCrypto } from './otp/otp.crypto.js';
import { OtpDeliveryService } from './otp/otp-delivery.service.js';
import { OTP_PURPOSE, OTP_TTL_MS, OTP_RESEND_MS, OTP_MAX_ATTEMPTS } from './otp/otp.config.js';

@Injectable()
export class VerificationService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(User) private readonly users: typeof User,
    @InjectModel(VerificationCode) private readonly codes: typeof VerificationCode,
    private readonly crypto: OtpCrypto,
    private readonly delivery: OtpDeliveryService,
  ) {}

  // Registration creates a new user; resend holds the existing user's row lock.
  // The pending encrypted delivery record commits atomically with the OTP hash.
  async issue(userId: number, transaction: Transaction, previousHash?: string): Promise<number> {
    const now = new Date();
    if (previousHash !== undefined) {
      await this.codes.update(
        { invalidated_at: now, delivery_payload: null, delivery_next_at: null },
        { where: { user_id: userId, type: OTP_PURPOSE, used_at: null, invalidated_at: null }, transaction },
      );
    }
    const otp = this.crypto.generate(userId, previousHash);
    const codeHash = this.crypto.digest(userId, otp);
    const code = await this.codes.create({
      user_id: userId, type: OTP_PURPOSE, code_hash: codeHash,
      expires_at: new Date(now.getTime() + OTP_TTL_MS), attempts: 0,
      created_at: now,
      delivery_payload: this.crypto.seal(userId, otp, codeHash), delivery_next_at: now, delivery_attempts: 0,
    }, { transaction });
    return code.id;
  }

  // ACTIVE + unverified is accepted only for accounts created before the status fix.
  // Verified inactive accounts and suspended accounts are never activated by OTP.
  async resend(email: string) {
    const codeId = await this.sequelize.transaction(async (transaction) => {
      const user = await this.users.findOne({
        where: { email }, attributes: ['id', 'email_verified_at', 'status'],
        transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!user || user.email_verified_at ||
          (user.status !== UserStatus.INACTIVE && user.status !== UserStatus.ACTIVE)) return;
      const latest = await this.codes.findOne({
        where: { user_id: user.id, type: OTP_PURPOSE }, attributes: ['code_hash', 'created_at'],
        order: [['created_at', 'DESC'], ['id', 'DESC']], transaction,
      });
      if (latest && Date.now() - latest.created_at.getTime() < OTP_RESEND_MS) return;
      return this.issue(user.id, transaction, latest?.code_hash);
    });
    if (codeId !== undefined) this.delivery.enqueueNow(codeId);
    return { message: 'If eligible, a verification email will be sent.' };
  }

  async verify(email: string, otp: string): Promise<number> {
    const userId = await this.sequelize.transaction(async (transaction) => {
      const user = await this.users.findOne({
        where: { email }, attributes: ['id', 'status', 'email_verified_at'],
        transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!user || user.email_verified_at ||
          (user.status !== UserStatus.INACTIVE && user.status !== UserStatus.ACTIVE)) return null;
      const code = await this.codes.findOne({
        where: { user_id: user.id, type: OTP_PURPOSE, used_at: null, invalidated_at: null },
        attributes: ['id', 'code_hash', 'expires_at', 'attempts'], transaction, lock: transaction.LOCK.UPDATE,
      });
      if (!code || code.expires_at.getTime() <= Date.now() || code.attempts >= OTP_MAX_ATTEMPTS) return null;
      if (!this.crypto.matches(user.id, otp, code.code_hash)) {
        const attempts = code.attempts + 1;
        await code.update({
          attempts,
          ...(attempts >= OTP_MAX_ATTEMPTS ? { invalidated_at: new Date(), delivery_payload: null, delivery_next_at: null } : {}),
        }, { transaction });
        return null; // Commit the failed attempt before throwing outside the transaction.
      }
      await user.update({ status: UserStatus.ACTIVE, email_verified_at: new Date() }, { transaction });
      await code.destroy({ transaction });
      return user.id;
    });
    if (userId === null) throw new BadRequestException('Invalid or expired verification code');
    return userId;
  }
}
