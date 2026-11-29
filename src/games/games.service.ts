import { Injectable, NotFoundException } from '@nestjs/common';
import { CreateGameDto } from './dto/create-game.dto.js';
import { UpdateGameDto } from './dto/update-game.dto.js';
import { QueryTypes, Sequelize } from 'sequelize';
import { GameRatingStats, ReviewsService } from '../modules/reviews/reviews.service.js';
import { InjectConnection, InjectModel } from '@nestjs/sequelize';
import { TopRatedGameDto } from '../modules/reviews/top-rated-game.dto.js';
import { TOP_RATED_LIMIT, TOP_RATED_MIN_REVIEWS_EXCLUSIVE } from './games.constants.js';
import { MediaService } from '../modules/media/media.service.js';
import { Game } from './game.model.js';
import { GameDetailDto } from './dto/game-detailes.dto.js';

@Injectable()
export class GamesService {
  constructor(
  @InjectModel(Game) private readonly gameModel: typeof Game,
  private readonly media: MediaService,
  private readonly reviews: ReviewsService,
) {}

  create(createGameDto: CreateGameDto) {
    return 'This action adds a new game';
  }

  findAll() {
    return `This action returns all games`;
  }

 async findOne(id: number): Promise<GameDetailDto> {
  const [game, media] = await Promise.all([
    this.gameModel.findByPk(id),
    this.media.findByOwners('GAME', [id]), 
  ]);
  if (!game) throw new NotFoundException({ code: 'GAME_NOT_FOUND', message: 'Game not found' });
  return GameDetailDto.withMedia(game, media.get(id) ?? []);
}

  update(id: number, updateGameDto: UpdateGameDto) {
    return `This action updates a #${id} game`;
  }

  remove(id: number) {
    return `This action removes a #${id} game`;
  }

  
  async findTopRated(): Promise<TopRatedGameDto[]> {
  const stats = await this.reviews.findTopRatedStats(TOP_RATED_LIMIT, TOP_RATED_MIN_REVIEWS_EXCLUSIVE);
  if (stats.length === 0) return [];

  const ids = stats.map((s) => s.game_id);
  const [games, primaries] = await Promise.all([
    this.gameModel.findAll({ where: { id: ids } }),
    this.media.findByOwners('GAME', ids, { primaryOnly: true }),
  ]);

  const byId = new Map(games.map((g) => [g.id, g]));
  return stats.flatMap((s) => {
    const game = byId.get(s.game_id);
    return game ? [TopRatedGameDto.withStats(game, primaries.get(game.id)?.[0], s)] : [];
  });
}
}
