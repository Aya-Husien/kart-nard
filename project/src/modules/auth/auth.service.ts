import {
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { UniqueConstraintError } from 'sequelize';
import { hash, verify, argon2id } from 'argon2';
import { User } from '../users/models/user.model.js';
import { Role } from '../roles/models/role.model.js';
import { VerificationService } from './verification.service.js';
import { OtpDeliveryService } from './otp/otp-delivery.service.js';
import type { RegisterDto } from './dto/register.dto.js';
import type { LoginDto } from './dto/login.dto.js';
import { UserStatus } from '../users/enums/user-status.enum.js';

@Injectable()
export class AuthService {
  constructor(
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(User) private readonly users: typeof User,
    @InjectModel(Role) private readonly roles: typeof Role,
    private readonly verification: VerificationService,
    private readonly delivery: OtpDeliveryService,
  ) {}

  async register(dto: RegisterDto) {
    const existingUser = await this.users.findOne({
      where: { email: dto.email },
      attributes: ['id'],
    });

    if (existingUser) {
      throw new ConflictException('Email is already registered');
    }

    const password = await hash(dto.password, { type: argon2id });

    try {
      const codeId = await this.sequelize.transaction(async (transaction) => {
        const role = await this.roles.findOne({
          where: { name: 'CUSTOMER' },
          attributes: ['id'],
          transaction,
        });

        if (!role) {
          throw new InternalServerErrorException(
            'Customer role is not configured',
          );
        }

        const user = await this.users.create(
          {
            name: dto.name,
            email: dto.email,
            password,
            phone: dto.phone,
            role_id: role.id,
            status: UserStatus.INACTIVE,
            email_verified_at: null,
          },
          { transaction },
        );

        return this.verification.issue(user.id, transaction);
      });

      // Publish only after the managed transaction commits successfully.
      this.delivery.enqueueNow(codeId);

      return {
        message: 'Registration successful. Check your email.',
        user: null,
      };
    } catch (error) {
      if (error instanceof UniqueConstraintError) {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }

  async login(dto: LoginDto) {
    const user = await this.users.findOne({
      where: { email: dto.email },
      include: [Role],
    });
    if (!user) {
      // Similar password-processing cost for unknown accounts.
      await hash(dto.password, { type: argon2id });
      throw new UnauthorizedException('Invalid email or password');
    }
    if (!(await verify(user.password, dto.password)))
      throw new UnauthorizedException('Invalid email or password');
    // A new account stays INACTIVE until its email code is entered. Check that first, so the
    // app can send the person to the code page (same accounts the resend endpoint accepts).
    if (!user.email_verified_at &&
        (user.status === UserStatus.INACTIVE || user.status === UserStatus.ACTIVE))
      throw new ForbiddenException({ code: 'EMAIL_NOT_VERIFIED', message: 'Email verification required' });
    if (user.status !== UserStatus.ACTIVE)
      throw new ForbiddenException('Account is not active');
    if (!user.email_verified_at)
      throw new ForbiddenException('Email verification required');
    return this.publicUser(user);
  }

  async currentUser(userId: number) {
    const user = await this.users.findByPk(userId, { include: [Role] });
    if (!user || user.status !== UserStatus.ACTIVE || !user.email_verified_at)
      throw new UnauthorizedException();
    return this.publicUser(user);
  }

  private publicUser(user: User) {
    return {
      id: user.id,
      name: user.name,
      role: user.role.name,
      email: user.email,
      phone: user.phone,
    };
  }
}
