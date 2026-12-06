import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';

@Controller('health')
export class HealthController {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  @Get()
  async check(): Promise<{ status: 'ok' }> {
    try {
      await this.db.authenticate();
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok' };
  }
}
