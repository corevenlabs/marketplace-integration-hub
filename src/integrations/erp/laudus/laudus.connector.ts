import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import laudusConfig from './laudus.config.js';
import { LaudusAuthService } from './laudus.auth.service.js';
import { LaudusClient } from './laudus.client.js';
import { LaudusOperations } from './laudus.operations.js';
import type { QueryParams } from '../../../core/contracts/pagination.contract.js';

import { Erp } from '../../../core/types/erp.enum.js';

import type { ErpConnector } from '../../../core/interfaces/erp-connector.interface.js';

import type { ConnectionResult } from '../../../core/contracts/connection.contract.js';

import { IntegrationError } from '../../../core/errors/integration.error.js';

@Injectable()
export class LaudusConnector implements ErpConnector {
  readonly provider = Erp.LAUDUS;

  private readonly logger = new Logger(LaudusConnector.name);

  constructor(
    @Inject(laudusConfig.KEY)
    private readonly config: ConfigType<typeof laudusConfig>,

    private readonly authService: LaudusAuthService,
    private readonly client: LaudusClient,
    private readonly operations: LaudusOperations,
  ) {}

  async testConnection(): Promise<ConnectionResult> {
    const startedAt = Date.now();

    if (!this.config.enabled) {
      return {
        connected: false,
        provider: this.provider,
        checkedAt: new Date().toISOString(),
        message: 'Laudus integration is disabled',
      };
    }

    try {
      await this.authService.getToken();
      await this.client.request({
        endpoint: '/production/warehouses/list',
        method: 'POST',
        body: { options: { offset: 0, limit: 1 }, fields: ['warehouseId'] },
      });

      this.logger.log('Laudus API connection verified');

      return {
        connected: true,
        provider: this.provider,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        message: 'Laudus API connection verified',
      };
    } catch (error) {
      const errorCode =
        error instanceof IntegrationError ? error.code : 'UNKNOWN_ERROR';

      this.logger.warn(`Laudus connection check failed: ${errorCode}`);

      return {
        connected: false,
        provider: this.provider,
        checkedAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
        message: `Connection check failed: ${errorCode}`,
      };
    }
  }
  async getProducts(params: QueryParams = {}) {
    const offset =
      params.cursor === undefined
        ? Math.max(0, (params.page ?? 1) - 1) * (params.limit ?? 50)
        : Number(params.cursor);
    const limit = params.limit ?? 50;
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      !Number.isSafeInteger(limit) ||
      limit < 1 ||
      limit > 100
    )
      throw new Error('Invalid ERP pagination');
    const page = await this.operations.products(offset, limit);
    return {
      items: page.items,
      hasMore: page.nextOffset !== undefined,
      nextCursor:
        page.nextOffset === undefined ? undefined : String(page.nextOffset),
      limit,
    };
  }
  async getProductBySku(sku: string) {
    return this.operations.productBySku(sku);
  }
}
