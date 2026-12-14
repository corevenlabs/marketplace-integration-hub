import { Injectable, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../common/persistence/database.service.js';
import { z } from 'zod';
import { ClientConfigService } from '../../config/client-config.service.js';
import type { Channel } from '../../config/client-config.service.js';
import { ChannelsService } from '../../integrations/marketplaces/channels.service.js';
import { LaudusOperations } from '../../integrations/erp/laudus/laudus.operations.js';
import { JobsRepository } from './jobs.repository.js';
import { importedOrderSchema } from './sync.schemas.js';
import type { EnqueueInput, StoredJob } from './sync.schemas.js';
import { IntegrationError } from '../../core/errors/integration.error.js';
import {
  object,
  required,
  text,
} from '../../integrations/marketplaces/api-validation.js';
import type { ChannelOperation } from '../../integrations/marketplaces/channel.types.js';
import { renderCatalogTemplate } from '../../config/catalog-template.js';

@Injectable()
export class SyncService {
  private busy = false;
  constructor(
    private readonly jobs: JobsRepository,
    private readonly channels: ChannelsService,
    private readonly erp: LaudusOperations,
    private readonly client: ClientConfigService,
    private readonly config: ConfigService,
    private readonly database: DatabaseService,
  ) {}
  enqueue(input: EnqueueInput, immutableSnapshot = false) {
    if (!input.dryRun && this.config.getOrThrow<boolean>('DRY_RUN'))
      throw new BadRequestException('Live jobs require DRY_RUN=false');
    const adapter = this.channels.get(input.channel);
    if (
      ![
        'orders.pull',
        'order.fetch',
        'order.import',
        'erp.customer',
        'erp.invoice',
      ].includes(input.kind) &&
      !adapter.capabilities.includes(input.kind as ChannelOperation)
    )
      throw new BadRequestException(
        'Operation is not supported by this channel; provide a client-specific adapter',
      );
    return this.jobs.enqueue(
      input,
      `${this.client.value.clientId}:${input.channel}:${adapter.sellerId}`,
      immutableSnapshot,
    );
  }
  async processNext() {
    if (this.busy) return;
    const owner = randomUUID();
    const lock = `worker:${this.client.value.clientId}`;
    if (!this.database.acquire(lock, owner, 1800000)) return;
    this.busy = true;
    try {
      const feedJob = this.jobs.submitted();
      if (feedJob) {
        this.jobs.deferFeed(feedJob.id);
        try {
          const result = object(JSON.parse(feedJob.result ?? '{}'));
          const feed = await this.channels.feed(
            feedJob.channel,
            text(result.externalId),
            ['inventory', 'price'].includes(feedJob.kind)
              ? 'offers'
              : 'products',
          );
          if (feed.done)
            this.jobs.finish(
              feedJob.id,
              feed.failed ? 'needs_review' : 'completed',
              { ...result, feed: feed.data },
              feed.failed ? 'FEED_REJECTED' : undefined,
            );
        } catch {
          /* Keep submitted and retry the read later; never resubmit the write. */
        }
      }
      const job = this.jobs.claim();
      if (!job) return;
      try {
        const result = await this.execute(job);
        const submitted =
          typeof result === 'object' &&
          result !== null &&
          'submitted' in result &&
          result.submitted;
        this.jobs.finish(
          job.id,
          job.dry_run ? 'simulated' : submitted ? 'submitted' : 'completed',
          result,
        );
      } catch (error) {
        const code =
          error instanceof IntegrationError
            ? error.code
            : error instanceof z.ZodError
              ? 'VALIDATION_ERROR'
              : 'OPERATION_FAILED';
        const safe =
          Boolean(job.dry_run) ||
          ['inventory', 'price', 'orders.pull', 'order.fetch'].includes(
            job.kind,
          );
        const transient = error instanceof IntegrationError && error.retryable;
        if (safe && transient && job.attempts < 5)
          this.jobs.retry(
            job.id,
            Math.max(1000 * 2 ** job.attempts, error.retryAfterMs ?? 0),
            code,
          );
        else
          this.jobs.finish(
            job.id,
            !safe ? 'needs_review' : 'failed',
            undefined,
            code,
          );
      }
    } finally {
      this.busy = false;
      this.database.release(lock, owner);
    }
  }
  private async execute(job: StoredJob): Promise<unknown> {
    const payload = object(JSON.parse(job.payload));
    const adapter = this.channels.get(job.channel);
    const scope = `${this.client.value.clientId}:${job.channel}:${adapter.sellerId}:`;
    if (!job.dedupe_key.startsWith(scope))
      throw new Error(
        'Installation or seller changed; reconcile jobs from the previous account',
      );
    if (!job.dry_run && this.config.getOrThrow<boolean>('DRY_RUN'))
      throw new Error('Writes currently disabled');
    if (job.kind === 'order.fetch') {
      const order = await this.channels.order(job.channel, text(payload.id));
      if (
        (this.client.value.importableOrderStatuses[job.channel] ?? []).includes(
          order.status,
        )
      ) {
        this.enqueue(
          {
            channel: job.channel,
            kind: 'order.import',
            key: order.externalId,
            payload: { order },
            dryRun: Boolean(job.dry_run),
          },
          true,
        );
      }
      return { orderId: order.externalId, status: order.status };
    }
    if (job.kind === 'inventory' || job.kind === 'price') {
      const mapping = this.client.mapping(
        job.channel,
        text(payload.sku),
        typeof payload.listingId === 'string' ? payload.listingId : undefined,
        typeof payload.variationId === 'string'
          ? payload.variationId
          : undefined,
      );
      const quantity =
        job.kind === 'inventory'
          ? await this.erp.inventory(mapping)
          : undefined;
      const price =
        job.kind === 'price' ? await this.erp.price(mapping) : undefined;
      if (job.dry_run)
        return {
          sku: mapping.sku,
          listingId: mapping.listingId,
          quantity,
          price,
        };
      return adapter.execute({ operation: job.kind, mapping, quantity, price });
    }
    if (job.kind === 'orders.pull') {
      const params = z
        .object({
          from: z.iso.datetime({ offset: true }),
          to: z.iso.datetime({ offset: true }),
          offset: z.number().int().nonnegative().default(0),
        })
        .parse(payload);
      if (Date.parse(params.from) >= Date.parse(params.to))
        throw new Error('Invalid order window');
      const page = await adapter.orders(params.from, params.to, params.offset);
      if (page.nextOffset !== undefined && page.nextOffset <= params.offset)
        throw new Error('Invalid pagination cursor');
      const statuses =
        this.client.value.importableOrderStatuses[job.channel] ?? [];
      let enqueued = 0;
      for (const order of page.items) {
        if (!statuses.includes(order.status)) continue;
        importedOrderSchema.parse(order);
        // Existing imports are immutable snapshots. Subsequent changes need a dedicated lifecycle operation.
        const receiptKey = `${this.client.value.clientId}:${job.channel}:${adapter.sellerId}:${order.externalId}`;
        if (this.jobs.receipt(receiptKey)) continue;
        this.enqueue(
          {
            channel: job.channel,
            kind: 'order.import',
            key: order.externalId,
            payload: { order },
            dryRun: Boolean(job.dry_run),
          },
          true,
        );
        enqueued++;
      }
      if (page.nextOffset !== undefined)
        this.enqueue({
          channel: job.channel,
          kind: 'orders.pull',
          key: `${params.from}:${params.to}:${page.nextOffset}`,
          payload: { ...params, offset: page.nextOffset },
          dryRun: Boolean(job.dry_run),
        });
      return {
        scanned: page.items.length,
        enqueued,
        nextOffset: page.nextOffset,
      };
    }
    if (job.kind === 'order.import') {
      const order = importedOrderSchema.parse(payload.order);
      if (order.sellerId !== adapter.sellerId)
        throw new Error('Order seller mismatch');
      if (
        !(
          this.client.value.importableOrderStatuses[job.channel] ?? []
        ).includes(order.status)
      )
        throw new Error('Order status is not enabled for import');
      const key = `${this.client.value.clientId}:${job.channel}:${adapter.sellerId}:${order.externalId}`;
      const existing = this.jobs.receipt(key);
      if (existing) return { externalId: existing, deduplicated: true };
      if (job.dry_run)
        return {
          orderId: order.externalId,
          items: order.items.length,
          configured: Boolean(this.client.value.orderDefaults),
          simulated: true,
        };
      this.jobs.beginIntent(key, job.id);
      const externalId = await this.erp.importOrder(
        order,
        key,
        this.client.value.mappings.filter((m) => m.channel === job.channel),
      );
      this.jobs.saveReceipt(key, externalId);
      return { externalId };
    }
    let providerPayload = payload.providerPayload;
    if (
      ['catalog.create', 'catalog.update'].includes(job.kind) &&
      payload.sku
    ) {
      const product = await this.erp.productBySku(text(payload.sku));
      if (!product) throw new Error('ERP product not found');
      if (!product.active) throw new Error('ERP product is inactive');
      const template = this.client.value.catalogTemplates[job.channel];
      if (!template)
        throw new Error('Configure a catalog template for this channel');
      providerPayload = renderCatalogTemplate(template, product);
    }
    if (job.dry_run)
      return {
        operation: job.kind,
        id: payload.id,
        providerPayload,
        simulated: true,
      };
    if (job.kind === 'erp.customer' || job.kind === 'erp.invoice') {
      const externalId = await this.erp.create(
        job.kind === 'erp.customer' ? 'customer' : 'invoice',
        object(providerPayload),
      );
      return { externalId };
    }
    return adapter.execute({
      operation: job.kind as ChannelOperation,
      id: typeof payload.id === 'string' ? payload.id : undefined,
      payload: object(providerPayload),
    });
  }
  poll() {
    const settings = this.client.value.polling;
    if (!settings.enabled) return;
    const now = Date.now();
    const last = Number(this.jobs.checkpoint('poll:last') ?? 0);
    if (now - last < settings.intervalSeconds * 1000) return;
    const bucket = String(Math.floor(now / (settings.intervalSeconds * 1000)));
    for (const mapping of this.client.value.mappings) {
      if (!this.channels.enabled().includes(mapping.channel)) continue;
      const payload = {
        sku: mapping.sku,
        listingId: mapping.listingId,
        ...(mapping.variationId ? { variationId: mapping.variationId } : {}),
      };
      if (settings.stock)
        this.enqueue({
          channel: mapping.channel,
          kind: 'inventory',
          key: `${mapping.sku}:${mapping.listingId}:${mapping.variationId ?? ''}:${bucket}`,
          payload,
          dryRun: this.config.getOrThrow<boolean>('DRY_RUN'),
        });
      if (settings.prices)
        this.enqueue({
          channel: mapping.channel,
          kind: 'price',
          key: `${mapping.sku}:${mapping.listingId}:${mapping.variationId ?? ''}:${bucket}`,
          payload,
          dryRun: this.config.getOrThrow<boolean>('DRY_RUN'),
        });
    }
    if (settings.orders) {
      const mode = this.config.getOrThrow<boolean>('DRY_RUN')
        ? 'preview'
        : 'live';
      for (const channel of this.channels.enabled()) {
        const key = `orders:${channel}:${mode}`;
        const from =
          this.jobs.checkpoint(key) ??
          required(settings.ordersFrom, 'polling.ordersFrom');
        const to = new Date(now).toISOString();
        this.enqueue({
          channel,
          kind: 'orders.pull',
          key: `${from}:${to}:0`,
          payload: { from, to, offset: 0 },
          dryRun: mode === 'preview',
        });
        // Each complete window is durable before moving the producer cursor.
        this.jobs.setCheckpoint(key, to);
      }
    }
    this.jobs.setCheckpoint('poll:last', String(now));
  }
  async catalog(channel: Channel, offset: number) {
    return this.channels.get(channel).products(offset);
  }
}
