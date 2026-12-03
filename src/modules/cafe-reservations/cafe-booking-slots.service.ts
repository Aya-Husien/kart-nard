import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Cafe } from '../cafe/cafe.model.js';
import { CafeBookingSlot } from './models/cafe-booking-slot.model.js';
import { UpdateCafeBookingSlotsDto } from './dto/update-cafe-booking-slots.dto.js';

@Injectable()
export class CafeBookingSlotsService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Cafe) private readonly cafeModel: typeof Cafe,
    @InjectModel(CafeBookingSlot) private readonly slotModel: typeof CafeBookingSlot,
  ) {}

  async list(cafeId: number) {
    const cafe = await this.cafeModel.findByPk(cafeId, { attributes: ['id'] });
    if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });

    const slots = await this.slotModel.findAll({
      where: { cafe_id: cafeId },
      order: [['start_time', 'ASC']],
    });

    return {
      cafe_id: cafeId,
      slots: slots.map((slot) => slot.start_time.slice(0, 5)),
    };
  }

  async replace(cafeId: number, dto: UpdateCafeBookingSlotsDto) {
    const normalized = [...new Set(dto.slots)].sort();
    if (normalized.length !== dto.slots.length) {
      throw new BadRequestException({
        code: 'DUPLICATE_BOOKING_SLOT',
        message: 'Booking start times must be unique',
      });
    }

    return this.db.transaction(async (transaction) => {
      const cafe = await this.cafeModel.findByPk(cafeId, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });

      await this.slotModel.destroy({ where: { cafe_id: cafeId }, transaction });
      if (normalized.length) {
        await this.slotModel.bulkCreate(
          normalized.map((start_time) => ({ cafe_id: cafeId, start_time })),
          { transaction, validate: true },
        );
      }

      return { cafe_id: cafeId, slots: normalized };
    });
  }
}
