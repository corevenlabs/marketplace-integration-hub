import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';

import laudusConfig from './laudus.config.js';
import { LaudusEndpoints } from './laudus.endpoints.js';

import { HttpService } from '../../../common/http/http.service.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';

import {
  LaudusLoginRequestSchema,
  LaudusLoginResponseSchema,
} from './schemas/laudus-auth.schema.js';

@Injectable()
export class LaudusAuthService {
  private readonly logger = new Logger(
    LaudusAuthService.name,
  );

  private token: string | null = null;
  private expiresAt = 0;

  private loginPromise: Promise<string> | null = null;

  constructor(
    @Inject(laudusConfig.KEY)
    private readonly config: ConfigType<typeof laudusConfig>,

    private readonly httpService: HttpService,
  ) {}

  async getToken(): Promise<string> {
    this.validateConfiguration();

    if (this.isTokenValid() && this.token) {
      return this.token;
    }

    if (this.loginPromise) {
      return this.loginPromise;
    }

    this.loginPromise = this.login();

    try {
      return await this.loginPromise;
    } finally {
      this.loginPromise = null;
    }
  }

  private isTokenValid(): boolean {
    return (
      this.token !== null &&
      Date.now() <
        this.expiresAt - this.config.tokenRefreshBuffer
    );
  }

  private validateConfiguration(): void {
    if (!this.config.enabled) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Laudus integration is disabled',
        {
          provider: 'laudus',
          statusCode: 503,
        },
      );
    }

    if (
      !this.config.companyVatId.trim() ||
      !this.config.username.trim() ||
      !this.config.password
    ) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Laudus credentials are incomplete',
        {
          provider: 'laudus',
          statusCode: 503,
        },
      );
    }
  }

  private async login(): Promise<string> {
    const credentials = LaudusLoginRequestSchema.parse({
      userName: this.config.username,
      password: this.config.password,
      companyVATId: this.config.companyVatId,
    });

    this.logger.debug(
      'Requesting Laudus authentication token',
    );

    const response = await this.httpService.request<unknown>({
      url: `${this.config.baseUrl}${LaudusEndpoints.AUTH.LOGIN}`,
      method: 'POST',
      provider: 'laudus',
      timeout: this.config.timeout,
      body: credentials,
    });

    const result = LaudusLoginResponseSchema.safeParse(
      response.data,
    );

    if (!result.success) {
      throw new IntegrationError(
        ErrorCode.EXTERNAL_API_ERROR,
        'Invalid Laudus authentication response',
        {
          provider: 'laudus',
          statusCode: 502,
        },
      );
    }

    const expiration = Date.parse(result.data.expiration);

    if (
      !Number.isFinite(expiration) ||
      expiration <= Date.now()
    ) {
      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Laudus returned an expired or invalid token',
        {
          provider: 'laudus',
          statusCode: 502,
        },
      );
    }

    this.token = result.data.token;
    this.expiresAt = expiration;

    this.logger.log(
      'Laudus authentication successful',
    );

    return this.token;
  }

  invalidateToken(token?: string): void {
    if (token !== undefined && token !== this.token) {
      return;
    }

    this.token = null;
    this.expiresAt = 0;
  }
}