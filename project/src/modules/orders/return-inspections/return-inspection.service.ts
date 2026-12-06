import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { OrderItemStatus } from '../../order-items/enums/order-item-status.enum.js';
import { OrderType } from '../enums/order-type.enum.js';
import type { OrderStatus } from '../enums/order-status.enum.js';
import { deriveOrderStatus } from '../order-policy.js';
import { OrdersRepository } from '../repositories/orders.repository.js';
import { OrderInventoryService } from '../services/order-inventory.service.js';
import { validateId } from '../validators/order.validator.js';
import type { CreateReturnInspectionDto } from './return-inspection.dto.js';
import { inspectionError, type ReturnCondition } from './return-inspection.policy.js';

interface LockedRental {
  id: number;
  start_date: Date;
  actual_return_date: Date | null;
  active_quantity: string;
}

export interface ReturnInspectionRecord {
  id: number;
  condition: ReturnCondition;
  notes: string | null;
  good_quantity: number;
  damaged_quantity: number;
  inspected_by: number;
  created_at: Date;
}

interface RecordedReturn extends ReturnInspectionRecord {
  actual_return_date: Date;
}

export interface ReturnInspectionResult {
  message: string;
  order_id: number;
  item_id: number;
  rental_id: number;
  actual_return_date: Date;
  status: OrderItemStatus;
  order_status: OrderStatus;
  return_inspection: ReturnInspectionRecord;
}

@Injectable()
export class ReturnInspectionService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: OrdersRepository,
    private readonly inventory: OrderInventoryService,
  ) { }

  async create(
    orderId: number,
    itemId: number,
    adminId: number,
    dto: CreateReturnInspectionDto,
  ): Promise<ReturnInspectionResult> {
    validateId(orderId);
    validateId(itemId);
    validateId(adminId);

    return this.db.transaction(
      { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED },
      async (transaction) => {
        // Same lock order as the status service: order -> item -> game -> rental -> inspection.
        const order = await this.repository.lockOrder(orderId, transaction);
        if (!order) throw new NotFoundException('Order not found');
        const item = await this.repository.lockItem(orderId, itemId, transaction);
        if (!item) throw new NotFoundException('Order item not found');
        if (item.item_type !== OrderType.RENTAL) {
          throw new ConflictException('Only rental items can have a return inspection');
        }
        if (item.status !== OrderItemStatus.DELIVERED) {
          throw new ConflictException('Only delivered rentals can be returned and inspected');
        }
        const error = inspectionError(dto, item.quantity);
        if (error) throw new BadRequestException(error);

        const game = await this.repository.lockGame(item.game_id, transaction);
        if (!game) throw new NotFoundException('Game not found');
        const [rental] = await this.db.query<LockedRental>(`
          SELECT r.id, r.start_date, r.actual_return_date,
                 (SELECT COALESCE(SUM(oi.quantity), 0)::text
                  FROM order_items oi
                  WHERE oi.game_id = $gameId AND oi.item_type = 'RENTAL'
                    AND oi.status = 'DELIVERED') AS active_quantity
          FROM rentals r WHERE r.order_item_id = $itemId FOR UPDATE OF r
        `, {
          bind: { itemId, gameId: game.id },
          type: QueryTypes.SELECT,
          transaction,
        });
        if (!rental) throw new ConflictException('Delivered item has no rental record');
        if (Number(rental.active_quantity) !== game.rented_quantity) {
          throw new ConflictException(`Inventory counters for game ${game.id} require reconciliation`);
        }

        const now = new Date();
        const returnedAt = rental.actual_return_date ?? now;
        if (!Number.isFinite(returnedAt.getTime()) ||
          returnedAt.getTime() < rental.start_date.getTime() || returnedAt.getTime() > now.getTime()) {
          throw new ConflictException('Invalid actual return date');
        }
        // Insert once. If an inspection already exists (legacy/manual workflow),
        // leave it untouched and let the existing PATCH COMPLETED flow finish it.
        const [record] = await this.db.query<RecordedReturn>(`
          WITH inspection AS (
            INSERT INTO return_inspections
              (rental_id, condition, notes, good_quantity, damaged_quantity, inspected_by)
            VALUES ($rentalId, $condition, $notes, $good, $damaged, $adminId)
            ON CONFLICT (rental_id) DO NOTHING
            RETURNING id, condition, notes, good_quantity, damaged_quantity, inspected_by, created_at
          )
          UPDATE rentals r SET actual_return_date = COALESCE(r.actual_return_date, $returnedAt)
          FROM inspection i WHERE r.id = $rentalId
          RETURNING i.id, i.condition, i.notes, i.good_quantity, i.damaged_quantity,
                    i.inspected_by, i.created_at, r.actual_return_date
        `, {
          bind: {
            rentalId: rental.id, condition: dto.condition, notes: dto.notes?.trim() || null,
            good: dto.good_quantity, damaged: dto.damaged_quantity, adminId, returnedAt,
          },
          type: QueryTypes.SELECT,
          transaction,
        });
        if (!record) throw new ConflictException('Return inspection already exists; use the completion status API');

        const { actual_return_date, ...inspection } = record;
        // Reuse the same completion rules, using the rows already locked/written in this transaction.
        await this.inventory.completeRental(item, transaction);
        
        await this.repository.updateItem(item, OrderItemStatus.COMPLETED, transaction);
        const orderStatus = deriveOrderStatus(await this.repository.itemStatuses(orderId, transaction));
        if (order.status !== orderStatus) {
          await this.repository.updateOrder(order, orderStatus, transaction);
        }
        return {
          message: 'Return inspection recorded and rental completed successfully',
          order_id: orderId,
          item_id: itemId,
          rental_id: rental.id,
          actual_return_date,
          status: OrderItemStatus.COMPLETED,
          order_status: orderStatus,
          return_inspection: inspection,
        };
      },
    );
  }
}
