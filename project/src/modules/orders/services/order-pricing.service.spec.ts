import { describe, expect, it } from 'vitest';
import { OrderPricingService } from './order-pricing.service.js';
import { OrderType } from '../enums/order-type.enum.js';
import { itemPricing, pricingData } from '../mappers/order.mapper.js';
import type { GameRow } from '../types/order.types.js';

const service = new OrderPricingService();
const game = (id: number, price: string): GameRow => ({
  id, name: `Game ${id}`, status: 'ACTIVE', stock_quantity: 5, rented_quantity: 0,
  purchase_price: '25.00', rental_price_per_day: price,
});
const rental = (game_id: number, quantity: number, rental_duration: number) => ({ game_id, quantity, rental_duration, requested_start_date: '2026-12-06', requested_end_date: `2026-12-${String(6 + rental_duration).padStart(2, '0')}` });

describe('Order pricing', () => {
  it('uses exact cents; security deposit is 25% of the full rental subtotal', () => {
    const games = new Map([[1, game(1, '2.50')], [2, game(2, '2.50')]]);
    const { rows, total, depositTotal } = service.calculate({ order_type: OrderType.RENTAL, items: [rental(1, 2, 3), rental(2, 1, 4)] }, games);
    expect(total).toBe(2500n);
    expect(depositTotal).toBe(625n);
    expect(itemPricing(rows[0]!)).toMatchObject({ rental_fee: 15, security_deposit_total: 3.75, total_amount: 18.75 });
    expect(pricingData(OrderType.RENTAL, total, depositTotal, 200n)).toEqual({ items_subtotal: 25, rental_fee: 25, security_deposit_total: 6.25, discount_amount: 2, total_amount: 29.25 });
  });
  it('charges 50 on two copies at 100 per day; duration scales both fees', () => {
    const games = new Map([[1, game(1, '100.00')]]);
    const oneDay = service.calculate({ order_type: OrderType.RENTAL, items: [rental(1, 2, 1)] }, games);
    expect(oneDay.total).toBe(20000n);
    expect(oneDay.depositTotal).toBe(5000n);
    expect(itemPricing(oneDay.rows[0]!)).toMatchObject({ unit_price: 100, rental_fee: 200, security_deposit_total: 50, total_amount: 250 });
    const threeDays = service.calculate({ order_type: OrderType.RENTAL, items: [rental(1, 2, 3)] }, games);
    expect(threeDays.total).toBe(60000n);
    expect(threeDays.depositTotal).toBe(15000n);
  });
  it('rounds half cents once per item and sums the rounded amounts', () => {
    const games = new Map([[1, game(1, '0.02')], [2, game(2, '0.02')]]);
    const { rows, depositTotal } = service.calculate({ order_type: OrderType.RENTAL, items: [rental(1, 1, 1), rental(2, 1, 1)] }, games);
    expect(depositTotal).toBe(2n);
    expect(rows.map(row => row.security_deposit_total)).toEqual(['0.01', '0.01']);
  });
  it('does not charge deposits on purchases', () => {
    const { rows, total, depositTotal } = service.calculate({ order_type: OrderType.PURCHASE, items: [{ game_id: 1, quantity: 2 }] }, new Map([[1, game(1, '2.50')]]));
    expect(total).toBe(5000n);
    expect(depositTotal).toBe(0n);
    expect(itemPricing(rows[0]!)).toMatchObject({ rental_fee: 0, security_deposit_total: 0, total_amount: 50 });
  });
  it('rejects amounts beyond DECIMAL(12,2) rather than overflowing', () => {
    expect(() => service.calculate({ order_type: OrderType.RENTAL, items: [rental(1, 2, 1)] }, new Map([[1, game(1, '9999999999.99')]]))).toThrow('Order amount exceeds supported range');
  });
  it('keeps the whole deposit payable even with a full rental discount', () => {
    expect(pricingData(OrderType.RENTAL, 1000n, 250n, 1000n)).toMatchObject({ total_amount: 2.5, discount_amount: 10, security_deposit_total: 2.5 });
  });
});
