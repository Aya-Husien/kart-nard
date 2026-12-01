import {
  BadRequestException, ConflictException, Injectable, NotFoundException,
} from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Op, QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Game } from '../game.model.js';
import { Media } from '../../modules/media/media.model.js';
import { MediaService, type UploadedFileLike } from '../../modules/media/media.service.js';
import { AdminCreateGameDto } from '../dto/admin-create-game.dto.js';
import { AdminUpdateGameDto } from '../dto/admin-update-game.dto.js';
import { AdminGameResponseDto } from '../dto/admin-game-response.dto.js';
import { detectFileType } from '../../modules/media/file-type.detector.js';
import { AddGameMediaDto } from '../dto/add-game-media.dto.js';
import { RentalStatus } from '../../modules/orders/enums/rental-status.enum.js';
import { OrderItemStatus } from '../../modules/order-items/enums/order-item-status.enum.js';

const BLOCKING_RENTAL_ITEM_STATUSES: OrderItemStatus[] = [
  OrderItemStatus.PENDING,
  OrderItemStatus.CONFIRMED,
  OrderItemStatus.PREPARING,
  OrderItemStatus.DELIVERING,
  OrderItemStatus.DELIVERED,
];

@Injectable()
export class AdminGamesService {
  constructor(
    @InjectModel(Game) private readonly games: typeof Game,
    @InjectModel(Media) private readonly mediaModel: typeof Media,
    @InjectConnection() private readonly sequelize: Sequelize,
    private readonly media: MediaService,
  ) {}

  
 async create(
  dto: AdminCreateGameDto,
  files: UploadedFileLike[],
): Promise<
  AdminGameResponseDto & {
    media_upload: {
      saved_count: number;
      failed: unknown[];
    };
  }
> {
  if (!files?.length) {
    throw new BadRequestException(
      'At least one image is required',
    );
  }

  this.assertAllowedGameMedia(files);

  if (
    dto.primary_index < 0 ||
    dto.primary_index >= files.length
  ) {
    throw new BadRequestException(
      'primary_index must reference one of the uploaded files',
    );
  }

  const primaryDetected = detectFileType(
    files[dto.primary_index].buffer,
  );

  if (primaryDetected?.mediaType !== 'IMAGE') {
    throw new BadRequestException(
      'The primary_index file must be a valid image',
    );
  }

  if (dto.min_players > dto.max_players) {
    throw new BadRequestException(
      'max_players must be greater than or equal to min_players',
    );
  }

  // التحقق من وجود التصنيف.
  const category = await this.sequelize.query<{
    found: boolean;
  }>(
    `SELECT EXISTS (
      SELECT 1 FROM categories WHERE id = :id
    ) AS found`,
    {
      replacements: { id: dto.category_id },
      type: QueryTypes.SELECT,
    },
  );

  if (!category[0]?.found) {
    throw new BadRequestException('CATEGORY_NOT_FOUND');
  }

  let createdGameId: number | null = null;
  let savedMediaCount = 0;
  let failedUploads: unknown[] = [];

  try {
    const created = await this.sequelize.transaction(
      async (transaction) => {
        const game = await this.games.create(
          {
            name: dto.name,
            description: dto.description,
            category_id: dto.category_id,
            purchase_price: dto.purchase_price,
            rental_price_per_day: dto.rental_price_per_day,
            stock_quantity: dto.stock_quantity,
            rented_quantity: 0,
            status: dto.status ?? 'ACTIVE',
            min_age: dto.min_age,
            level_game: dto.level_game,
            min_players: dto.min_players,
            max_players: dto.max_players,
            play_duration_minutes: dto.play_duration_minutes,
            subscription_tier: dto.subscription_tier,
          },
          { transaction },
        );

        // نحتفظ بالـ ID حتى نستطيع تنظيف الوسائط
        // حتى لو فشل attachMany قبل إرجاع النتيجة.
        createdGameId = game.id;

        // رفع الوسائط وإسناد الصورة الرئيسية.
        const result = await this.media.attachMany({
          ownerType: 'GAME',
          ownerId: game.id,
          files,
          primaryIndex: dto.primary_index,
        });

        savedMediaCount = result.saved.length;
        failedUploads = result.failed;

        // لا نكمل إنشاء اللعبة إذا لم تُحفظ الصورة الرئيسية.
        const primaryWasSaved = result.saved.some(
          (media) => media.is_primary,
        );

        if (!primaryWasSaved) {
          throw new BadRequestException({
            code: 'PRIMARY_IMAGE_UPLOAD_FAILED',
            message:
              'The primary image could not be uploaded; game creation was cancelled',
            failed: result.failed,
          });
        }

        return game;
      },
    );

    const allMedia = await this.media.findByOwners(
      'GAME',
      [created.id],
    );

    return Object.assign(
      AdminGameResponseDto.from(
        created,
        allMedia.get(created.id) ?? [],
      ),
      {
        media_upload: {
          saved_count: savedMediaCount,
          failed: failedUploads,
        },
      },
    );
  } catch (error) {
    /*
     * معاملة PostgreSQL لا تستطيع التراجع عن ملفات نظام التخزين،
     * كما أن MediaService يدير عمليات قاعدة بيانات مستقلة.
     *
     * لذلك ننظف كل الوسائط المرتبطة باللعبة التي حاولنا إنشاءها،
     * سواء نجح attachMany في إرجاع النتيجة أم فشل أثناء التنفيذ.
     */
    if (createdGameId !== null) {
      const uploadedRows = await this.mediaModel.findAll({
        where: {
          owner_type: 'GAME',
          owner_id: createdGameId,
        },
      });

      await Promise.all(
        uploadedRows.map((row) =>
          this.media
            .remove('GAME', createdGameId!, row.id)
            .catch(() => undefined),
        ),
      );
    }

    throw error;
  }
}

