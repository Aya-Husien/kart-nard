import { Controller, Get, Post, Body, Patch, Param, Delete } from '@nestjs/common';
import { GamesService } from './games.service.js';
import { CreateGameDto } from './dto/create-game.dto.js';
import { UpdateGameDto } from './dto/update-game.dto.js';
import {
  ApiCreatedResponse, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiParam, ApiTags,
} from '@nestjs/swagger';
import { TopRatedGameDto } from '../modules/reviews/top-rated-game.dto.js';
import { GameDetailDto } from './dto/game-detailes.dto.js';
import { ParseIdPipe } from '../common/pipes/parse-id.pipe.js';

@Controller('games')
export class GamesController {
  constructor(private readonly gamesService: GamesService) {}

  @Get('top-rated')
@ApiOperation({ summary: 'Top 10 games by average rating (more than 3 reviews), active or inactive, with primary image' })
@ApiOkResponse({ type: TopRatedGameDto, isArray: true })
findTopRated(): Promise<TopRatedGameDto[]> {
  return this.gamesService.findTopRated();
}
  @Post()
  create(@Body() createGameDto: CreateGameDto) {
    return this.gamesService.create(createGameDto);
  }

  @Get()
  findAll() {
    return this.gamesService.findAll();
  }

 @Get(':id')
@ApiOperation({ summary: 'Game details with all media (primary first), active or inactive' })
@ApiParam({ name: 'id', type: Number })
@ApiOkResponse({ type: GameDetailDto })
findOne(@Param('id', ParseIdPipe) id: number): Promise<GameDetailDto> {
  return this.gamesService.findOne(id);
}

  @Patch(':id')
  update(@Param('id') id: string, @Body() updateGameDto: UpdateGameDto) {
    return this.gamesService.update(+id, updateGameDto);
  }

  @Delete(':id')
  remove(@Param('id') id: string) {
    return this.gamesService.remove(+id);
  }


}
