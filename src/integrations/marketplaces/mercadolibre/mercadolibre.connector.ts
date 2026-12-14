import {
  Injectable,
  Inject,
  Logger,
} from '@nestjs/common';

import type {
  ConfigType,
} from '@nestjs/config';

import mercadolibreConfig from './mercadolibre.config.js';

import {
  MercadoLibreClient,
} from './mercadolibre.client.js';

import {
  MercadoLibreEndpoints,
} from './mercadolibre.endpoints.js';

import {
  MercadoLibreUserResponseSchema,
} from './schemas/mercadolibre-auth.schema.js';

import {
  Marketplace,
} from '../../../core/types/marketplace.enum.js';

import type {
  MarketplaceConnector,
} from '../../../core/interfaces/marketplace-connector.interface.js';

import type {
  ConnectionResult,
} from '../../../core/contracts/connection.contract.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

import {
  IntegrationError,
} from '../../../core/errors/integration.error.js';

@Injectable()
export class MercadoLibreConnector
  implements MarketplaceConnector
{
  readonly provider = Marketplace.MERCADO_LIBRE;

  private readonly logger = new Logger(
    MercadoLibreConnector.name,
  );

  constructor(
    @Inject(mercadolibreConfig.KEY)
    private readonly config: ConfigType<
      typeof mercadolibreConfig
    >,

    private readonly client: MercadoLibreClient,
  ) {}

  get sellerAccountId(): string {
    return this.config.sellerId.trim();
  }

  async testConnection(): Promise<ConnectionResult> {
    const startedAt = Date.now();

    if (!this.config.enabled) {
      return {
        connected: false,

        provider: this.provider,

        checkedAt: new Date().toISOString(),

        message: 'Mercado Libre integration is disabled',
      };
    }

    try {
      if (!this.sellerAccountId) {
        throw new IntegrationError(
          ErrorCode.CONFIGURATION_ERROR,
          'Mercado Libre seller ID is required',
          {
            provider: this.provider,
            statusCode: 503,
            retryable: false,
          },
        );
      }

      const response =
        await this.client.request<unknown>({
          endpoint: MercadoLibreEndpoints.USERS.ME,

          method: 'GET',
        });

      const result =
        MercadoLibreUserResponseSchema.safeParse(
          response.data,
        );

      if (!result.success) {
        throw new IntegrationError(
          ErrorCode.EXTERNAL_API_ERROR,
          'Invalid Mercado Libre user response',
          {
            provider: this.provider,
            statusCode: 502,
            retryable: false,
          },
        );
      }

      const user = result.data;

      if (
        String(user.id) !== this.sellerAccountId
      ) {
        throw new IntegrationError(
          ErrorCode.AUTHORIZATION_ERROR,
          'Unexpected Mercado Libre seller account',
          {
            provider: this.provider,
            statusCode: 403,
            retryable: false,
          },
        );
      }

      if (
        user.site_id !== this.config.siteId
      ) {
        throw new IntegrationError(
          ErrorCode.CONFIGURATION_ERROR,
          'Unexpected Mercado Libre site',
          {
            provider: this.provider,
            statusCode: 409,
            retryable: false,
          },
        );
      }

      this.logger.log(
        'Mercado Libre connection successful',
      );

      return {
        connected: true,

        provider: this.provider,

        checkedAt: new Date().toISOString(),

        latencyMs: Date.now() - startedAt,

        message: 'Mercado Libre seller account verified',
      };
    } catch (error) {
      const errorCode =
        error instanceof IntegrationError
          ? error.code
          : 'UNKNOWN_ERROR';

      this.logger.warn(
        `Mercado Libre connection failed: ${errorCode}`,
      );

      return {
        connected: false,

        provider: this.provider,

        checkedAt: new Date().toISOString(),

        latencyMs: Date.now() - startedAt,

        message: `Connection check failed: ${errorCode}`,
      };
    }
  }
}