import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../common/security/admin.guard.js';
import { channelSchema } from '../../config/client-config.service.js';
import type { Channel } from '../../config/client-config.service.js';
import { ClientConfigService } from '../../config/client-config.service.js';
import { ChannelsService } from '../../integrations/marketplaces/channels.service.js';
import { LaudusOperations } from '../../integrations/erp/laudus/laudus.operations.js';
import { enqueueSchema } from './sync.schemas.js';
import type { EnqueueInput } from './sync.schemas.js';
import { SyncService } from './sync.service.js';
import { JobsRepository } from './jobs.repository.js';

@Controller('sync')
@UseGuards(AdminGuard)
export class SyncController {
  constructor(
    private readonly sync: SyncService,
    private readonly jobs: JobsRepository,
    private readonly settings: ClientConfigService,
    private readonly channels: ChannelsService,
    private readonly erp: LaudusOperations,
  ) {}
  @Get('status') status() {
    return {
      clientId: this.settings.value.clientId,
      channels: this.channels.enabled(),
      capabilities: Object.fromEntries(
        this.channels
          .enabled()
          .map((c) => [c, this.channels.get(c).capabilities]),
      ),
      mappings: this.settings.value.mappings.length,
      polling: this.settings.value.polling,
    };
  }
  @Get('jobs') list() {
    return this.jobs.list().map(({ payload: _payload, ...job }) => job);
  }
  @Get('jobs/:id') get(@Param('id') id: string) {
    return this.jobs.get(id);
  }
  @Post('jobs') enqueue(@Body({ schema: enqueueSchema }) input: EnqueueInput) {
    return this.sync.enqueue(input);
  }
  @Post('jobs/:id/retry') @HttpCode(200) retry(@Param('id') id: string) {
    return this.jobs.manualRetry(id);
  }
  @Post('jobs/:id/reconcile') @HttpCode(200) reconcile(
    @Param('id') id: string,
    @Body({ schema: z.object({ externalId: z.string().min(1) }) })
    body: { externalId: string },
  ) {
    return this.jobs.reconcile(id, body.externalId);
  }
  @Post('jobs/:id/retry-after-review') @HttpCode(200) retryAfterReview(
    @Param('id') id: string,
    @Body({ schema: z.object({ verifiedNotApplied: z.literal(true) }) })
    _body: { verifiedNotApplied: true },
  ) {
    return this.jobs.retryAfterReview(id);
  }
  @Post('process') @HttpCode(200) async process() {
    await this.sync.processNext();
    return { processed: true };
  }
  @Get('erp/products') products(
    @Query('offset', {
      schema: z.coerce.number().int().nonnegative().default(0),
    })
    offset: number,
  ) {
    return this.erp.products(offset);
  }
  @Get(':channel/products') catalog(
    @Param('channel', { schema: channelSchema }) channel: Channel,
    @Query('offset', {
      schema: z.coerce.number().int().nonnegative().default(0),
    })
    offset: number,
  ) {
    return this.sync.catalog(channel, offset);
  }
  @Get(':channel/feeds/:id') feed(
    @Param('channel', { schema: channelSchema }) channel: Channel,
    @Param('id') id: string,
    @Query('type', {
      schema: z.enum(['offers', 'products']).default('products'),
    })
    type: 'offers' | 'products',
  ) {
    return this.channels.feed(channel, id, type);
  }
}
