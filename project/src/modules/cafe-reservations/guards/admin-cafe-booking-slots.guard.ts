import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import '../../auth/session.types.js';
import { AuthService } from '../../auth/auth.service.js';

@Injectable()
export class AdminCafeBookingSlotsGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const userId = context.switchToHttp().getRequest<Request>().session?.userId;
    if (!userId) throw new UnauthorizedException();

    const user = await this.auth.currentUser(userId);
    if (user.role !== 'ADMIN') {
      throw new ForbiddenException('Admin access required');
    }

    return true;
  }
}
