import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import type { WhereOptions } from 'sequelize';
import { PackageDto } from './dto/package.dto.js';
import type { PackageQueryDto } from './dto/package-query.dto.js';
import { Package } from './package.model.js';

@Injectable()
export class PackagesService {
  constructor(@InjectModel(Package) private readonly packageModel: typeof Package) {}

  /** Active packages only. The table is tiny and bounded, so there is no pagination. */
  async findAll(query: PackageQueryDto): Promise<PackageDto[]> {
    const where: WhereOptions<Package> = { status: 'ACTIVE' };
    if (query.kind) where.kind = query.kind;

    const rows = await this.packageModel.findAll({
      where,
      order: [['kind', 'ASC'], ['games_per_week', 'ASC'], ['id', 'ASC']],
    });
    return rows.map(PackageDto.of);
  }
}
