import { Injectable } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { QueryTypes, type Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import type { CreateCafeApplicationDto } from './dto/create-cafe-application.dto.js';
import { CafeApplicationStatus } from '../cafe-application/enums/cafe-application-status.enum.js';
import type {
  AdminCafeApplicationView,
  CafeApplicationView,
  LockedApplication,
} from './types/cafe-application.types.js';

type Bind = Record<string, string | number | null>;

const VIEW_COLUMNS = `a.id, a.name, a.description,
  to_char(a.opens_at, 'HH24:MI') AS opens_at, to_char(a.closes_at, 'HH24:MI') AS closes_at,
  a.address, a.phone, a.status, a.rejection_reason, a.cafe_id, a.reviewed_at, a.created_at`;

const ADMIN_COLUMNS = `${VIEW_COLUMNS}, a.user_id, a.reviewed_by,
  u.name AS applicant_name, u.email AS applicant_email, u.phone AS applicant_phone`;

@Injectable()
export class CafeApplicationsRepository {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  async userOwnsCafe(userId: number): Promise<boolean> {
    const rows = await this.select<{ id: number }>('SELECT id FROM cafes WHERE user_id = $userId LIMIT 1', { userId });
    return rows.length > 0;
  }

  async insert(userId: number, dto: CreateCafeApplicationDto): Promise<CafeApplicationView> {
    const [row] = await this.select<CafeApplicationView>(
      `WITH a AS (
         INSERT INTO cafe_applications (user_id, name, description, opens_at, closes_at, address, phone)
         VALUES ($userId, $name, $description, $opensAt::time, $closesAt::time, $address, $phone)
         RETURNING *
       ) SELECT ${VIEW_COLUMNS} FROM a`,
      {
        userId,
        name: dto.name,
        description: dto.description ?? null,
        opensAt: dto.opens_at,
        closesAt: dto.closes_at,
        address: dto.address,
        phone: dto.phone,
      },
    );
    return row!;
  }

  /** The applicant's own applications, newest first. Bounded: nobody has more than a handful. */
  listMine(userId: number): Promise<CafeApplicationView[]> {
    return this.select<CafeApplicationView>(
      `SELECT ${VIEW_COLUMNS} FROM cafe_applications a WHERE a.user_id = $userId ORDER BY a.id DESC LIMIT 50`,
      { userId },
    );
  }

  listAdmin(filter: { status?: CafeApplicationStatus; cursor?: number; limit: number }): Promise<AdminCafeApplicationView[]> {
    return this.select<AdminCafeApplicationView>(
      `SELECT ${ADMIN_COLUMNS}
       FROM cafe_applications a JOIN users u ON u.id = a.user_id
       WHERE ($status::text IS NULL OR a.status::text = $status::text)
         AND ($cursor::int IS NULL OR a.id < $cursor::int)
       ORDER BY a.id DESC LIMIT $limit`,
      { status: filter.status ?? null, cursor: filter.cursor ?? null, limit: filter.limit },
    );
  }

  async deleteApplication(id: number): Promise<void> {
    await this.db.query('DELETE FROM cafe_applications WHERE id = $id', {
      bind: { id },
      type: QueryTypes.DELETE,
    });
  }

  async findAdmin(id: number, transaction: Transaction): Promise<AdminCafeApplicationView | undefined> {
    const [row] = await this.select<AdminCafeApplicationView>(
      `SELECT ${ADMIN_COLUMNS} FROM cafe_applications a JOIN users u ON u.id = a.user_id WHERE a.id = $id`,
      { id },
      transaction,
    );
    return row;
  }

  async lockById(id: number, transaction: Transaction): Promise<LockedApplication | undefined> {
    const [row] = await this.select<LockedApplication>(
      'SELECT id, user_id, status FROM cafe_applications WHERE id = $id FOR UPDATE',
      { id },
      transaction,
    );
    return row;
  }

  async userStatus(userId: number, transaction: Transaction): Promise<string | undefined> {
    const [row] = await this.select<{ status: string }>(
      'SELECT status FROM users WHERE id = $userId FOR SHARE',
      { userId },
      transaction,
    );
    return row?.status;
  }

  /** Copies the application's cafe details straight into cafes, owned by the applicant. */
  async createCafeFromApplication(id: number, transaction: Transaction): Promise<number> {
    const [row] = await this.select<{ id: number }>(
      `INSERT INTO cafes (name, description, opens_at, closes_at, address, phone, user_id)
       SELECT name, description, opens_at, closes_at, address, phone, user_id FROM cafe_applications WHERE id = $id
       RETURNING id`,
      { id },
      transaction,
    );
    return row!.id;
  }

  async markApproved(id: number, reviewerId: number, cafeId: number, transaction: Transaction): Promise<void> {
    await this.db.query(
      `UPDATE cafe_applications
       SET status = 'APPROVED', reviewed_by = $reviewerId, reviewed_at = NOW(), cafe_id = $cafeId, updated_at = NOW()
       WHERE id = $id AND status = 'PENDING'`,
      { bind: { id, reviewerId, cafeId }, transaction },
    );
  }

  async markRejected(id: number, reviewerId: number, reason: string, transaction: Transaction): Promise<void> {
    await this.db.query(
      `UPDATE cafe_applications
       SET status = 'REJECTED', reviewed_by = $reviewerId, reviewed_at = NOW(), rejection_reason = $reason, updated_at = NOW()
       WHERE id = $id AND status = 'PENDING'`,
      { bind: { id, reviewerId, reason }, transaction },
    );
  }

  private select<T extends object>(sql: string, bind: Bind, transaction?: Transaction): Promise<T[]> {
    return this.db.query<T>(sql, { type: QueryTypes.SELECT, bind, transaction });
  }
}
