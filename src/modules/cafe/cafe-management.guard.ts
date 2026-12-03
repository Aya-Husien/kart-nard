import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import type { Request } from 'express';
import '../auth/session.types.js';
import { AuthService } from '../auth/auth.service.js';
import { Cafe } from './cafe.model.js';

@Injectable()
export class CafeOwnerOrAdminGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    @InjectModel(Cafe) private readonly cafes: typeof Cafe,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const userId = request.session?.userId;
    if (!userId) throw new UnauthorizedException();

    const cafeId = Number(request.params.id);
    if (!Number.isSafeInteger(cafeId) || cafeId <= 0) {
      throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });
    }

    const user = await this.auth.currentUser(userId);
    const cafe = await this.cafes.findByPk(cafeId, { attributes: ['id', 'user_id'] });
    if (!cafe) {
      throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });
    }

    if (user.role !== 'ADMIN' && !(user.role === 'CUSTOMER' && cafe.user_id === userId)) {
      throw new ForbiddenException('Only the cafe owner or an admin can manage this cafe');
    }

    return true;
  }
}
