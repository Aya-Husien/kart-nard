import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { BullModule } from '@nestjs/bullmq';
import { ThrottlerModule } from '@nestjs/throttler';
import { User } from '../users/models/user.model.js';
import { Role } from '../roles/models/role.model.js';
import { VerificationCode } from './models/verification-code.model.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { VerificationService } from './verification.service.js';
import { MailService } from './mail.service.js';
import { SessionGuard } from './guards/session.guard.js';
import { OtpCrypto } from './otp/otp.crypto.js';
import { OtpDeliveryService } from './otp/otp-delivery.service.js';
import { OtpEmailProcessor } from './otp/otp-email.processor.js';
import { isolatedOtpTestDatabase, otpTestQueueOptions, OTP_QUEUE } from './otp/otp.config.js';

@Module({
  imports: [
    SequelizeModule.forFeature([User, Role, VerificationCode]),
    // Use the application's existing default BullMQ root configuration in production.
    BullModule.registerQueueAsync({
      name: OTP_QUEUE,
      useFactory: () => {
        const database = isolatedOtpTestDatabase();
        return database ? otpTestQueueOptions(database) : {};
      },
    }),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 60 }]),
  ],
  controllers: [AuthController],
  providers: [AuthService, VerificationService, MailService, SessionGuard, OtpCrypto, OtpDeliveryService, OtpEmailProcessor],
  exports: [AuthService, SessionGuard, MailService],
})
export class AuthModule { }
