// categories.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Category } from './category.model.js';
import { TtlCache, listCacheTtl } from '../../common/cache/ttl-cache.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

@Injectable()
export class CategoriesService {
  /** Public list, 10 min. Cleared on every create/update/remove below. */
  private readonly listCache = new TtlCache<Category[]>(listCacheTtl());

  constructor(
    @InjectModel(Category) private readonly categoryModel: typeof Category,
  ) {}

  findAll(): Promise<Category[]> {
    return this.listCache.getOrLoad(() =>
      this.categoryModel.findAll({ order: [['name', 'ASC']] }),
    );
  }

  async findOne(id: number): Promise<Category> {
    const category = await this.categoryModel.findByPk(id);
    if (!category) this.throwNotFound(id);
    return category;
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const category = await this.categoryModel.create({ ...dto });
    this.listCache.invalidate();
    return category;
  }

  async update(id: number, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);
    const updated = await category.update({ ...dto });
    this.listCache.invalidate();
    return updated;
  }

  async remove(id: number): Promise<void> {
    const deleted = await this.categoryModel.destroy({ where: { id } });
    if (deleted === 0) this.throwNotFound(id);
    this.listCache.invalidate();
  }

  private throwNotFound(id: number): never {
    throw new NotFoundException({
      code: 'CATEGORY_NOT_FOUND',
      message: `Category ${id} not found`,
    });
  }
}
