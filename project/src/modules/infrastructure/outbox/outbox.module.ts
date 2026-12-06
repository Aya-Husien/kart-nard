import { Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';

import { QueueModule } from '../queue/queue.module.js';
import { OutboxEvent } from './models/outbox-event.model.js';
import { OutboxRepository } from './outbox.repository.js';
import { OutboxService } from './outbox.service.js';
import { OutboxDispatcherService } from './outbox-dispatcher.service.js';

@Module({
  imports: [
    SequelizeModule.forFeature([OutboxEvent]),
    QueueModule,
  ],
  providers: [
    OutboxRepository,
    OutboxService,
    OutboxDispatcherService,
  ],
  exports: [
    OutboxService,
  ],
})
export class OutboxModule {}