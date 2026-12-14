import { Injectable, Inject, Logger, Optional } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../common/persistence/database.service.js';

import type { ConfigType } from '@nestjs/config';

import mercadolibreConfig from './mercadolibre.config.js';

import { MercadoLibreAuthService } from './mercadolibre.auth.service.js';

import { MERCADOLIBRE_TOKEN_STORE } from './mercadolibre-token.interface.js';

import type {
  MercadoLibreStoredToken,
  MercadoLibreTokenStore,
} from './mercadolibre-token.interface.js';

import type { MercadoLibreTokenResponse } from './schemas/mercadolibre-auth.schema.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';

import { IntegrationError } from '../../../core/errors/integration.error.js';

@Injectable()
export class MercadoLibreTokenService {
  private readonly logger = new Logger(MercadoLibreTokenService.name);

  private readonly pendingOperations = new Map<
    string,
    Promise<MercadoLibreStoredToken>
  >();

  constructor(
    @Inject(mercadolibreConfig.KEY)
    private readonly config: ConfigType<typeof mercadolibreConfig>,

    @Inject(MERCADOLIBRE_TOKEN_STORE)
    private readonly tokenStore: MercadoLibreTokenStore,

    private readonly authService: MercadoLibreAuthService,
    @Optional() private readonly database?: DatabaseService,
  ) {}

  async authorize(code: string, state: string): Promise<void> {
    const sellerId = this.getSellerId();

    if (this.pendingOperations.has(sellerId)) {
      throw new IntegrationError(
        ErrorCode.CONFLICT,
        'Another token operation is in progress',
        {
          provider: 'mercadolibre',
          statusCode: 409,
          retryable: false,
        },
      );
    }

    const operation = this.withLock(sellerId, () =>
      this.exchangeAndSave(sellerId, code, state),
    );

    this.pendingOperations.set(sellerId, operation);

    try {
      await operation;
    } finally {
      this.pendingOperations.delete(sellerId);
    }
  }

  async getAccessToken(): Promise<string> {
    const sellerId = this.getSellerId();

    const pending = this.pendingOperations.get(sellerId);

    if (pending) {
      const token = await pending;

      return token.accessToken;
    }

    const operation = this.withLock(sellerId, () =>
      this.getValidToken(sellerId),
    );

    this.pendingOperations.set(sellerId, operation);

    try {
      const token = await operation;

      return token.accessToken;
    } finally {
      this.pendingOperations.delete(sellerId);
    }
  }

  private async getValidToken(
    sellerId: string,
  ): Promise<MercadoLibreStoredToken> {
    const token = await this.tokenStore.get(sellerId);

    if (!token) {
      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Mercado Libre authorization is required',
        {
          provider: 'mercadolibre',
          statusCode: 503,
          retryable: false,
        },
      );
    }

    if (Date.now() < token.expiresAt - this.config.tokenRefreshBuffer) {
      return token;
    }

    return this.refreshAndSave(token);
  }

  private async exchangeAndSave(
    sellerId: string,
    code: string,
    state: string,
  ): Promise<MercadoLibreStoredToken> {
    const requestStartedAt = Date.now();

    const response = await this.authService.exchangeAuthorizationCode(
      code,
      state,
    );

    const token = this.buildStoredToken(sellerId, response, requestStartedAt);

    await this.tokenStore.save(token);

    this.logger.log('Mercado Libre authorization stored');

    return token;
  }

  private async refreshAndSave(
    currentToken: MercadoLibreStoredToken,
  ): Promise<MercadoLibreStoredToken> {
    this.logger.debug('Refreshing Mercado Libre access token');

    const requestStartedAt = Date.now();

    try {
      const response = await this.authService.refreshToken(
        currentToken.refreshToken,
      );

      const token = this.buildStoredToken(
        currentToken.sellerId,
        response,
        requestStartedAt,
        currentToken.createdAt,
      );

      await this.tokenStore.save(token);

      this.logger.log('Mercado Libre token refreshed successfully');

      return token;
    } catch {
      // Do not reuse a refresh token after
      // an unsuccessful or ambiguous exchange.
      await this.tokenStore.delete(currentToken.sellerId);

      this.logger.warn(
        'Mercado Libre token refresh failed. Reauthorization required',
      );

      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Mercado Libre reauthorization is required',
        {
          provider: 'mercadolibre',
          statusCode: 503,
          retryable: false,
        },
      );
    }
  }

  private buildStoredToken(
    sellerId: string,
    response: MercadoLibreTokenResponse,
    requestStartedAt: number,
    createdAt?: number,
  ): MercadoLibreStoredToken {
    if (String(response.user_id) !== sellerId) {
      throw new IntegrationError(
        ErrorCode.AUTHORIZATION_ERROR,
        'Unexpected Mercado Libre seller account',
        {
          provider: 'mercadolibre',
          statusCode: 403,
          retryable: false,
        },
      );
    }

    const now = Date.now();

    const expiresAt = requestStartedAt + response.expires_in * 1000;

    if (!Number.isSafeInteger(expiresAt) || expiresAt <= now) {
      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Invalid Mercado Libre token expiration',
        {
          provider: 'mercadolibre',
          statusCode: 502,
          retryable: false,
        },
      );
    }

    return {
      sellerId,

      accessToken: response.access_token,

      refreshToken: response.refresh_token,

      tokenType: response.token_type,

      scope: response.scope,

      expiresAt,

      createdAt: createdAt ?? now,

      updatedAt: now,
    };
  }

  private getSellerId(): string {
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

    if (!this.config.sellerId.trim()) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre seller ID is required',
        {
          provider: 'mercadolibre',
          statusCode: 503,
          retryable: false,
        },
      );
    }

    return this.config.sellerId.trim();
  }

  private async withLock<T>(
    sellerId: string,
    action: () => Promise<T>,
  ): Promise<T> {
    const owner = randomUUID();
    const key = `ml-token:${sellerId}`;
    if (this.database && !this.database.acquire(key, owner, 120000)) {
      throw new IntegrationError(
        ErrorCode.CONFLICT,
        'Token operation already in progress',
        { provider: 'mercadolibre', statusCode: 409, retryable: true },
      );
    }
    try {
      return await action();
    } finally {
      this.database?.release(key, owner);
    }
  }
}
