import { describe, expect, it } from 'vitest';
import { resolveRange } from '../src/modules/statistics/statistics-query.dto.js';
import { ALL_SECTIONS, statisticsSql } from '../src/modules/statistics/statistics.sql.js';

const now = new Date('2026-12-02T21:15:00Z'); // Dec 3 in Damascus

describe('Statistics period validation', () => {
  it('uses Damascus date even across UTC midnight', () => {
    expect(resolveRange({}, now)).toMatchObject({ period:'month',from:'2026-12-01',to:'2026-12-03',to_exclusive:'2026-12-04' });
  });
  it('week is seven inclusive dates', () => {
    expect(resolveRange({period:'week'},now)).toMatchObject({from:'2026-11-27',to:'2026-12-03',bucket:'day'});
  });
  it('current calendar year and all-time buckets', () => {
    expect(resolveRange({period:'year'},now)).toMatchObject({from:'2026-01-01',bucket:'month'});
    expect(resolveRange({period:'all'},now)).toMatchObject({from:null,bucket:'year'});
  });
  it('same elapsed month days, clamped to previous month', () => {
    const end = resolveRange({},new Date('2026-03-31T12:00:00Z'));
    expect(end).toMatchObject({previous_from:'2026-02-01',previous_to_exclusive:'2026-03-01'});
  });
  it('allows valid leap day and same-day filter', () => {
    expect(resolveRange({period:'custom',from:'2024-02-29',to:'2024-02-29'},now)).toMatchObject({to_exclusive:'2024-03-01'});
  });
  it.each([
    {period:'custom',from:'2026-02-30',to:'2026-03-03'},
    {period:'custom',from:'2026-12-03',to:'2026-12-02'},
    {period:'custom',from:'2026-12-02',to:'2026-12-04'},
    {period:'custom',from:'2024-01-01',to:'2026-01-01'},
    {period:'custom',from:'2026-12-01'},
    {period:'month',from:'2026-11-01'},
    {period:'unknown'}, {limit:'0'}, {limit:'51'}, {limit:'1.5'}, {limit:'1e1'}, {limit:['1','2']},
  ])('rejects invalid filters %j', (query) => {
    expect(()=>resolveRange(query as Parameters<typeof resolveRange>[0],now)).toThrow();
  });
});
describe('Statistics SQL composition', () => {
  it('dashboard builds shared CTEs once and uses bound parameters', () => {
    const sql = statisticsSql(ALL_SECTIONS);
    expect(sql.match(/created_orders AS \(/g)).toHaveLength(1);
    expect(sql.match(/fulfilled_orders AS \(/g)).toHaveLength(1);
    expect(sql).toContain('$limit::int');
    expect(sql).toContain('$asOf::timestamptz');
    expect(sql).toContain('FROM fulfilled_orders');
  });
  it('excludes refundable deposits from dated and undated revenue', () => {
    const sql = statisticsSql(['overview', 'revenue']);
    expect(sql).toContain('(o.total_amount - o.security_deposit_total) AS total_amount');
    expect(sql).toContain('sum(total_amount - security_deposit_total)');
  });
  it('inventory does not calculate historical revenue', () => {
    const sql = statisticsSql(['inventory']);
    expect(sql).not.toContain('fulfilled_orders AS');
    expect(sql).not.toContain('revenue_buckets');
  });
});
