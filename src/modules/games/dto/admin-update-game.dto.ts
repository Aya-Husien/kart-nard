import { PartialType, OmitType } from '@nestjs/swagger';
import { AdminCreateGameDto } from './admin-create-game.dto.js';

// Stock can be edited by admin; rented_quantity is deliberately never accepted from clients.
export class AdminUpdateGameDto extends PartialType(OmitType(AdminCreateGameDto, ['primary_index'] as const)) {}
