import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { ConfigType } from '@nestjs/config';

import laudusConfig from './laudus.config.js';
import { LaudusAuthService } from './laudus.auth.service.js';

import { HttpService } from '../../../common/http/http.service.js';

import type {
  HttpMethod,
  HttpResponse,
} from '../../../common/http/http.types.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';

export interface LaudusRequestOptions {
  endpoint: string;
  method?: HttpMethod;
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  timeout?: number;
}

@Injectable()
export class LaudusClient {
  constructor(
    @Inject(laudusConfig.KEY)
    private readonly config: ConfigType<typeof laudusConfig>,

    private readonly authService: LaudusAuthService,
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  async request<T = unknown>(
    options: LaudusRequestOptions,
  ): Promise<HttpResponse<T>> {
    const method = options.method ?? 'GET';

    // Laudus uses POST for its documented list queries. No caller-controlled bypass.
    const isReadOperation =
      method === 'GET' ||
      method === 'HEAD' ||
      (method === 'POST' &&
        /^\/(production\/products|production\/warehouses|sales\/customers|sales\/orders|sales\/invoices)\/list$/.test(
          options.endpoint,
        ));

    const dryRun = this.configService.getOrThrow<boolean>('DRY_RUN');

    if (dryRun && !isReadOperation) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Write operations are blocked in dry-run mode',
        {
          provider: 'laudus',
          statusCode: 409,
          retryable: false,
        },
      );
    }

    const url = this.buildUrl(options.endpoint);

    const token = await this.authService.getToken();

    try {
      return await this.execute<T>(url, token, options);
    } catch (error) {
      if (
        error instanceof IntegrationError &&
        error.code === ErrorCode.AUTHENTICATION_ERROR
      ) {
        this.authService.invalidateToken(token);

        if (isReadOperation) {
          const newToken = await this.authService.getToken();

          return this.execute<T>(url, newToken, options);
        }
      }

      throw error;
    }
  }

  private async execute<T>(
    url: string,
    token: string,
    options: LaudusRequestOptions,
  ): Promise<HttpResponse<T>> {
    return this.httpService.request<T>({
      url,
      method: options.method ?? 'GET',
      provider: 'laudus',

      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
      },

      query: options.query,
      body: options.body,

      timeout: options.timeout ?? this.config.timeout,
    });
  }

  private buildUrl(endpoint: string): string {
    if (
      !endpoint.startsWith('/') ||
      endpoint.startsWith('//') ||
      endpoint.includes('\\')
    ) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'Invalid Laudus endpoint',
        {
          provider: 'laudus',
          statusCode: 400,
        },
      );
    }

    const baseUrl = new URL(this.config.baseUrl);
    const url = new URL(endpoint, baseUrl);

    if (
      url.origin !== baseUrl.origin ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password
    ) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'Unauthorized Laudus URL',
        {
          provider: 'laudus',
          statusCode: 400,
        },
      );
    }

    return url.toString();
  }
}
