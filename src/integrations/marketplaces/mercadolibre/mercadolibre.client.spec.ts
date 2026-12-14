import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import type { ConfigService } from '@nestjs/config';

import {
  MercadoLibreClient,
} from './mercadolibre.client.js';

import type {
  MercadoLibreTokenService,
} from './mercadolibre-token.service.js';

import type {
  HttpService,
} from '../../../common/http/http.service.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

import {
  IntegrationError,
} from '../../../core/errors/integration.error.js';

describe('MercadoLibreClient', () => {
  let client: MercadoLibreClient;

  const getAccessToken = vi.fn();

  const httpRequest = vi.fn();

  const getOrThrow = vi.fn();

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

  const mockResponse = {
    status: 200,

    headers: {
      'content-type': 'application/json',
    },

    data: {
      id: 987654,

      nickname: 'mock-seller',

      site_id: 'MLC',
    },
  };

  let config: typeof defaultConfig;

  beforeEach(() => {
    getAccessToken.mockReset();

    httpRequest.mockReset();

    getOrThrow.mockReset();

    config = { ...defaultConfig };

    getAccessToken.mockResolvedValue(
      'mock-access-token',
    );

    httpRequest.mockResolvedValue(
      mockResponse,
    );

    getOrThrow.mockReturnValue(true);

    client = new MercadoLibreClient(
      config,

      {
        getAccessToken,
      } as unknown as MercadoLibreTokenService,

      {
        request: httpRequest,
      } as unknown as HttpService,

      {
        getOrThrow,
      } as unknown as ConfigService,
    );
  });

  it('should perform an authenticated GET request', async () => {
    const result = await client.request({
      endpoint: '/users/me',

      method: 'GET',
    });

    expect(result).toEqual(mockResponse);

    expect(getAccessToken).toHaveBeenCalledTimes(1);

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.mercadolibre.com/users/me',

        method: 'GET',

        provider: 'mercadolibre',

        timeout: 30000,

        headers: expect.objectContaining({
          Authorization: 'Bearer mock-access-token',

          Accept: 'application/json',
        }),
      }),
    );
  });

  it('should use GET as the default method', async () => {
    await client.request({
      endpoint: '/users/me',
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
      }),
    );
  });

  it('should forward query parameters', async () => {
    const query = {
      offset: 0,

      limit: 50,

      status: 'paid',
    };

    await client.request({
      endpoint: '/orders/search',

      method: 'GET',

      query,
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        query,
      }),
    );
  });

  it('should support a custom request timeout', async () => {
    await client.request({
      endpoint: '/users/me',

      timeout: 15000,
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        timeout: 15000,
      }),
    );
  });

  it('should reject a disabled integration', async () => {
    config.enabled = false;

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFIGURATION_ERROR,
    });

    expect(getAccessToken).not.toHaveBeenCalled();

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should allow GET requests in dry-run mode', async () => {
    getOrThrow.mockReturnValue(true);

    await expect(
      client.request({
        endpoint: '/users/me',

        method: 'GET',
      }),
    ).resolves.toEqual(mockResponse);

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });

  it('should allow HEAD requests in dry-run mode', async () => {
    getOrThrow.mockReturnValue(true);

    await client.request({
      endpoint: '/users/me',

      method: 'HEAD',
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'HEAD',
      }),
    );
  });

  it.each([
    'POST',

    'PUT',

    'PATCH',

    'DELETE',
  ] as const)(
    'should block %s requests in dry-run mode',

    async (method) => {
      getOrThrow.mockReturnValue(true);

      await expect(
        client.request({
          endpoint: '/items/mock-item',

          method,

          body: {
            available_quantity: 10,
          },
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.CONFIGURATION_ERROR,

        statusCode: 409,
      });

      expect(getAccessToken).not.toHaveBeenCalled();

      expect(httpRequest).not.toHaveBeenCalled();
    },
  );

  it('should allow write operations when dry-run is disabled', async () => {
    getOrThrow.mockReturnValue(false);

    const body = {
      available_quantity: 10,
    };

    await client.request({
      endpoint: '/items/mock-item',

      method: 'PUT',

      body,
    });

    expect(httpRequest).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'PUT',

        body,
      }),
    );
  });

  it.each([
    'https://example.test/users/me',

    '//example.test/users/me',

    '/\\example.test/users/me',

    'users/me',

    '/users/me?access_token=mock-token',

    '/users/me#fragment',

    '/users/me invalid',
  ])(
    'should reject an invalid endpoint: %s',

    async (endpoint) => {
      await expect(
        client.request({
          endpoint,
        }),
      ).rejects.toBeInstanceOf(
        IntegrationError,
      );

      expect(getAccessToken).not.toHaveBeenCalled();

      expect(httpRequest).not.toHaveBeenCalled();
    },
  );

  it('should reject an unauthorized API base URL', async () => {
    config.baseUrl = 'https://example.test';

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toBeInstanceOf(
      IntegrationError,
    );

    expect(getAccessToken).not.toHaveBeenCalled();

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should reject an insecure API base URL', async () => {
    config.baseUrl = 'http://api.mercadolibre.com';

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toBeInstanceOf(
      IntegrationError,
    );

    expect(getAccessToken).not.toHaveBeenCalled();

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it.each([
    '/oauth',

    '/oauth/token',

    '/items/../oauth/token',
  ])(
    'should block direct access to OAuth endpoints: %s',

    async (endpoint) => {
      getOrThrow.mockReturnValue(false);

      await expect(
        client.request({
          endpoint,

          method: 'POST',
        }),
      ).rejects.toBeInstanceOf(
        IntegrationError,
      );

      expect(getAccessToken).not.toHaveBeenCalled();

      expect(httpRequest).not.toHaveBeenCalled();
    },
  );

  it('should propagate token service errors', async () => {
    getAccessToken.mockRejectedValue(
      new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,

        'Authorization required',

        {
          provider: 'mercadolibre',

          statusCode: 503,

          retryable: false,
        },
      ),
    );

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(httpRequest).not.toHaveBeenCalled();
  });

  it('should not automatically retry unauthorized requests', async () => {
    httpRequest.mockRejectedValue(
      new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,

        'Unauthorized',

        {
          provider: 'mercadolibre',

          statusCode: 502,

          retryable: false,
        },
      ),
    );

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(getAccessToken).toHaveBeenCalledTimes(1);

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });

  it('should propagate rate limit errors', async () => {
    httpRequest.mockRejectedValue(
      new IntegrationError(
        ErrorCode.RATE_LIMIT,

        'Rate limit exceeded',

        {
          provider: 'mercadolibre',

          statusCode: 502,

          retryable: true,
        },
      ),
    );

    await expect(
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.RATE_LIMIT,

      retryable: true,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });

  it('should propagate connection errors without retrying', async () => {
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
      client.request({
        endpoint: '/users/me',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.CONNECTION_ERROR,
    });

    expect(httpRequest).toHaveBeenCalledTimes(1);
  });
});