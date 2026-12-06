import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateGameDto } from '../dto/create-game.dto.js';
import { UpdateGameDto } from '../dto/update-game.dto.js';
import { Op, Sequelize, type WhereOptions } from 'sequelize';
import { ReviewsService } from '../../modules/reviews/reviews.service.js';
import { InjectModel } from '@nestjs/sequelize';
import { TopRatedGameDto } from '../../modules/reviews/top-rated-game.dto.js';
import { GAMES_PAGE_SIZE, TOP_RATED_LIMIT, TOP_RATED_MIN_REVIEWS_EXCLUSIVE } from '../games.constants.js';
import type { Media } from '../../modules/media/media.model.js';
import { GameQueryDto } from '../dto/game-query.dto.js';
import { GamePageDto } from '../dto/game-page.dto.js';
import { GameListItemDto } from '../dto/game-list-item.dto.js';
import { type CursorPosition, decodeCursor, encodeCursor, filtersHash } from '../games-cursor.js';
import { PG_TRANSLATE_FROM, PG_TRANSLATE_TO, containsPattern, searchTerms } from '../arabic-search.js';
import { MediaService } from '../../modules/media/media.service.js';
import { Game } from '../game.model.js';
import { GameDetailDto } from '../dto/game-detailes.dto.js';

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

  /**
   * One page of games filtered by the query. Every game is listed, INACTIVE included,
   * unless `available=true`. Two queries: games, then primary images.
   *
   * Order: newest first (id DESC). With `max_duration`, games closest to the requested
   * duration come first instead (play_duration_minutes DESC, then id DESC), so exact
   * matches lead and shorter games follow.
   */
  async findAll(query: GameQueryDto): Promise<GamePageDto> {
    const { cursor, ...filters } = query;
    if (filters.min_price !== undefined && filters.max_price !== undefined && filters.min_price > filters.max_price) {
      throw new BadRequestException({ code: 'INVALID_PRICE_RANGE', message: 'min_price must not be greater than max_price' });
    }

    const byDuration = filters.max_duration !== undefined;
    const hash = filtersHash(filters);
    const filterAnd: WhereOptions<Game>[] = this.filterConditions(filters);
    const and: WhereOptions<Game>[] = [...filterAnd];
    if (cursor) and.push(this.afterCursor(decodeCursor(cursor, hash, byDuration)));

    // total counts every game matching the filters, whatever page the cursor points at.
    const [rows, total] = await Promise.all([this.gameModel.findAll({
      where: { [Op.and]: and },
      order: byDuration
        ? [['play_duration_minutes', 'DESC'], ['id', 'DESC']]
        : [['id', 'DESC']],
      limit: GAMES_PAGE_SIZE + 1, // the extra row only tells us whether a next page exists
    }), this.gameModel.count({ where: { [Op.and]: filterAnd } })]);

    const has_more = rows.length > GAMES_PAGE_SIZE;
    const games = has_more ? rows.slice(0, GAMES_PAGE_SIZE) : rows;
    const primaries = games.length
      ? await this.media.findByOwners('GAME', games.map((g) => g.id), { primaryOnly: true })
      : new Map<number, Media[]>();

    const last = games[games.length - 1];
    return {
      items: games.map((g) => GameListItemDto.of(g, primaries.get(g.id)?.[0])),
      next_cursor: has_more
        ? encodeCursor(byDuration ? { id: last.id, duration: last.play_duration_minutes } : { id: last.id }, hash)
        : null,
      has_more,
      total,
    };
  }

  /** Rows that come after the cursor in the current sort order. */
  private afterCursor({ id, duration }: CursorPosition): WhereOptions<Game> {
    if (duration === undefined) return { id: { [Op.lt]: id } };
    // (play_duration_minutes, id) < (duration, id) for a DESC, DESC sort.
    return {
      [Op.or]: [
        { play_duration_minutes: { [Op.lt]: duration } },
        { play_duration_minutes: duration, id: { [Op.lt]: id } },
      ],
    };
  }

  private filterConditions(f: Omit<GameQueryDto, 'cursor'>): WhereOptions<Game>[] {
    const and: WhereOptions<Game>[] = [];
    if (f.category_id !== undefined) and.push({ category_id: f.category_id });
    if (f.level_game !== undefined) and.push({ level_game: f.level_game });
    if (f.age !== undefined) and.push({ min_age: { [Op.lte]: f.age } });
    if (f.players !== undefined) {
      and.push({ min_players: { [Op.lte]: f.players } }, { max_players: { [Op.gte]: f.players } });
    }
    if (f.min_price !== undefined) and.push({ rental_price_per_day: { [Op.gte]: f.min_price } });
    if (f.max_price !== undefined) and.push({ rental_price_per_day: { [Op.lte]: f.max_price } });
    if (f.max_duration !== undefined) and.push({ play_duration_minutes: { [Op.lte]: f.max_duration } });
    if (f.available) {
      and.push({ status: 'ACTIVE' }, Sequelize.where(Sequelize.col('stock_quantity'), Op.gt, Sequelize.col('rented_quantity')));
    }
    for (const term of searchTerms(f.q)) and.push(this.termMatches(term));
    return and;
  }

  /** The word appears in the game name, after Arabic normalisation of both sides. */
  private termMatches(term: string): WhereOptions<Game> {
    const foldedName = Sequelize.fn('translate', Sequelize.col('Game.name'), PG_TRANSLATE_FROM, PG_TRANSLATE_TO);
    return Sequelize.where(foldedName, Op.iLike, containsPattern(term));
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

