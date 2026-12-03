import { Injectable } from '@nestjs/common';
import { SubscriptionsRepository } from '../repositries/subscriptions.repository.js';
import type { AdminSubscriptionQueryDto } from '../dto/admin-subscription-query.dto.js';

const DEFAULT_PAGE_SIZE = 20;

@Injectable()
export class SubscriptionQueryService {
  constructor(private readonly repository: SubscriptionsRepository) {}

  async listForAdmin(query: AdminSubscriptionQueryDto) {
    const limit = query.limit ?? DEFAULT_PAGE_SIZE;
    const rows = await this.repository.listForAdmin({
      status: query.status,
      cursor: query.cursor,
      limit: limit + 1,
    });
    const has_more = rows.length > limit;
    const items = has_more ? rows.slice(0, limit) : rows;
    return {
      items,
      next_cursor: has_more ? Number(items[items.length - 1]!.id) : null,
      has_more,
    };
  }

  async getMine(userId: number) {
    return { items: await this.repository.listMine(userId) };
  }
}
