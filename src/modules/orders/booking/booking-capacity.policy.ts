import type { AvailabilityRow, InventoryRow } from '../types/order.types.js';

function nonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

// Active rentals are already included in peak_reserved; never subtract rented_quantity twice.
export function availabilityError(
  game: InventoryRow,
  reservation: AvailabilityRow | undefined,
  quantity: number,
): string | null {
  if (!reservation || !nonNegativeInteger(game.stock_quantity) ||
      !nonNegativeInteger(game.rented_quantity) ||
      !nonNegativeInteger(Number(reservation.active_quantity)) ||
      !nonNegativeInteger(Number(reservation.peak_reserved)) ||
      !nonNegativeInteger(Number(reservation.dispatched_quantity)) ||
      Number(reservation.active_quantity) !== game.rented_quantity ||
      game.stock_quantity < game.rented_quantity ||
      !Number.isSafeInteger(quantity) || quantity <= 0) {
    return `Inventory counters for game ${game.id} require reconciliation`;
  }
  if (game.stock_quantity - Number(reservation.peak_reserved) < quantity) {
    return `Insufficient stock for game ${game.id} during the requested period`;
  }
  return null;
}

// Scheduled returns are forecasts; physical dispatch/receipt must still have actual stock.
export function hasPhysicalStock(game: InventoryRow, reservation: AvailabilityRow, quantity: number): boolean {
  const dispatched = Number(reservation.dispatched_quantity);
  return nonNegativeInteger(game.stock_quantity) &&
    nonNegativeInteger(game.rented_quantity) && nonNegativeInteger(dispatched) &&
    Number.isSafeInteger(quantity) && quantity > 0 &&
    game.stock_quantity - game.rented_quantity - dispatched >= quantity;
}
