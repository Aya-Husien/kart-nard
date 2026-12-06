import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateGameDto } from '../dto/create-game.dto.js';
import { UpdateGameDto } from '../dto/update-game.dto.js';
import { Op, Sequelize, type WhereOptions } from 'sequelize';
import { ReviewsService } from '../../reviews/reviews.service.js';
import { InjectModel } from '@nestjs/sequelize';
import { TopRatedGameDto } from '../../reviews/top-rated-game.dto.js';
import { GAMES_PAGE_SIZE, TOP_RATED_LIMIT, TOP_RATED_MIN_REVIEWS_EXCLUSIVE } from '../games.constants.js';
import type { Media } from '../../media/media.model.js';
import { GameQueryDto, type GameSort } from '../dto/game-query.dto.js';
import { GamePageDto } from '../dto/game-page.dto.js';
import { GameListItemDto } from '../dto/game-list-item.dto.js';
import { type CursorKind, type CursorPosition, decodeCursor, encodeCursor, filtersHash } from '../games-cursor.js';
import { PG_TRANSLATE_FROM, PG_TRANSLATE_TO, containsPattern, searchTerms } from '../arabic-search.js';
import { MediaService } from '../../media/media.service.js';
import { Game } from '../game.model.js';
import { GameDetailDto } from '../dto/game-detailes.dto.js';

type SortColumn = 'name' | 'rental_price_per_day' | 'purchase_price' | 'play_duration_minutes';
interface SortOrder { column?: SortColumn; dir: 'ASC' | 'DESC'; kind: CursorKind }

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
   * Order: `sort` when given (newest, name, rent-asc/desc, buy-asc/desc). Without it:
   * newest first (id DESC), or, with `max_duration`, games closest to the requested
   * duration first (play_duration_minutes DESC, then id DESC).
   */
  async findAll(query: GameQueryDto): Promise<GamePageDto> {
    const { cursor, ...filters } = query;
    this.checkRange(filters.min_price, filters.max_price, 'INVALID_PRICE_RANGE', 'min_price must not be greater than max_price');
    this.checkRange(filters.min_players, filters.max_players, 'INVALID_PLAYERS_RANGE', 'min_players must not be greater than max_players');
    this.checkRange(filters.min_age, filters.max_age, 'INVALID_AGE_RANGE', 'min_age must not be greater than max_age');
    this.checkRange(filters.min_duration, filters.max_duration, 'INVALID_DURATION_RANGE', 'min_duration must not be greater than max_duration');

    const order = this.orderFor(filters.sort, filters.max_duration !== undefined);
    const hash = filtersHash(filters);
    const filterAnd: WhereOptions<Game>[] = this.filterConditions(filters);
    const and: WhereOptions<Game>[] = [...filterAnd];
    if (cursor) and.push(this.afterCursor(decodeCursor(cursor, hash, order.kind), order));

    // total counts every game matching the filters, whatever page the cursor points at.
    const [rows, total] = await Promise.all([this.gameModel.findAll({
      where: { [Op.and]: and },
      order: order.column ? [[order.column, order.dir], ['id', order.dir]] : [['id', 'DESC']],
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
      next_cursor: has_more ? encodeCursor(this.positionOf(last, order), hash) : null,
      has_more,
      total,
    };
  }

  private checkRange(min: number | undefined, max: number | undefined, code: string, message: string) {
    if (min !== undefined && max !== undefined && min > max) throw new BadRequestException({ code, message });
  }

  /** The sort column and direction; `kind` says what the cursor must carry. */
  private orderFor(sort: GameSort | undefined, hasMaxDuration: boolean): SortOrder {
    switch (sort) {
      case 'name': return { column: 'name', dir: 'ASC', kind: 'value' };
      case 'rent-asc': return { column: 'rental_price_per_day', dir: 'ASC', kind: 'value' };
      case 'rent-desc': return { column: 'rental_price_per_day', dir: 'DESC', kind: 'value' };
      case 'buy-asc': return { column: 'purchase_price', dir: 'ASC', kind: 'value' };
      case 'buy-desc': return { column: 'purchase_price', dir: 'DESC', kind: 'value' };
      case 'newest': return { dir: 'DESC', kind: 'id' };
      default:
        return hasMaxDuration
          ? { column: 'play_duration_minutes', dir: 'DESC', kind: 'duration' }
          : { dir: 'DESC', kind: 'id' };
    }
  }

  private positionOf(game: Game, order: SortOrder): CursorPosition {
    if (order.kind === 'duration') return { id: game.id, duration: game.play_duration_minutes };
    if (order.kind === 'value') return { id: game.id, value: String(game[order.column!]) };
    return { id: game.id };
  }

  /** Rows that come after the cursor in the current sort order: (column, id) past (value, id). */
  private afterCursor({ id, duration, value }: CursorPosition, order: SortOrder): WhereOptions<Game> {
    const past = order.dir === 'ASC' ? Op.gt : Op.lt;
    if (order.kind === 'id') return { id: { [past]: id } };
    const at = order.kind === 'duration' ? duration : value;
    return {
      [Op.or]: [
        { [order.column!]: { [past]: at } },
        { [order.column!]: at, id: { [past]: id } },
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
    if (f.min_duration !== undefined) and.push({ play_duration_minutes: { [Op.gte]: f.min_duration } });
    // Player range: the game's [min_players, max_players] overlaps the requested range.
    if (f.min_players !== undefined) and.push({ max_players: { [Op.gte]: f.min_players } });
    if (f.max_players !== undefined) and.push({ min_players: { [Op.lte]: f.max_players } });
    // Age range: on the game's own age rating (min_age).
    if (f.min_age !== undefined) and.push({ min_age: { [Op.gte]: f.min_age } });
    if (f.max_age !== undefined) and.push({ min_age: { [Op.lte]: f.max_age } });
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

