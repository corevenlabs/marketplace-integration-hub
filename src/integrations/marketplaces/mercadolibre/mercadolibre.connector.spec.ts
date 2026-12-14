import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import {
  MercadoLibreConnector,
} from './mercadolibre.connector.js';

import type {
  MercadoLibreClient,
} from './mercadolibre.client.js';

import {
  Marketplace,
} from '../../../core/types/marketplace.enum.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

import {
  IntegrationError,
} from '../../../core/errors/integration.error.js';

describe('MercadoLibreConnector', () => {
  let connector: MercadoLibreConnector;

  const request = vi.fn();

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

  const userResponse = {
    id: 987654,

    nickname: 'mock-seller',

    site_id: 'MLC',

    country_id: 'CL',
  };

  let config: typeof defaultConfig;

  beforeEach(() => {
    request.mockReset();

    config = { ...defaultConfig };

    connector = new MercadoLibreConnector(
      config,

      {
        request,
      } as unknown as MercadoLibreClient,
    );
  });

  function mockUserResponse(
    data: unknown = userResponse,
  ): void {
    request.mockResolvedValue({
      status: 200,

      headers: {
        'content-type': 'application/json',
      },

      data,
    });
  }

  it('should identify Mercado Libre as the provider', () => {
    expect(connector.provider).toBe(
      Marketplace.MERCADO_LIBRE,
    );
  });

  it('should return the configured seller account ID', () => {
    expect(connector.sellerAccountId).toBe(
      '987654',
    );
  });

  it('should trim the seller account ID', () => {
    config.sellerId = ' 987654 ';

    expect(connector.sellerAccountId).toBe(
      '987654',
    );
  });

  it('should report a disabled integration', async () => {
    config.enabled = false;

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      provider: 'mercadolibre',

      message: 'Mercado Libre integration is disabled',
    });

    expect(result.checkedAt).toBeTruthy();

    expect(request).not.toHaveBeenCalled();
  });

  it('should verify a valid seller connection', async () => {
    mockUserResponse();

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: true,

      provider: 'mercadolibre',

      message: 'Mercado Libre seller account verified',
    });

    expect(result.checkedAt).toBeTruthy();

    expect(result.latencyMs).toBeGreaterThanOrEqual(0);

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should use the authenticated user endpoint', async () => {
    mockUserResponse();

    await connector.testConnection();

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: '/users/me',

        method: 'GET',
      }),
    );
  });

  it('should reject a missing seller account ID', async () => {
    config.sellerId = '';

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      provider: 'mercadolibre',

      message:
        `Connection check failed: ${ErrorCode.CONFIGURATION_ERROR}`,
    });

    expect(request).not.toHaveBeenCalled();
  });

  it('should reject a different seller account', async () => {
    mockUserResponse({
      ...userResponse,

      id: 111111,
    });

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.AUTHORIZATION_ERROR}`,
    });
  });

  it('should reject an unexpected marketplace site', async () => {
    mockUserResponse({
      ...userResponse,

      site_id: 'MLA',
    });

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.CONFIGURATION_ERROR}`,
    });
  });

  it('should reject an invalid API response', async () => {
    mockUserResponse({
      nickname: 'incomplete-user',
    });

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.EXTERNAL_API_ERROR}`,
    });
  });

  it('should accept a valid response without country ID', async () => {
    mockUserResponse({
      id: 987654,

      nickname: 'mock-seller',

      site_id: 'MLC',
    });

    const result = await connector.testConnection();

    expect(result.connected).toBe(true);
  });

  it('should handle authentication errors', async () => {
    request.mockRejectedValue(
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

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.AUTHENTICATION_ERROR}`,
    });
  });

  it('should handle connection errors', async () => {
    request.mockRejectedValue(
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

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.CONNECTION_ERROR}`,
    });
  });

  it('should handle rate limit errors', async () => {
    request.mockRejectedValue(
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

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message:
        `Connection check failed: ${ErrorCode.RATE_LIMIT}`,
    });
  });

  it('should handle unexpected errors safely', async () => {
    request.mockRejectedValue(
      new Error('Unexpected internal error'),
    );

    const result = await connector.testConnection();

    expect(result).toMatchObject({
      connected: false,

      message: 'Connection check failed: UNKNOWN_ERROR',
    });
  });

  it('should not expose sensitive error details', async () => {
    request.mockRejectedValue(
      new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,

        'Invalid token: mock-sensitive-token',

        {
          provider: 'mercadolibre',

          statusCode: 502,

          retryable: false,
        },
      ),
    );

    const result = await connector.testConnection();

    expect(result.connected).toBe(false);

    expect(
      JSON.stringify(result),
    ).not.toContain('mock-sensitive-token');
  });

  it('should return a valid connection timestamp', async () => {
    mockUserResponse();

    const result = await connector.testConnection();

    expect(
      Number.isNaN(Date.parse(result.checkedAt)),
    ).toBe(false);
  });
});