  async update(
  id: number,
  dto: AdminUpdateGameDto,
): Promise<AdminGameResponseDto> {
  if (!Object.values(dto).some((value) => value !== undefined)) {
    throw new BadRequestException(
      'At least one field must be provided',
    );
  }

  return this.sequelize.transaction(async (transaction) => {
    const game = await this.findActiveGameForUpdate(id, transaction);

    // نتحقق من القيم الجديدة مع مراعاة أن DTO قد يحتوي أحد الحقلين فقط.
    const nextMinPlayers = dto.min_players ?? game.min_players;
    const nextMaxPlayers = dto.max_players ?? game.max_players;

    if (nextMinPlayers > nextMaxPlayers) {
      throw new BadRequestException(
        'min_players cannot exceed max_players',
      );
    }

    // لا نسمح بتخفيض المخزون عن عدد القطع المؤجرة حالياً.
    const nextStock = dto.stock_quantity ?? game.stock_quantity;

    if (nextStock < game.rented_quantity) {
      throw new ConflictException({
        code: 'STOCK_BELOW_RENTED',
        message:
          'stock_quantity cannot be lower than rented_quantity',
      });
    }

    // التحقق من وجود التصنيف عند تغيير category_id.
    if (dto.category_id !== undefined) {
      const category = await this.sequelize.query<{
        found: boolean;
      }>(
        `SELECT EXISTS (
          SELECT 1 FROM categories WHERE id = :id
        ) AS found`,
        {
          replacements: { id: dto.category_id },
          type: QueryTypes.SELECT,
          transaction,
        },
      );

      if (!category[0]?.found) {
        throw new BadRequestException('CATEGORY_NOT_FOUND');
      }
    }

    await game.update(dto, { transaction });

    const media = await this.media.findByOwners('GAME', [id]);

    return AdminGameResponseDto.from(
      game,
      media.get(id) ?? [],
    );
  });
}

async remove(id: number): Promise<{ id: number; deleted: true }> {
  await this.sequelize.transaction(async (transaction) => {
    const game = await this.findActiveGameForUpdate(id, transaction);

    const blockingRentalItems = await this.sequelize.query<{ id: number }>(
      `SELECT oi.id
       FROM order_items oi
       WHERE oi.game_id = :gameId
         AND oi.item_type = 'RENTAL'
         AND oi.status IN (:statuses)
       LIMIT 1
       FOR UPDATE`,
      {
        replacements: {
          gameId: id,
          statuses: BLOCKING_RENTAL_ITEM_STATUSES,
        },
        type: QueryTypes.SELECT,
        transaction,
      },
    );

    if (blockingRentalItems.length > 0) {
      throw new ConflictException({
        code: 'GAME_HAS_ACTIVE_RENTALS',
        message: 'Cannot delete a game with pending or active rental order items',
      });
    }

    // Soft delete; media and historical order records are retained.
    await game.destroy({ transaction });
  });

  return { id, deleted: true };
}
  async restore(id: number): Promise<AdminGameResponseDto> {
    return this.sequelize.transaction(async (transaction) => {
      const game = await this.games.findByPk(id, {
        paranoid: false,
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!game) {
        throw new NotFoundException('GAME_NOT_FOUND');
      }

      if (!game.deletedAt) {
        throw new ConflictException('GAME_NOT_DELETED');
      }

      if (game.stock_quantity < game.rented_quantity) {
        throw new ConflictException('STOCK_BELOW_RENTED');
      }

      // Restore the soft-deleted game first.
      await game.restore({ transaction });

      // Restored games must remain unavailable until admin reviews stock.
      await game.update(
        { status: 'INACTIVE' },
        { transaction },
      );

      const media = await this.media.findByOwners('GAME', [id]);

      return AdminGameResponseDto.from(
        game,
        media.get(id) ?? [],
      );
    });
  }

  async addMedia(
  id: number,
  files: Express.Multer.File[],
  dto: AddGameMediaDto,
) {
    if (!files.length) throw new BadRequestException('At least one file is required');
    this.assertAllowedGameMedia(files);
    await this.findActiveGame(id);
    return this.media.attachMany({
    ownerType: 'GAME',
    ownerId: id,
    files,
    primaryIndex: dto.primary_index,
  });
  //  if (!result.saved.length) throw new BadRequestException({ code: 'MEDIA_UPLOAD_FAILED', failed: result.failed });
   // return { saved: result.saved.map((m) => ({ id: m.id, media_type: m.media_type, is_primary: m.is_primary })), failed: result.failed };
  }

  async removeMedia(gameId: number, mediaId: number) {
    await this.sequelize.transaction(async (transaction) => {
      await this.findActiveGameForUpdate(gameId, transaction);
      const target = await this.mediaModel.findOne({
        where: { id: mediaId, owner_type: 'GAME', owner_id: gameId }, transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!target) throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Media not found' });
      if (target.is_primary) {
        const replacement = await this.mediaModel.findOne({
          where: { owner_type: 'GAME', owner_id: gameId, media_type: 'IMAGE', is_primary: false, id: { [Op.ne]: mediaId } },
          order: [['id', 'ASC']], transaction, lock: transaction.LOCK.UPDATE,
        });
        await target.update({ is_primary: false }, { transaction });
        if (replacement) await replacement.update({ is_primary: true }, { transaction });
      }
      await this.media.removeInTransaction('GAME', gameId, mediaId, transaction);
    });
    return { id: mediaId, deleted: true };
  }

  private assertAllowedGameMedia(files: UploadedFileLike[]): void {
    for (const file of files) {
      const detected = detectFileType(file.buffer);
      if (detected?.mediaType === 'PDF') throw new BadRequestException('Game media supports images and videos only');
    }
  }

  private async findActiveGame(id: number): Promise<Game> {
    const game = await this.games.findByPk(id);
    if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found' });
    return game;
  }

  private async findActiveGameForUpdate(id: number, transaction: Transaction): Promise<Game> {
    const game = await this.games.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found' });
    return game;
  }
}

