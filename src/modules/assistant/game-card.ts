/**
 * A game the assistant recommends, shown by the frontend as a card under the reply.
 * Every value except `reason` is read from the database when the reply is built, so prices
 * and stock are never typed by the model.
 */
export interface GameCard {
  game_id: number;
  name: string;
  /** The game's main picture (absolute URL) or null when it has none. */
  image_url: string | null;
  /** The assistant's one line on why this game fits the customer (at most 60 characters). */
  reason: string;
  rental_price_per_day: string;
  purchase_price: string;
  available_quantity: number;
  min_players: number;
  max_players: number;
  play_duration_minutes: number;
  min_age: number;
  level_game: string;
}
