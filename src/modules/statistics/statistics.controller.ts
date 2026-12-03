import { Controller, Get, Query, UseGuards, UsePipes, ValidationPipe } from '@nestjs/common';
import { ApiBadRequestResponse, ApiCookieAuth, ApiForbiddenResponse, ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AdminOrdersGuard } from '../orders/guards/order-role.guard.js';
import { StatisticsQueryDto } from './statistics-query.dto.js';
import { StatisticsService, type StatisticsResponse } from './statistics.service.js';
import { ALL_SECTIONS } from './statistics.sql.js';

@ApiTags('Admin Statistics')
@ApiCookieAuth()
@ApiUnauthorizedResponse({ description: 'Session required' })
@ApiForbiddenResponse({ description: 'Admin access required' })
@ApiBadRequestResponse({ description: 'Invalid period, dates or limit' })
@ApiServiceUnavailableResponse({ description: 'Statistics query timeout' })
@ApiOkResponse({ description: 'Statistics retrieved successfully' })
@UseGuards(AdminOrdersGuard)
@UsePipes(new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true, transformOptions: { enableImplicitConversion: false } }))
@Controller('admin/statistics')
export class StatisticsController {
  constructor(private readonly statistics: StatisticsService) {}

  @Get('dashboard')
  @ApiOperation({ summary: 'All dashboard metrics in one consistent response' })
  dashboard(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ALL_SECTIONS);
  }

  @Get('overview')
  @ApiOperation({ summary: 'Order counts, executed sales/rentals and month comparison' })
  overview(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ['overview']);
  }

  @Get('revenue')
  @ApiOperation({ summary: 'Revenue chart with zero-filled date buckets' })
  revenue(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ['revenue']);
  }

  @Get('top-games')
  @ApiOperation({ summary: 'Top sold/rented games, categories and customers' })
  topGames(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ['top_games']);
  }

  @Get('orders')
  @ApiOperation({ summary: 'Created orders by current status in selected period' })
  orders(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ['orders']);
  }

  @Get('inventory')
  @ApiOperation({ summary: 'Current inventory and overdue rentals (not historical)' })
  inventory(@Query() query: StatisticsQueryDto): Promise<StatisticsResponse> {
    return this.statistics.get(query, ['inventory']);
  }
}
