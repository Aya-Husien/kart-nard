// src/games/game-availability.ts
import type { Game } from './game.model.js';

/** المتاح للعميل. الـ CHECK بالـ DB (rented <= stock) بيضمن إنو الناتج >= 0 */
export const availableQuantity = (g: Pick<Game, 'stock_quantity' | 'rented_quantity'>): number =>
  g.stock_quantity - g.rented_quantity;