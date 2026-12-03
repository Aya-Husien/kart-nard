import { Injectable } from '@nestjs/common';
import type { Transaction } from 'sequelize';
import {
  OutboxRepository,
  type CreateOutboxEventValues,
} from './outbox.repository.js';
import { OutboxEvent } from './models/outbox-event.model.js';

@Injectable()
export class OutboxService {
  constructor(
    private readonly outboxRepository: OutboxRepository,
  ) {}

  /**
   * Adds an event to the outbox using the caller's transaction.
   *
   * This method intentionally does not create or commit transactions.
   */
  async addEvent(
    event: CreateOutboxEventValues,
    transaction: Transaction,
  ): Promise<OutboxEvent> {
    return this.outboxRepository.create(event, transaction);
  }
}