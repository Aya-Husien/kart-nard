// categories.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/sequelize';
import { Category } from './category.model.js';
import { CACHE_KEYS, RedisCacheService } from '../infrastructure/cache/redis-cache.service.js';

/** What the API exposes; plain so it survives the Redis JSON round trip. */
export type CategoryRecord = Pick<Category, 'id' | 'name' | 'description'>;
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

@Injectable()
export class CategoriesService {
  constructor(
    @InjectModel(Category) private readonly categoryModel: typeof Category,
    private readonly cache: RedisCacheService,
  ) {}

  /** Public list, cached 10 min in Redis. Cleared on every create/update/remove below. */
  findAll(): Promise<CategoryRecord[]> {
    return this.cache.getOrLoad(CACHE_KEYS.CATEGORIES, async () =>
      (await this.categoryModel.findAll({ order: [['name', 'ASC']] })).map(
        ({ id, name, description }) => ({ id, name, description }),
      ),
    );
  }

  async findOne(id: number): Promise<Category> {
    const category = await this.categoryModel.findByPk(id);
    if (!category) this.throwNotFound(id);
    return category;
  }

  async create(dto: CreateCategoryDto): Promise<Category> {
    const category = await this.categoryModel.create({ ...dto });
    await this.cache.invalidate(CACHE_KEYS.CATEGORIES);
    return category;
  }

  async update(id: number, dto: UpdateCategoryDto): Promise<Category> {
    const category = await this.findOne(id);
    const updated = await category.update({ ...dto });
    await this.cache.invalidate(CACHE_KEYS.CATEGORIES);
    return updated;
  }

  async remove(id: number): Promise<void> {
    const deleted = await this.categoryModel.destroy({ where: { id } });
    if (deleted === 0) this.throwNotFound(id);
    await this.cache.invalidate(CACHE_KEYS.CATEGORIES);
  }

  private throwNotFound(id: number): never {
    throw new NotFoundException({
      code: 'CATEGORY_NOT_FOUND',
      message: `Category ${id} not found`,
    });
  }
}
