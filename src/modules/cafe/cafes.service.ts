import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { Op, QueryTypes, Transaction } from 'sequelize';
import { Sequelize } from 'sequelize-typescript';
import { Cafe } from './cafe.model.js';
import { Game } from '../games/game.model.js';
import { MediaService, type UploadedFileLike } from '../media/media.service.js';
import { Media } from '../media/media.model.js';
import { MediaResponseDto } from '../media/dto/media-response.dto.js';
import { detectFileType } from '../media/file-type.detector.js';
import  { CafeListItemDto } from './dto/cafe-list-item.dto.js';
import  { CafeDetailDto } from './dto/cafe-detail.dto.js';
import { CafeResponseDto } from './dto/cafe-response.dto.js';
import { UpdateCafeDto } from './dto/update-cafe.dto.js';
import { AddCafeMediaDto } from './dto/add-cafe-media.dto.js';
import { CACHE_KEYS, RedisCacheService } from '../infrastructure/cache/redis-cache.service.js';

@Injectable()
export class CafesService {
  constructor(
    @InjectConnection() private readonly db: Sequelize,
    @InjectModel(Cafe) private readonly cafeModel: typeof Cafe,
    @InjectModel(Game) private readonly gameModel: typeof Game,
    @InjectModel(Media) private readonly mediaModel: typeof Media,
    private readonly mediaService: MediaService,
    private readonly cache: RedisCacheService,
  ) {}

  /** All cafes (ACTIVE + INACTIVE) with primary image. 2 queries total, no pagination. */
  findAll(): Promise<CafeListItemDto[]> {
    // Cached 10 min in Redis. Details are NOT cached: they depend on time and delivery state.
    return this.cache.getOrLoad(CACHE_KEYS.CAFES_LIST, () => this.loadList());
  }

  /** Call after anything that changes a cafe row or its images (also from other modules, after commit). */
  invalidateListCache(): Promise<void> {
    return this.cache.invalidate(CACHE_KEYS.CAFES_LIST);
  }

  private async loadList(): Promise<CafeListItemDto[]> {
    const cafes = await this.cafeModel.findAll({ order: [['id', 'DESC']] });
    if (cafes.length === 0) return [];

    const mediaByCafe = await this.mediaService.findByOwners(
      'CAFE',
      cafes.map((c) => c.id),
      { primaryOnly: true },
    );

    return cafes.map((cafe) =>
  CafeListItemDto.of(cafe, mediaByCafe.get(cafe.id)?.[0]),
);
  }

  /**
   * Returns games from the latest subscription week whose scheduled delivery
   * time has arrived, but only after their matching rental order items are DELIVERED.
   * Future weeks, undelivered games, and terminal subscriptions are excluded.
   * Also returns the games linked to the cafe in cafe_games (its own shelf),
   * so a cafe without a delivered subscription week still shows its games.
   */
  async findOne(id: number): Promise<CafeDetailDto> {
    const cafe = await this.cafeModel.findByPk(id);
    if (!cafe) {
      throw new NotFoundException({
        code: 'CAFE_NOT_FOUND',
        message: 'Cafe not found',
      });
    }

    const [mediaByCafe, currentWeekSelections, linkedGames] = await Promise.all([
      this.mediaService.findByOwners('CAFE', [id]),
      this.db.query<{ game_id: number }>(
        `SELECT DISTINCT sws.game_id
         FROM subscriptions AS s
         INNER JOIN orders AS o
           ON o.subscription_id = s.id
         INNER JOIN subscription_week_selections AS sws
           ON sws.subscription_id = s.id
          AND sws.week_number = o.week_number
         INNER JOIN order_items AS oi
           ON oi.order_id = o.id
          AND oi.game_id = sws.game_id
          AND oi.item_type = 'RENTAL'
          AND oi.status = 'DELIVERED'
         WHERE s.cafe_id = :cafeId
           AND s.status = 'ACTIVE'
           AND o.scheduled_delivery_at IS NOT NULL
           AND o.scheduled_delivery_at <= CURRENT_TIMESTAMP
           AND o.week_number = (
             SELECT o2.week_number
             FROM orders AS o2
             WHERE o2.subscription_id = s.id
               AND o2.scheduled_delivery_at IS NOT NULL
               AND o2.scheduled_delivery_at <= CURRENT_TIMESTAMP
             ORDER BY o2.scheduled_delivery_at DESC, o2.week_number DESC
             LIMIT 1
           )`,
        {
          replacements: { cafeId: id },
          type: QueryTypes.SELECT,
        },
      ),
      this.db.query<{ game_id: number }>(
        `SELECT cg.game_id
         FROM cafe_games AS cg
         INNER JOIN games AS g
           ON g.id = cg.game_id
          AND g.status = 'ACTIVE'
          AND g.deleted_at IS NULL
         WHERE cg.cafe_id = :cafeId`,
        {
          replacements: { cafeId: id },
          type: QueryTypes.SELECT,
        },
      ),
    ]);

    const gameIds = [
      ...new Set(
        [...currentWeekSelections, ...linkedGames].map(({ game_id }) => game_id),
      ),
    ];
    const games = gameIds.length
      ? await this.gameModel.findAll({
          where: { id: { [Op.in]: gameIds } },
          order: [['id', 'DESC']],
        })
      : [];

    const mediaByGame = games.length
      ? await this.mediaService.findByOwners(
          'GAME',
          games.map((game) => game.id),
          { primaryOnly: true },
        )
      : new Map();

    return CafeDetailDto.of(
      cafe,
      mediaByCafe.get(id) ?? [],
      games.map((game) => ({
        game,
        primary: mediaByGame.get(game.id)?.[0],
      })),
    );
  }

