import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { BUSINESS_ZONE, resolveRange, type StatisticsQueryDto } from './statistics-query.dto.js';
import { statisticsSql, type Section } from './statistics.sql.js';

export interface StatisticsResponse {
  message: string;
  period: { type: string; from: string | null; to: string; timezone: string; bucket: string; as_of: string };
  comparison_period?: { current_from: string; current_to: string; previous_from: string; previous_to: string };
  data: Record<string, unknown>;
}

@Injectable()
export class StatisticsService {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  async get(query: StatisticsQueryDto, sections: readonly Section[]): Promise<StatisticsResponse> {
    const range = resolveRange(query);
    const sql = statisticsSql(sections);
    const values: Record<string, string | number | null> = {
      from: range.from, to: range.to, toExclusive: range.to_exclusive, asOf: range.as_of,
      monthFrom: range.month_from, previousFrom: range.previous_from,
      previousTo: range.previous_to_exclusive, today: range.today, bucket: range.bucket, limit: range.limit,
    };
    const bind = Object.fromEntries([...new Set([...sql.matchAll(/\$([a-zA-Z][a-zA-Z0-9]*)/g)].map(m => m[1]!))].map(k => [k, values[k]]));
    // One consistent statement snapshot, no write locks, bounded query time.
    try {
      return await this.db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, async transaction => {
        await this.db.query("SET LOCAL statement_timeout = '5000ms'", { transaction });
        const [row] = await this.db.query<{ data: Record<string, unknown> }>(sql, { type: QueryTypes.SELECT, bind, transaction });
        if (!row) throw new ServiceUnavailableException('Statistics temporarily unavailable');
        const response: StatisticsResponse = {
          message: 'Statistics retrieved successfully',
          period: { type: range.period, from: range.from, to: range.to, timezone: BUSINESS_ZONE, bucket: range.bucket, as_of: range.as_of },
          data: row.data,
        };
        if (sections.includes('overview')) {
          const prevEnd = new Date(`${range.previous_to_exclusive}T00:00:00Z`);
          prevEnd.setUTCDate(prevEnd.getUTCDate() - 1);
          response.comparison_period = { current_from: range.month_from, current_to: range.today, previous_from: range.previous_from, previous_to: prevEnd.toISOString().slice(0, 10) };
        }
        return response;
      });
    } catch (error) {
      const e = error as { parent?: { code?: string }; original?: { code?: string } };
      if (e?.parent?.code === '57014' || e?.original?.code === '57014') {
        throw new ServiceUnavailableException('Statistics query timed out; choose a shorter period');
      }
      throw error;
    }
  }
}
