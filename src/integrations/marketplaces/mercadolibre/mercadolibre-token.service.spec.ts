import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';

import {
  MercadoLibreTokenService,
} from './mercadolibre-token.service.js';

import {
  MercadoLibreInMemoryTokenStore,
} from './mercadolibre-token.store.js';

import type {
  MercadoLibreAuthService,
} from './mercadolibre.auth.service.js';

import type {
  MercadoLibreStoredToken,
} from './mercadolibre-token.interface.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

import {
  IntegrationError,
} from '../../../core/errors/integration.error.js';

describe('MercadoLibreTokenService', () => {
  let service: MercadoLibreTokenService;

  let store: MercadoLibreInMemoryTokenStore;

  const exchangeAuthorizationCode = vi.fn();

  const refreshToken = vi.fn();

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
    access_token: 'new-access-token',

    refresh_token: 'new-refresh-token',

    token_type: 'Bearer',

    expires_in: 21600,

    scope: 'read write',

    user_id: 987654,
  };

  let config: typeof defaultConfig;

  beforeEach(() => {
    vi.useFakeTimers();

    vi.setSystemTime(
      new Date('2026-01-01T12:00:00.000Z'),
    );

    exchangeAuthorizationCode.mockReset();

    refreshToken.mockReset();

    config = { ...defaultConfig };

    store = new MercadoLibreInMemoryTokenStore();

    service = new MercadoLibreTokenService(
      config,

      store,

      {
        exchangeAuthorizationCode,

        refreshToken,
      } as unknown as MercadoLibreAuthService,
    );
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function createStoredToken(
    overrides: Partial<MercadoLibreStoredToken> = {},
  ): MercadoLibreStoredToken {
    const now = Date.now();

    return {
      sellerId: config.sellerId,

      accessToken: 'stored-access-token',

      refreshToken: 'stored-refresh-token',

      tokenType: 'Bearer',

      scope: 'read write',

      expiresAt: now + 21600000,

      createdAt: now,

      updatedAt: now,

      ...overrides,
    };
  }

  it('should reject a disabled integration', async () => {
    config.enabled = false;

    await expect(
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFIGURATION_ERROR,

      statusCode: 503,
    });

    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('should reject a missing seller ID', async () => {
    config.sellerId = '';

    await expect(
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFIGURATION_ERROR,
    });
  });

  it('should require authorization when no token exists', async () => {
    await expect(
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,

      statusCode: 503,

      retryable: false,
    });

    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('should authorize and store new tokens', async () => {
    exchangeAuthorizationCode.mockResolvedValue(
      tokenResponse,
    );

    await service.authorize(
      'mock-code',
      'mock-state',
    );

    expect(
      exchangeAuthorizationCode,
    ).toHaveBeenCalledWith(
      'mock-code',
      'mock-state',
    );

    const storedToken = await store.get(
      config.sellerId,
    );

    expect(storedToken).toMatchObject({
      sellerId: config.sellerId,

      accessToken: 'new-access-token',

      refreshToken: 'new-refresh-token',

      tokenType: 'Bearer',

      expiresAt: Date.now() + 21600000,

      createdAt: Date.now(),

      updatedAt: Date.now(),
    });
  });

  it('should return an existing valid access token', async () => {
    await store.save(createStoredToken());

    const token = await service.getAccessToken();

    expect(token).toBe(
      'stored-access-token',
    );

    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('should refresh an expired access token', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    const token = await service.getAccessToken();

    expect(token).toBe(
      'new-access-token',
    );

    expect(refreshToken).toHaveBeenCalledWith(
      'stored-refresh-token',
    );

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should refresh a token within the expiration buffer', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() + 120000,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    expect(
      await service.getAccessToken(),
    ).toBe('new-access-token');

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should refresh a token at the buffer boundary', async () => {
    await store.save(
      createStoredToken({
        expiresAt:
          Date.now() + config.tokenRefreshBuffer,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    expect(
      await service.getAccessToken(),
    ).toBe('new-access-token');

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should not refresh a token outside the expiration buffer', async () => {
    await store.save(
      createStoredToken({
        expiresAt:
          Date.now() +
          config.tokenRefreshBuffer +
          1000,
      }),
    );

    expect(
      await service.getAccessToken(),
    ).toBe('stored-access-token');

    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('should store both rotated tokens after refreshing', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    await service.getAccessToken();

    const storedToken = await store.get(
      config.sellerId,
    );

    expect(storedToken?.accessToken).toBe(
      'new-access-token',
    );

    expect(storedToken?.refreshToken).toBe(
      'new-refresh-token',
    );

    expect(storedToken?.expiresAt).toBe(
      Date.now() + 21600000,
    );
  });

  it('should preserve the original creation date when refreshing', async () => {
    const originalCreatedAt =
      Date.now() - 86400000;

    await store.save(
      createStoredToken({
        createdAt: originalCreatedAt,

        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    await service.getAccessToken();

    const storedToken = await store.get(
      config.sellerId,
    );

    expect(storedToken?.createdAt).toBe(
      originalCreatedAt,
    );

    expect(storedToken?.updatedAt).toBe(
      Date.now(),
    );
  });

  it('should prevent simultaneous token refresh operations', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockResolvedValue(
      tokenResponse,
    );

    const tokens = await Promise.all([
      service.getAccessToken(),

      service.getAccessToken(),

      service.getAccessToken(),

      service.getAccessToken(),

      service.getAccessToken(),
    ]);

    expect(tokens).toEqual([
      'new-access-token',

      'new-access-token',

      'new-access-token',

      'new-access-token',

      'new-access-token',
    ]);

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should reject simultaneous authorization operations', async () => {
    exchangeAuthorizationCode.mockResolvedValue(
      tokenResponse,
    );

    const first = service.authorize(
      'first-code',
      'first-state',
    );

    await expect(
      service.authorize(
        'second-code',
        'second-state',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFLICT,

      statusCode: 409,
    });

    await first;

    expect(
      exchangeAuthorizationCode,
    ).toHaveBeenCalledTimes(1);
  });

  it('should wait for an authorization already in progress', async () => {
    exchangeAuthorizationCode.mockResolvedValue(
      tokenResponse,
    );

    const authorization = service.authorize(
      'mock-code',
      'mock-state',
    );

    const accessToken = service.getAccessToken();

    await authorization;

    expect(await accessToken).toBe(
      'new-access-token',
    );

    expect(refreshToken).not.toHaveBeenCalled();
  });

  it('should require reauthorization after a failed refresh', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockRejectedValue(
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
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,

      statusCode: 503,

      retryable: false,
    });

    expect(
      await store.get(config.sellerId),
    ).toBeNull();

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should not reuse a refresh token after a failed refresh', async () => {
    await store.save(
      createStoredToken({
        expiresAt: Date.now() - 1000,
      }),
    );

    refreshToken.mockRejectedValue(
      new Error('Refresh failed'),
    );

    await expect(
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    await expect(
      service.getAccessToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(refreshToken).toHaveBeenCalledTimes(1);
  });

  it('should reject authorization for an unexpected seller', async () => {
    exchangeAuthorizationCode.mockResolvedValue({
      ...tokenResponse,

      user_id: 111111,
    });

    await expect(
      service.authorize(
        'mock-code',
        'mock-state',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHORIZATION_ERROR,

      statusCode: 403,
    });

    expect(
      await store.get(config.sellerId),
    ).toBeNull();
  });

  it('should reject tokens with invalid expiration', async () => {
    exchangeAuthorizationCode.mockResolvedValue({
      ...tokenResponse,

      expires_in: 0,
    });

    await expect(
      service.authorize(
        'mock-code',
        'mock-state',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(
      await store.get(config.sellerId),
    ).toBeNull();
  });

  it('should allow a new authorization after a failed operation', async () => {
    exchangeAuthorizationCode.mockRejectedValueOnce(
      new Error('Authorization failed'),
    );

    await expect(
      service.authorize(
        'first-code',
        'first-state',
      ),
    ).rejects.toThrow();

    exchangeAuthorizationCode.mockResolvedValueOnce(
      tokenResponse,
    );

    await service.authorize(
      'second-code',
      'second-state',
    );

    expect(
      await service.getAccessToken(),
    ).toBe('new-access-token');
  });

  it('should calculate expiration from the start of the token request', async () => {
    const startedAt = Date.now();

    exchangeAuthorizationCode.mockImplementation(
      async () => {
        vi.advanceTimersByTime(2000);

        return tokenResponse;
      },
    );

    await service.authorize(
      'mock-code',
      'mock-state',
    );

    const storedToken = await store.get(
      config.sellerId,
    );

    expect(storedToken?.expiresAt).toBe(
      startedAt + 21600000,
    );

    expect(storedToken?.updatedAt).toBe(
      startedAt + 2000,
    );
  });
});