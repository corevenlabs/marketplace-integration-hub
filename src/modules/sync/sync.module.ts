import { Module } from '@nestjs/common';
import { ClientConfigModule } from '../../config/client-config.module.js';
import { PersistenceModule } from '../../common/persistence/persistence.module.js';
import { AdminGuard } from '../../common/security/admin.guard.js';
import { ChannelsModule } from '../../integrations/marketplaces/channels.module.js';
import { LaudusModule } from '../../integrations/erp/laudus/laudus.module.js';
import { SyncService } from './sync.service.js';
import { JobsRepository } from './jobs.repository.js';
import { SyncScheduler } from './sync.scheduler.js';
import { SyncController } from './sync.controller.js';
import { WebhooksController } from './webhooks.controller.js';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
@Module({
  imports: [
    ClientConfigModule,
    PersistenceModule,
    ChannelsModule,
    LaudusModule,
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
  ],
  providers: [
    SyncService,
    JobsRepository,
    SyncScheduler,
    AdminGuard,
    ThrottlerGuard,
  ],
  controllers: [SyncController, WebhooksController],
})
export class SyncModule {}
