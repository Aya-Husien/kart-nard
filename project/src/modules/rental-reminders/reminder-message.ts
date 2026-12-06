import type { ReminderMessage } from './reminder.repository.js';

export function reminderEmail(row: ReminderMessage): { subject: string; text: string } {
  const item = `Order #${row.order_id}\nGame: ${row.game_name}\nQuantity: ${row.quantity}`;
  if (row.kind === 'DELIVERING') return {
    subject: 'Kart Nard - Your game is on the way', text: `${item}\nYour item is out for delivery.`,
  };
  if (row.kind === 'PICKUP') return {
    subject: 'Kart Nard - Rental delivery reminder', text: `${item}\nYour scheduled receipt date is ${row.event_date} (Damascus time).`,
  };
  return { subject: 'Kart Nard - Rental return reminder', text: `${item}\nYour rental ends on ${row.event_date} (Damascus time). Please arrange its return.` };
}
