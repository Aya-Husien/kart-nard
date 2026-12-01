import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { AuthService } from '../../auth/auth.service.js';
import { sessionUserId } from '../interaction-policy.js';

@Injectable()
export class CustomerInteractionsGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = await this.auth.currentUser(sessionUserId(context.switchToHttp().getRequest<Request>()));
    if (user.role !== 'CUSTOMER') throw new ForbiddenException('Customer access required');
    return true;
  }
}

@Injectable()
export class AdminInteractionsGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const user = await this.auth.currentUser(sessionUserId(context.switchToHttp().getRequest<Request>()));
    if (user.role !== 'ADMIN') throw new ForbiddenException('Admin access required');
    return true;
  }
}
