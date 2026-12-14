import {
  Injectable,
  Inject,
  Logger,
} from '@nestjs/common';

import type { ConfigType } from '@nestjs/config';

import mercadolibreConfig from './mercadolibre.config.js';

import { MercadoLibreEndpoints } from './mercadolibre.endpoints.js';

import {
  MercadoLibreOAuthSessionService,
} from './mercadolibre.oauth-session.service.js';

import { HttpService } from '../../../common/http/http.service.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';

import { IntegrationError } from '../../../core/errors/integration.error.js';

import {
  MercadoLibreAuthorizationCodeSchema,
  MercadoLibreRefreshTokenSchema,
  MercadoLibreTokenResponseSchema,
  MercadoLibreOAuthCallbackSchema,
} from './schemas/mercadolibre-auth.schema.js';

import type {
  MercadoLibreTokenResponse,
} from './schemas/mercadolibre-auth.schema.js';

@Injectable()
export class MercadoLibreAuthService {
  private readonly logger = new Logger(
    MercadoLibreAuthService.name,
  );

  constructor(
    @Inject(mercadolibreConfig.KEY)
    private readonly config: ConfigType<
      typeof mercadolibreConfig
    >,

    private readonly httpService: HttpService,

    private readonly sessionService:
      MercadoLibreOAuthSessionService,
  ) {}

  createAuthorizationUrl(): string {
    this.validateConfiguration();

    const session = this.sessionService.create(
      this.config.pkceEnabled,
    );

    const url = new URL(
      MercadoLibreEndpoints.AUTH.AUTHORIZE,
      this.config.authorizationUrl,
    );

    url.searchParams.set(
      'response_type',
      'code',
    );

    url.searchParams.set(
      'client_id',
      this.config.clientId,
    );

    url.searchParams.set(
      'redirect_uri',
      this.config.redirectUri,
    );

    url.searchParams.set(
      'state',
      session.state,
    );

    if (
      session.codeChallenge &&
      session.codeChallengeMethod
    ) {
      url.searchParams.set(
        'code_challenge',
        session.codeChallenge,
      );

      url.searchParams.set(
        'code_challenge_method',
        session.codeChallengeMethod,
      );
    }

    this.logger.log(
      'Mercado Libre authorization URL generated',
    );

    return url.toString();
  }

  async exchangeAuthorizationCode(
    code: string,
    state: string,
  ): Promise<MercadoLibreTokenResponse> {
    this.validateConfiguration();

    const callback =
      MercadoLibreOAuthCallbackSchema.safeParse({
        code,
        state,
      });

    if (!callback.success) {
      throw new IntegrationError(
        ErrorCode.VALIDATION_ERROR,
        'Invalid OAuth callback',
        {
          provider: 'mercadolibre',
          statusCode: 400,
        },
      );
    }

    const session = this.sessionService.consume(
      callback.data.state,
    );

    const payload =
      MercadoLibreAuthorizationCodeSchema.parse({
        grant_type: 'authorization_code',

        client_id: this.config.clientId,

        client_secret: this.config.clientSecret,

        code: callback.data.code,

        redirect_uri: this.config.redirectUri,

        code_verifier: session.codeVerifier,
      });

    const body = new URLSearchParams();

    for (const [key, value] of Object.entries(payload)) {
      if (value !== undefined) {
        body.set(key, String(value));
      }
    }

    return this.requestToken(body);
  }

  async refreshToken(
    refreshToken: string,
  ): Promise<MercadoLibreTokenResponse> {
    this.validateConfiguration();

    const payload =
      MercadoLibreRefreshTokenSchema.parse({
        grant_type: 'refresh_token',

        client_id: this.config.clientId,

        client_secret: this.config.clientSecret,

        refresh_token: refreshToken,
      });

    const body = new URLSearchParams();

    for (const [key, value] of Object.entries(payload)) {
      body.set(key, String(value));
    }

    return this.requestToken(body);
  }

  private async requestToken(
    body: URLSearchParams,
  ): Promise<MercadoLibreTokenResponse> {
    this.logger.debug(
      'Requesting Mercado Libre OAuth token',
    );

    const response =
      await this.httpService.request<unknown>({
        url: `${this.config.baseUrl}${MercadoLibreEndpoints.AUTH.TOKEN}`,

        method: 'POST',

        provider: 'mercadolibre',

        body,

        bodyType: 'form',

        timeout: this.config.timeout,
      });

    const result =
      MercadoLibreTokenResponseSchema.safeParse(
        response.data,
      );

    if (!result.success) {
      throw new IntegrationError(
        ErrorCode.EXTERNAL_API_ERROR,
        'Invalid Mercado Libre token response',
        {
          provider: 'mercadolibre',
          statusCode: 502,
          retryable: false,
        },
      );
    }

    if (
      this.config.sellerId &&
      String(result.data.user_id) !==
        this.config.sellerId
    ) {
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

    this.logger.log(
      'Mercado Libre OAuth token received',
    );

    return result.data;
  }

  private validateConfiguration(): void {
    if (!this.config.enabled) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre integration is disabled',
        {
          provider: 'mercadolibre',
          statusCode: 503,
        },
      );
    }

    if (
      !this.config.clientId ||
      !this.config.clientSecret ||
      !this.config.redirectUri
    ) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre credentials are incomplete',
        {
          provider: 'mercadolibre',
          statusCode: 503,
        },
      );
    }

    let redirectUri: URL;

    try {
      redirectUri = new URL(
        this.config.redirectUri,
      );
    } catch {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Invalid Mercado Libre redirect URI',
        {
          provider: 'mercadolibre',
          statusCode: 503,
        },
      );
    }

    if (
      redirectUri.protocol !== 'https:' ||
      redirectUri.username ||
      redirectUri.password ||
      redirectUri.hash
    ) {
      throw new IntegrationError(
        ErrorCode.CONFIGURATION_ERROR,
        'Mercado Libre requires a valid HTTPS redirect URI',
        {
          provider: 'mercadolibre',
          statusCode: 503,
        },
      );
    }
  }
}