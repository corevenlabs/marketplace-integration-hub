import { Injectable, Inject } from '@nestjs/common';

import { ConfigService } from '@nestjs/config';

import type { ConfigType } from '@nestjs/config';

import mercadolibreConfig from './mercadolibre.config.js';

import { MercadoLibreTokenService } from './mercadolibre-token.service.js';

import { HttpService } from '../../../common/http/http.service.js';

import type {
  HttpMethod,
  HttpResponse,
  HttpBodyType,
} from '../../../common/http/http.types.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';

import { IntegrationError } from '../../../core/errors/integration.error.js';

export interface MercadoLibreRequestOptions {
  endpoint: string;

  method?: HttpMethod;

  query?: Record<string, string | number | boolean | undefined>;

  body?: unknown;
  bodyType?: HttpBodyType;

  timeout?: number;
}

@Injectable()
export class MercadoLibreClient {
  constructor(
    @Inject(mercadolibreConfig.KEY)
    private readonly config: ConfigType<typeof mercadolibreConfig>,

    private readonly tokenService: MercadoLibreTokenService,

    private readonly httpService: HttpService,

    private readonly configService: ConfigService,
  ) {}

  async request<T = unknown>(
    options: MercadoLibreRequestOptions,
  ): Promise<HttpResponse<T>> {
    this.validateConfiguration();

    const method = options.method ?? 'GET';

    const dryRun = this.configService.getOrThrow<boolean>('DRY_RUN');

    const isReadOperation = method === 'GET' || method === 'HEAD';

    if (dryRun && !isReadOperation) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre write operation blocked by dry-run mode',
        {
          provider: 'mercadolibre',
          statusCode: 409,
          retryable: false,
        },
      );
    }

    const url = this.buildUrl(options.endpoint);

    const accessToken = await this.tokenService.getAccessToken();

    return this.httpService.request<T>({
      url,

      method,

      provider: 'mercadolibre',

      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },

      query: options.query,

      body: options.body,
      bodyType: options.bodyType,

      timeout: options.timeout ?? this.config.timeout,
    });
  }

  private buildUrl(endpoint: string): string {
    if (
      !endpoint.startsWith('/') ||
      endpoint.startsWith('//') ||
      endpoint.includes('\\') ||
      endpoint.includes('?') ||
      endpoint.includes('#') ||
      endpoint
        .split('')
        .some(
          (character) =>
            character.charCodeAt(0) <= 32 || character.charCodeAt(0) === 127,
        )
    ) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'Invalid Mercado Libre endpoint',
        {
          provider: 'mercadolibre',
          statusCode: 400,
          retryable: false,
        },
      );
    }

    const baseUrl = new URL(this.config.baseUrl);

    const url = new URL(endpoint, baseUrl);

    if (
      url.protocol !== 'https:' ||
      url.origin !== baseUrl.origin ||
      url.origin !== 'https://api.mercadolibre.com' ||
      url.username ||
      url.password
    ) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'Unauthorized Mercado Libre API URL',
        {
          provider: 'mercadolibre',
          statusCode: 400,
          retryable: false,
        },
      );
    }

    if (url.pathname === '/oauth' || url.pathname.startsWith('/oauth/')) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'OAuth operations must use the authentication service',
        {
          provider: 'mercadolibre',
          statusCode: 400,
          retryable: false,
        },
      );
    }

    return url.toString();
  }

  private validateConfiguration(): void {
    if (!this.config.enabled) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre integration is disabled',
        {
          provider: 'mercadolibre',
          statusCode: 503,
          retryable: false,
        },
      );
    }
  }
}
