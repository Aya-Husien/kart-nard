import { QueryTypes, type QueryInterface } from 'sequelize';
import { cafes } from './cafes.seeder.js';
import { CAFE_BOOKING_DURATION_MINUTES } from '../../src/modules/cafe-reservations/cafe-reservation.constants.js';

interface SeederContext {
  context: QueryInterface;
}

interface CafeScheduleRow {
  id: number;
  phone: string;
  opens_at: string;
  closes_at: string;
}

interface ExistingSlotRow {
  cafe_id: number;
}

function toMinutes(value: string): number {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.\d+)?)?$/.exec(
    value,
  );

  if (!match) {
    throw new Error(`Invalid PostgreSQL TIME value: "${value}"`);
  }

  return Number(match[1]) * 60 + Number(match[2]);
}

function toTimeString(totalMinutes: number): string {
  const minutesOfDay = totalMinutes % (24 * 60);
  const hours = Math.floor(minutesOfDay / 60);
  const minutes = minutesOfDay % 60;

  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00`;
}

/**
 * Creates daily start times from opening time, every 180 minutes.
 * A booking is included only when its full duration fits before closing.
 * Closing times less than or equal to opening time are treated as next day.
 */
function buildSlots(opensAt: string, closesAt: string): string[] {
  const openingMinutes = toMinutes(opensAt);
  let closingMinutes = toMinutes(closesAt);

  if (closingMinutes <= openingMinutes) {
    closingMinutes += 24 * 60;
  }

  const slots: string[] = [];

  for (
    let start = openingMinutes;
    start + CAFE_BOOKING_DURATION_MINUTES <= closingMinutes;
    start += CAFE_BOOKING_DURATION_MINUTES
  ) {
    slots.push(toTimeString(start));
  }

  return [...new Set(slots)];
}

export async function up({ context }: SeederContext): Promise<void> {
  const seededPhones = cafes.map((cafe) => cafe.phone);

  const seededCafes = await context.sequelize.query<CafeScheduleRow>(
    `SELECT id, phone, opens_at, closes_at
       FROM cafes
      WHERE phone IN (:phones)
      ORDER BY id ASC`,
    {
      replacements: { phones: seededPhones },
      type: QueryTypes.SELECT,
    },
  );

  if (seededCafes.length !== cafes.length) {
    const foundPhones = new Set(seededCafes.map((cafe) => cafe.phone));
    const missingPhones = seededPhones.filter(
      (phone) => !foundPhones.has(phone),
    );

    throw new Error(
      `Run cafes seeder first. Missing seeded cafes: ${missingPhones.join(', ')}`,
    );
  }

  const cafeIds = seededCafes.map((cafe) => cafe.id);

  const existingSlots = await context.sequelize.query<ExistingSlotRow>(
    `SELECT DISTINCT cafe_id
       FROM cafe_booking_slots
      WHERE cafe_id IN (:cafeIds)`,
    {
      replacements: { cafeIds },
      type: QueryTypes.SELECT,
    },
  );

  const cafesAlreadyConfigured = new Set(
    existingSlots.map((slot) => slot.cafe_id),
  );

  const records = seededCafes.flatMap((cafe) => {
    // Preserve schedules already configured by an admin or a previous manual edit.
    if (cafesAlreadyConfigured.has(cafe.id)) {
      return [];
    }

    return buildSlots(cafe.opens_at, cafe.closes_at).map((startTime) => ({
      cafe_id: cafe.id,
      start_time: startTime,
      created_at: new Date(),
      updated_at: new Date(),
    }));
  });

  if (records.length > 0) {
    await context.sequelize.transaction(async (transaction) => {
      await context.bulkInsert('cafe_booking_slots', records, {
        transaction,
      });
    });
  }

  console.log(
    `Seeded ${records.length} booking slots for ${
      seededCafes.length - cafesAlreadyConfigured.size
    } cafes. Existing cafe schedules were preserved.`,
  );
}