  async update(id: number, dto: UpdateCafeDto) {
    if (!Object.values(dto).some((value) => value !== undefined)) {
      throw new BadRequestException('At least one cafe field must be provided');
    }

    const result = await this.db.transaction(async (transaction) => {
      const cafe = await this.cafeModel.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });

      const nextOpensAt = dto.opens_at ?? cafe.opens_at.slice(0, 5);
      const nextClosesAt = dto.closes_at ?? cafe.closes_at.slice(0, 5);
      if (nextOpensAt === nextClosesAt) {
        throw new BadRequestException({
          code: 'INVALID_OPENING_HOURS',
          message: 'opens_at and closes_at must differ',
        });
      }

      await cafe.update(dto, { transaction });
      const media = await this.mediaService.findByOwners('CAFE', [id]);
      return {
        ...CafeResponseDto.from(cafe),
        media: (media.get(id) ?? []).map(MediaResponseDto.from),
      };
    });
    await this.cache.invalidate(CACHE_KEYS.CAFES_LIST); // committed
    return result;
  }

  async deactivate(id: number) {
    const result = await this.db.transaction(async (transaction) => {
      const cafe = await this.cafeModel.findByPk(id, {
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });
      if (cafe.status !== 'INACTIVE') {
        await cafe.update({ status: 'INACTIVE' }, { transaction });
      }
      return { ...CafeResponseDto.from(cafe), status: 'INACTIVE' as const };
    });
    await this.cache.invalidate(CACHE_KEYS.CAFES_LIST); // committed
    return result;
  }

  async addMedia(id: number, files: UploadedFileLike[], dto: AddCafeMediaDto) {
    if (!files?.length) throw new BadRequestException('At least one image is required');
    for (const file of files) {
      const detected = detectFileType(file.buffer);
      if (!detected || detected.mediaType !== 'IMAGE') {
        throw new BadRequestException('Cafe media supports images only');
      }
    }
    await this.findCafe(id);
    let result: Awaited<ReturnType<MediaService['attachMany']>>;
    try {
      result = await this.mediaService.attachMany({
        ownerType: 'CAFE',
        ownerId: id,
        files,
        primaryIndex: dto.primary_index,
      });
    } finally {
      // Some files may be saved even when the call fails part-way.
      await this.cache.invalidate(CACHE_KEYS.CAFES_LIST);
    }
    const allMedia = await this.mediaService.findByOwners('CAFE', [id]);
    return {
      saved: (allMedia.get(id) ?? []).map(MediaResponseDto.from),
      failed: result.failed,
    };
  }

  async removeMedia(cafeId: number, mediaId: number) {
    await this.db.transaction(async (transaction) => {
      await this.findCafeForUpdate(cafeId, transaction);
      const target = await this.mediaModel.findOne({
        where: { id: mediaId, owner_type: 'CAFE', owner_id: cafeId },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });
      if (!target) throw new NotFoundException({ code: 'MEDIA_NOT_FOUND', message: 'Cafe image not found' });

      if (target.is_primary) {
        const replacement = await this.mediaModel.findOne({
          where: {
            owner_type: 'CAFE',
            owner_id: cafeId,
            media_type: 'IMAGE',
            is_primary: false,
            id: { [Op.ne]: mediaId },
          },
          order: [['id', 'ASC']],
          transaction,
          lock: transaction.LOCK.UPDATE,
        });
        await target.update({ is_primary: false }, { transaction });
        if (replacement) await replacement.update({ is_primary: true }, { transaction });
      }
      await this.mediaService.removeInTransaction('CAFE', cafeId, mediaId, transaction);
    });
    await this.cache.invalidate(CACHE_KEYS.CAFES_LIST); // committed
    return { id: mediaId, deleted: true };
  }

  private async findCafe(id: number): Promise<Cafe> {
    const cafe = await this.cafeModel.findByPk(id);
    if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });
    return cafe;
  }

  private async findCafeForUpdate(id: number, transaction: Transaction): Promise<Cafe> {
    const cafe = await this.cafeModel.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
    if (!cafe) throw new NotFoundException({ code: 'CAFE_NOT_FOUND', message: 'Cafe not found' });
    return cafe;
  }

}