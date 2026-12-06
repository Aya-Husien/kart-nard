import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection } from '@nestjs/sequelize';
import { Transaction, UniqueConstraintError } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { CafeApplicationsRepository } from './cafe-applications.repository.js';
import type { AdminCafeApplicationQueryDto } from './dto/admin-cafe-application-query.dto.js';
import type { CreateCafeApplicationDto } from './dto/create-cafe-application.dto.js';
import { CafeApplicationStatus } from './enums/cafe-application-status.enum.js';
import type { LockedApplication } from './types/cafe-application.types.js';
import { MediaService, type UploadedFileLike } from '../media/media.service.js';
import { CafesService } from '../cafe/cafes.service.js';
import { MediaResponseDto } from '../media/dto/media-response.dto.js';

const DEFAULT_PAGE_SIZE = 20;
const PENDING_INDEX = 'cafe_applications_one_pending_per_user';
const CAFE_OWNER_INDEX = 'cafes_user_id_uq';

function isUniqueViolation(error: unknown, constraint: string): boolean {
  if (!(error instanceof UniqueConstraintError)) return false;
  return (error.parent as { constraint?: string } | undefined)?.constraint === constraint;
}

@Injectable()
export class CafeApplicationsService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    private readonly repository: CafeApplicationsRepository,
    private readonly media: MediaService,
    private readonly cafes: CafesService,
  ) {}

  async submit(userId: number, dto: CreateCafeApplicationDto, image?: UploadedFileLike) {
    if (dto.opens_at === dto.closes_at) {
      throw new BadRequestException({ code: 'INVALID_OPENING_HOURS', message: 'opens_at and closes_at must differ' });
    }
    if (await this.repository.userOwnsCafe(userId)) throw this.cafeAlreadyRegistered();

    try {
      const application = await this.repository.insert(userId, dto);
      let media: ReturnType<typeof MediaResponseDto.from>[] = [];

      if (image) {
        try {
          const upload = await this.media.attachMany({
            ownerType: 'CAFE_APPLICATION',
            ownerId: application.id,
            files: [image],
            primaryIndex: 0,
          });
          const primarySaved = upload.saved.some((item) => item.is_primary);
          if (!primarySaved) {
            throw new BadRequestException({
              code: 'APPLICATION_IMAGE_UPLOAD_FAILED',
              message: 'The cafe application image could not be saved',
              failed: upload.failed,
            });
          }
          media = upload.saved.map(MediaResponseDto.from);
        } catch (error) {
          // The uploaded file and the application must not become detached records.
          await this.repository.deleteApplication(application.id).catch(() => undefined);
          throw error;
        }
      }

      return { message: 'Cafe application submitted', ...application, media };
    } catch (error) {
      // The partial unique index is the real guard; two simultaneous submits cannot both pass.
      if (isUniqueViolation(error, PENDING_INDEX)) {
        throw new ConflictException({
          code: 'APPLICATION_ALREADY_PENDING',
          message: 'You already have a pending cafe application',
        });
      }
      throw error;
    }
  }

  async listMine(userId: number) {
    const items = await this.repository.listMine(userId);
    return { items: await this.attachApplicationMedia(items) };
  }

  async listForAdmin(query: AdminCafeApplicationQueryDto) {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    // One extra row only tells us whether another page exists.
    const rows = await this.repository.listAdmin({ status: query.status, cursor: query.cursor, limit: limit + 1 });
    const has_more = rows.length > limit;
    const page = has_more ? rows.slice(0, limit) : rows;
    const items = await this.attachApplicationMedia(page);
    return { items, next_cursor: has_more ? Number(page[page.length - 1]!.id) : null, has_more };
  }

  private async attachApplicationMedia<T extends { id: number; cafe_id: number | null }>(items: T[]) {
    if (items.length === 0) return [];
    const applicationIds = items.filter((item) => item.cafe_id === null).map((item) => item.id);
    const cafeIds = items.filter((item) => item.cafe_id !== null).map((item) => item.cafe_id!);
    const [applicationMedia, cafeMedia] = await Promise.all([
      this.media.findByOwners('CAFE_APPLICATION', applicationIds),
      this.media.findByOwners('CAFE', cafeIds),
    ]);
    return items.map((item) => ({
      ...item,
      media: (item.cafe_id === null
        ? applicationMedia.get(item.id)
        : cafeMedia.get(item.cafe_id!))?.map(MediaResponseDto.from) ?? [],
    }));
  }

  approve(id: number, adminId: number) {
    return this.inTransaction(async (transaction) => {
      const application = await this.lockPending(id, transaction);
      // The applicant may have been suspended since applying.
      if ((await this.repository.userStatus(application.user_id, transaction)) !== 'ACTIVE') {
        throw new ConflictException({ code: 'APPLICANT_NOT_ACTIVE', message: 'The applicant account is not active' });
      }
      let cafeId: number;
      try {
        cafeId = await this.repository.createCafeFromApplication(id, transaction);
      } catch (error) {
        if (isUniqueViolation(error, CAFE_OWNER_INDEX)) throw this.cafeAlreadyRegistered();
        throw error;
      }
      await this.media.moveOwner('CAFE_APPLICATION', id, 'CAFE', cafeId, transaction);
      // A new cafe appears in the public list only once the transaction commits.
      transaction.afterCommit(() => this.cafes.invalidateListCache());
      await this.repository.markApproved(id, adminId, cafeId, transaction);
      const approved = await this.repository.findAdmin(id, transaction);
      const mediaByCafe = await this.media.findByOwners('CAFE', [cafeId], { transaction });
      return {
        message: 'Cafe application approved',
        ...approved!,
        media: (mediaByCafe.get(cafeId) ?? []).map(MediaResponseDto.from),
      };
    });
  }

  reject(id: number, adminId: number, reason: string) {
    return this.inTransaction(async (transaction) => {
      await this.lockPending(id, transaction);
      await this.repository.markRejected(id, adminId, reason, transaction);
      const rejected = await this.repository.findAdmin(id, transaction);
      return { message: 'Cafe application rejected', ...rejected! };
    });
  }

  /** Row lock first: two admins pressing approve/reject at once are serialized, the second sees a non-pending row. */
  private async lockPending(id: number, transaction: Transaction): Promise<LockedApplication> {
    const application = await this.repository.lockById(id, transaction);
    if (!application) {
      throw new NotFoundException({ code: 'APPLICATION_NOT_FOUND', message: 'Cafe application not found' });
    }
    if (application.status !== CafeApplicationStatus.PENDING) {
      throw new ConflictException({
        code: 'APPLICATION_ALREADY_REVIEWED',
        message: `Application is already ${application.status.toLowerCase()}`,
      });
    }
    return application;
  }

  private inTransaction<T>(work: (transaction: Transaction) => Promise<T>): Promise<T> {
    return this.db.transaction({ isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED }, work);
  }

  private cafeAlreadyRegistered() {
    return new ConflictException({ code: 'CAFE_ALREADY_REGISTERED', message: 'This user already has a cafe' });
  }
}
