import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsString, ValidateIf, Matches } from 'class-validator';

export const PERIODS = ['week', 'month', 'year', 'all', 'custom'] as const;
export type Period = (typeof PERIODS)[number];

export class StatisticsQueryDto {
  @ApiPropertyOptional({ enum: [...PERIODS], default: 'month' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsIn([...PERIODS])
  period?: Period;

  @ApiPropertyOptional({ type: String, example: '2026-11-01', description: 'Custom period only; inclusive.' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  from?: string;

  @ApiPropertyOptional({ type: String, example: '2026-11-30', description: 'Custom period only; inclusive.' })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  to?: string;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 50, default: 10 })
  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  @Matches(/^(?:[1-9]|[1-4]\d|50)$/)
  limit?: string;
}

const DAY = 86_400_000;
export const BUSINESS_ZONE = 'Asia/Damascus';
const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
export function businessDate(now: Date): string {
  const parts = formatter.formatToParts(now);
  return ['year', 'month', 'day'].map(k => parts.find(p => p.type === k)!.value).join('-');
}
function parseDay(value: unknown): Date {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') {
    throw new BadRequestException('Dates must be valid YYYY-MM-DD values');
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) {
    throw new BadRequestException('Dates must be valid YYYY-MM-DD values');
  }
  return date;
}
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
export interface StatisticsRange {
  period: Period;
  from: string | null;
  to: string;
  to_exclusive: string;
  bucket: 'day' | 'month' | 'year';
  limit: number;
  as_of: string;
  month_from: string;
  previous_from: string;
  previous_to_exclusive: string;
  today: string;
}
export function resolveRange(query: StatisticsQueryDto, now = new Date()): StatisticsRange {
  const period = query.period ?? 'month';
  if (!PERIODS.includes(period)) throw new BadRequestException('Invalid period');
  if (query.limit !== undefined && (typeof query.limit !== 'string' || !/^(?:[1-9]|[1-4]\d|50)$/.test(query.limit))) {
    throw new BadRequestException('limit must be an integer from 1 to 50');
  }
  const today = parseDay(businessDate(now));
  const month = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
  const previous = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
  const previousEnd = new Date(Math.min(month.getTime(), addDays(previous, today.getUTCDate()).getTime()));
  let from: Date | null;
  let to = today;
  if (period === 'custom') {
    from = parseDay(query.from);
    to = parseDay(query.to);
    if (from > to) throw new BadRequestException('from must not be after to');
    if (to > today) throw new BadRequestException('to cannot be in the future');
    if ((to.getTime() - from.getTime()) / DAY + 1 > 366) throw new BadRequestException('Custom period cannot exceed 366 days');
  } else {
    if (query.from !== undefined || query.to !== undefined) throw new BadRequestException('from and to are only allowed for custom period');
    from = period === 'week' ? addDays(today, -6) : period === 'month' ? month : period === 'year' ? new Date(Date.UTC(today.getUTCFullYear(), 0, 1)) : null;
  }
  const bucket = period === 'all' ? 'year' : period === 'year' ? 'month' : from && (to.getTime() - from.getTime()) / DAY >= 62 ? 'month' : 'day';
  return { period, from: from ? isoDay(from) : null, to: isoDay(to), to_exclusive: isoDay(addDays(to, 1)), bucket, limit: Number(query.limit ?? '10'), as_of: now.toISOString(), month_from: isoDay(month), previous_from: isoDay(previous), previous_to_exclusive: isoDay(previousEnd), today: isoDay(today) };
}
