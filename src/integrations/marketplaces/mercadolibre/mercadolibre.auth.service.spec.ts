import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import { createHash } from 'node:crypto';

import {
  MercadoLibreAuthService,
} from './mercadolibre.auth.service.js';

import {
  MercadoLibreOAuthSessionService,
} from './mercadolibre.oauth-session.service.js';

import type {
  HttpService,
} from '../../../common/http/http.service.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

import {
  IntegrationError,
} from '../../../core/errors/integration.error.js';

describe('MercadoLibreAuthService', () => {
  let service: MercadoLibreAuthService;

  let sessionService: MercadoLibreOAuthSessionService;

  const httpRequest = vi.fn();

  const defaultConfig = {
    enabled: true,

    baseUrl: 'https://api.mercadolibre.com',

    authorizationUrl: 'https://auth.mercadolibre.cl',

    clientId: '123456',

    clientSecret: 'mock-client-secret',

    redirectUri: 'https://example.test/oauth/callback',

    sellerId: '987654',

    siteId: 'MLC',

    pkceEnabled: true,

    timeout: 30000,

    tokenRefreshBuffer: 300000,
  };

  const tokenResponse = {
    access_token: 'mock-access-token',

    token_type: 'Bearer',

    expires_in: 21600,

    scope: 'read write',

    user_id: 987654,

    refresh_token: 'mock-refresh-token',
  };

  let config: typeof defaultConfig;

  beforeEach(() => {
    httpRequest.mockReset();

    config = { ...defaultConfig };

    sessionService =
      new MercadoLibreOAuthSessionService();

    service = new MercadoLibreAuthService(
      config,

      {
        request: httpRequest,
      } as unknown as HttpService,

      sessionService,
    );
  });

  function mockTokenResponse(
    data: unknown = tokenResponse,
  ): void {
    httpRequest.mockResolvedValue({
      status: 200,

      headers: {
        'content-type': 'application/json',
      },

      data,
    });
  }

  function createAuthorization(): {
    state: string;
    url: URL;
  } {
    const url = new URL(
      service.createAuthorizationUrl(),
    );

    return {
      state: url.searchParams.get('state')!,
      url,
    };
  }

  it('should generate a valid authorization URL', () => {
    const { url } = createAuthorization();

    expect(url.origin).toBe(
      'https://auth.mercadolibre.cl',
    );

    expect(url.pathname).toBe(
      '/authorization',
    );

    expect(
      url.searchParams.get('response_type'),
    ).toBe('code');

    expect(
      url.searchParams.get('client_id'),
    ).toBe(config.clientId);

    expect(
      url.searchParams.get('redirect_uri'),
    ).toBe(config.redirectUri);

    expect(
      url.searchParams.get('state'),
    ).toBeTruthy();
  });

  it('should include PKCE parameters', () => {
    const { url } = createAuthorization();

    expect(
      url.searchParams.get('code_challenge'),
    ).toBeTruthy();

    expect(
      url.searchParams.get(
        'code_challenge_method',
      ),
    ).toBe('S256');
  });

  it('should omit PKCE parameters when disabled', () => {
    config.pkceEnabled = false;

    const { url } = createAuthorization();

    expect(
      url.searchParams.has('code_challenge'),
    ).toBe(false);

    expect(
      url.searchParams.has(
        'code_challenge_method',
      ),
    ).toBe(false);
  });

  it('should not expose the client secret or verifier in the authorization URL', () => {
    const { url } = createAuthorization();

    expect(url.toString()).not.toContain(
      config.clientSecret,
    );

    expect(
      url.searchParams.has('client_secret'),
    ).toBe(false);

    expect(
      url.searchParams.has('code_verifier'),
    ).toBe(false);
  });

  it('should exchange an authorization code for tokens', async () => {
    mockTokenResponse();

    const { state, url } = createAuthorization();

    const result =
      await service.exchangeAuthorizationCode(
        'mock-authorization-code',
        state,
      );

    expect(result).toEqual(tokenResponse);

    expect(httpRequest).toHaveBeenCalledTimes(1);

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.mercadolibre.com/oauth/token',

        method: 'POST',

        provider: 'mercadolibre',

        bodyType: 'form',

        timeout: 30000,

        body: expect.any(URLSearchParams),
      }),
    );

    const body = httpRequest.mock.calls[0][0]
      .body as URLSearchParams;

    expect(body.get('grant_type')).toBe(
      'authorization_code',
    );

    expect(body.get('client_id')).toBe(
      config.clientId,
    );

    expect(body.get('client_secret')).toBe(
      config.clientSecret,
    );

    expect(body.get('code')).toBe(
      'mock-authorization-code',
    );

    expect(body.get('redirect_uri')).toBe(
      config.redirectUri,
    );

    const verifier = body.get('code_verifier');

    expect(verifier).toBeTruthy();

    const challenge = createHash('sha256')
      .update(verifier!)
      .digest('base64url');

    expect(challenge).toBe(
      url.searchParams.get('code_challenge'),
    );
  });

  it('should exchange a code without PKCE when disabled', async () => {
    config.pkceEnabled = false;

    mockTokenResponse();

    const { state } = createAuthorization();

    await service.exchangeAuthorizationCode(
      'mock-code',
      state,
    );

    const body = httpRequest.mock.calls[0][0]
      .body as URLSearchParams;

    expect(
      body.has('code_verifier'),
    ).toBe(false);
  });

  it('should reject an invalid OAuth state', async () => {
    await expect(
      service.exchangeAuthorizationCode(
        'mock-code',
        'invalid-state',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should reject an empty authorization code', async () => {
    const { state } = createAuthorization();

    await expect(
      service.exchangeAuthorizationCode(
        '',
        state,
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should reject a reused OAuth session', async () => {
    mockTokenResponse();

    const { state } = createAuthorization();

    await service.exchangeAuthorizationCode(
      'mock-code',
      state,
    );

    await expect(
      service.exchangeAuthorizationCode(
        'mock-code',
        state,
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });

  it('should refresh an access token', async () => {
    const refreshedResponse = {
      ...tokenResponse,

      access_token: 'new-access-token',

      refresh_token: 'new-refresh-token',
    };

    mockTokenResponse(refreshedResponse);

    const result = await service.refreshToken(
      'old-refresh-token',
    );

    expect(result).toEqual(
      refreshedResponse,
    );

    const body = httpRequest.mock.calls[0][0]
      .body as URLSearchParams;

    expect(body.get('grant_type')).toBe(
      'refresh_token',
    );

    expect(body.get('refresh_token')).toBe(
      'old-refresh-token',
    );

    expect(body.get('client_id')).toBe(
      config.clientId,
    );

    expect(body.get('client_secret')).toBe(
      config.clientSecret,
    );

    expect(body.has('code_verifier')).toBe(false);

    expect(body.has('code')).toBe(false);
  });

  it('should reject an invalid token response', async () => {
    mockTokenResponse({
      access_token: 'incomplete-token',
    });

    await expect(
      service.refreshToken('mock-refresh-token'),
    ).rejects.toMatchObject({
      code: ErrorCode.EXTERNAL_API_ERROR,

      statusCode: 502,

      retryable: false,
    });
  });

  it('should reject an unexpected seller account', async () => {
    mockTokenResponse({
      ...tokenResponse,

      user_id: 111111,
    });

    await expect(
      service.refreshToken('mock-refresh-token'),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHORIZATION_ERROR,

      statusCode: 403,
    });
  });

  it('should reject a disabled integration', () => {
    config.enabled = false;

    expect(() => {
      service.createAuthorizationUrl();
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.CONFIGURATION_ERROR,
      }),
    );

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should reject missing credentials', () => {
    config.clientSecret = '';

    expect(() => {
      service.createAuthorizationUrl();
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.CONFIGURATION_ERROR,
      }),
    );
  });

  it('should reject an invalid redirect URI', () => {
    config.redirectUri = 'invalid-url';

    expect(() => {
      service.createAuthorizationUrl();
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.CONFIGURATION_ERROR,
      }),
    );
  });

  it('should reject an insecure redirect URI', () => {
    config.redirectUri =
      'http://example.test/oauth/callback';

    expect(() => {
      service.createAuthorizationUrl();
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.CONFIGURATION_ERROR,
      }),
    );
  });

  it('should propagate external connection errors without retrying', async () => {
    httpRequest.mockRejectedValue(
      new IntegrationError(
        ErrorCode.CONNECTION_ERROR,
        'Connection failed',
        {
          provider: 'mercadolibre',

          statusCode: 502,

          retryable: true,
        },
      ),
    );

    await expect(
      service.refreshToken('mock-refresh-token'),
    ).rejects.toMatchObject({
      code: ErrorCode.CONNECTION_ERROR,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });
});