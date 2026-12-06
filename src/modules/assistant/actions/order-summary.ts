/** What the customer sees before confirming (also what the model is told). Plain values only. */
export interface OrderSummaryLine {
  game_id: number;
  name: string;
  quantity: number;
  unit_price: string;
  line_total: string;
  rental_fee: string;
  security_deposit_total: string;
  total_amount: string;
  rental_days?: number;
  start_date?: string;
  end_date?: string;
}

export interface OrderSummary {
  order_type: 'RENTAL' | 'PURCHASE';
  items: OrderSummaryLine[];
  address: string;
  coupon_code: string | null;
  subtotal: string;
  rental_fee: string;
  security_deposit_total: string;
  discount: string;
  total: string;
}

export interface PendingAction {
  draft_id: string;
  expires_in_seconds: number;
  summary: OrderSummary;
}
