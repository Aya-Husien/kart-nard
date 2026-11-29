import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Cafe } from './cafe.model.js';
import { CafeGame } from './cafe-game.model.js';
import { Game } from '../../games/game.model.js';
import { MediaService } from '../media/media.service.js';
import  { CafeListItemDto } from './dto/cafe-list-item.dto.js';
import  { CafeDetailDto } from './dto/cafe-detail.dto.js';

@Injectable()
export class CafesService {
  constructor(
    @InjectModel(Cafe) private readonly cafeModel: typeof Cafe,
    @InjectModel(CafeGame) private readonly cafeGameModel: typeof CafeGame,
    @InjectModel(Game) private readonly gameModel: typeof Game,
    private readonly mediaService: MediaService,
  ) {}

  /** All cafes (ACTIVE + INACTIVE) with primary image. 2 queries total, no pagination. */
  async findAll(): Promise<CafeListItemDto[]> {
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

  /** Cafe + all its media + its games (primary image only). Fixed number of queries. */
  async findOne(id: number): Promise<CafeDetailDto> {
    const cafe = await this.cafeModel.findByPk(id);
    if (!cafe) {
      throw new NotFoundException({
        code: 'CAFE_NOT_FOUND',
        message: 'Cafe not found',
      });
    }

    const [mediaByCafe, links] = await Promise.all([
      this.mediaService.findByOwners('CAFE', [id]),
      this.cafeGameModel.findAll({
        where: { cafe_id: id },
        attributes: ['game_id'],
        raw: true,
      }),
    ]);

    const gameIds = links.map((l) => l.game_id);
    const games = gameIds.length
      ? await this.gameModel.findAll({
          where: { id: gameIds },
          order: [['id', 'DESC']],
        })
      : [];

    const mediaByGame = games.length
      ? await this.mediaService.findByOwners('GAME', gameIds, {
          primaryOnly: true,
        })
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
}