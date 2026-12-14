import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../common/persistence/database.service.js';
import {
  ClientConfigService,
  clientSchema,
} from '../../config/client-config.service.js';
import type { ChannelsService } from '../../integrations/marketplaces/channels.service.js';
import type { LaudusOperations } from '../../integrations/erp/laudus/laudus.operations.js';
import { IntegrationError } from '../../core/errors/integration.error.js';
import { ErrorCode } from '../../core/errors/error-code.enum.js';
import { JobsRepository } from './jobs.repository.js';
import { SyncService } from './sync.service.js';

describe('sync orchestration', () => {
  let database: DatabaseService;
  let jobs: JobsRepository;
  let service: SyncService;
  let config: ConfigService;
  const adapter = {
    sellerId: 'seller',
    capabilities: ['inventory', 'price', 'catalog.create'],
    execute: vi.fn(),
    orders: vi.fn(),
    products: vi.fn(),
  };
  const erp = {
    inventory: vi.fn(),
    price: vi.fn(),
    importOrder: vi.fn(),
    create: vi.fn(),
  };
  const settings = {
    value: clientSchema.parse({
      clientId: 'demo',
      mappings: [
        {
          sku: 'SKU',
          erpProductId: '1',
          listingId: 'MLC1',
          channel: 'mercadolibre',
          warehouseIds: ['B1'],
        },
      ],
      importableOrderStatuses: { mercadolibre: ['paid'] },
    }),
    mapping: vi.fn(),
  };
  const order = {
    externalId: '123',
    sellerId: 'seller',
    status: 'paid',
    currency: 'CLP',
    createdAt: '2026-01-01T00:00:00Z',
    shipping: '0',
    items: [{ sku: 'SKU', name: 'Product', quantity: 1, unitPrice: '1190' }],
  };
  beforeEach(() => {
    vi.resetAllMocks();
    config = new ConfigService({ DATABASE_PATH: ':memory:', DRY_RUN: false });
    database = new DatabaseService(config);
    jobs = new JobsRepository(database);
    settings.mapping.mockReturnValue(settings.value.mappings[0]);
    erp.inventory.mockResolvedValue(7);
    adapter.execute.mockResolvedValue({ externalId: 'MLC1' });
    service = new SyncService(
      jobs,
      {
        get: () => adapter,
        enabled: () => ['mercadolibre'],
      } as unknown as ChannelsService,
      erp as unknown as LaudusOperations,
      settings as unknown as ClientConfigService,
      config,
      database,
    );
  });
  afterEach(() => database.onModuleDestroy());
  it('previews ERP stock without changing the marketplace', async () => {
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'inventory',
      key: 'preview',
      payload: { sku: 'SKU' },
      dryRun: true,
    });
    await service.processNext();
    expect(erp.inventory).toHaveBeenCalled();
    expect(adapter.execute).not.toHaveBeenCalled();
    expect(jobs.get(job.id).status).toBe('simulated');
    expect(JSON.parse(jobs.get(job.id).result!).quantity).toBe(7);
  });
  it('honors the global write switch both at enqueue and execution', async () => {
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'inventory',
      key: 'live',
      payload: { sku: 'SKU' },
      dryRun: false,
    });
    config.set('DRY_RUN', true);
    expect(() =>
      service.enqueue({
        channel: 'mercadolibre',
        kind: 'price',
        key: 'blocked',
        payload: {},
        dryRun: false,
      }),
    ).toThrow('DRY_RUN');
    await service.processNext();
    expect(adapter.execute).not.toHaveBeenCalled();
    expect(jobs.get(job.id).status).toBe('failed');
  });
  it('persists rate-limit backoff and does not spin or lose the job', async () => {
    adapter.execute.mockRejectedValue(
      new IntegrationError(ErrorCode.RATE_LIMIT, 'limited', {
        retryable: true,
        retryAfterMs: 60000,
      }),
    );
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'inventory',
      key: 'stock',
      payload: { sku: 'SKU' },
      dryRun: false,
    });
    await service.processNext();
    const saved = jobs.get(job.id);
    expect(saved.status).toBe('retrying');
    expect(saved.available_at).toBeGreaterThan(Date.now() + 59000);
    await service.processNext();
    expect(adapter.execute).toHaveBeenCalledTimes(1);
  });
  it('deduplicates the same external order even under a different job key', async () => {
    erp.importOrder.mockResolvedValue('ERP-1');
    for (const key of ['first', 'repeated']) {
      service.enqueue({
        channel: 'mercadolibre',
        kind: 'order.import',
        key,
        payload: { order },
        dryRun: false,
      });
      await service.processNext();
    }
    expect(erp.importOrder).toHaveBeenCalledTimes(1);
  });
  it('requires review after an ambiguous create instead of retrying', async () => {
    erp.importOrder.mockRejectedValue(
      new IntegrationError(ErrorCode.TIMEOUT, 'timeout', { retryable: true }),
    );
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'order.import',
      key: 'ambiguous',
      payload: { order },
      dryRun: false,
    });
    await service.processNext();
    expect(jobs.get(job.id).status).toBe('needs_review');
    await service.processNext();
    expect(erp.importOrder).toHaveBeenCalledTimes(1);
  });
  it('does not import orders belonging to another seller', async () => {
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'order.import',
      key: 'wrong',
      payload: { order: { ...order, sellerId: 'other' } },
      dryRun: false,
    });
    await service.processNext();
    expect(erp.importOrder).not.toHaveBeenCalled();
    expect(jobs.get(job.id).status).toBe('needs_review');
  });
  it('keeps accepted asynchronous feeds separate from confirmed completion', async () => {
    adapter.execute.mockResolvedValue({
      externalId: 'feed-id',
      submitted: true,
    });
    const job = service.enqueue({
      channel: 'mercadolibre',
      kind: 'catalog.create',
      key: 'feed',
      payload: { providerPayload: { title: 'Product' } },
      dryRun: false,
    });
    await service.processNext();
    expect(jobs.get(job.id).status).toBe('submitted');
  });
});
