import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import type { ConfigService } from '@nestjs/config';

import { LaudusClient } from './laudus.client.js';

import type {
  LaudusAuthService,
} from './laudus.auth.service.js';

import type {
  HttpService,
} from '../../../common/http/http.service.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';

describe('LaudusClient', () => {
  const config = {
    enabled: true,
    baseUrl: 'https://api.laudus.cl',
    companyVatId: 'RUT-TEST',
    username: 'test-user',
    password: 'test-password',
    timeout: 30000,
    tokenRefreshBuffer: 60000,
  };

  const getToken = vi.fn();
  const invalidateToken = vi.fn();
  const request = vi.fn();
  const getOrThrow = vi.fn();

  const authService = {
    getToken,
    invalidateToken,
  } as unknown as LaudusAuthService;

  const httpService = {
    request,
  } as unknown as HttpService;

  const configService = {
    getOrThrow,
  } as unknown as ConfigService;

  let client: LaudusClient;

  const mockResponse = {
    status: 200,
    headers: new Headers(),
    data: {
      success: true,
    },
  };

  function authenticationError() {
    return new IntegrationError(
      ErrorCode.AUTHENTICATION_ERROR,
      'Unauthorized',
      {
        provider: 'laudus',
        statusCode: 502,
      },
    );
  }

  beforeEach(() => {
    vi.resetAllMocks();

    getToken.mockResolvedValue('mock-token');
    request.mockResolvedValue(mockResponse);
    getOrThrow.mockReturnValue(true);

    client = new LaudusClient(
      { ...config },
      authService,
      httpService,
      configService,
    );
  });

  it('should send authenticated GET requests', async () => {
    const response = await client.request({
      endpoint: '/test',
      method: 'GET',
    });

    expect(response).toEqual(mockResponse);

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.laudus.cl/test',
        method: 'GET',
        headers: {
          Authorization: 'Bearer mock-token',
          Accept: 'application/json',
        },
      }),
    );
  });

  it('should allow GET requests in dry-run mode', async () => {
    await client.request({
      endpoint: '/test',
      method: 'GET',
    });

    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each([
    'POST',
    'PUT',
    'PATCH',
    'DELETE',
  ] as const)(
    'should block %s requests in dry-run mode',
    async (method) => {
      await expect(
        client.request({
          endpoint: '/test',
          method,
        }),
      ).rejects.toMatchObject({
        code: ErrorCode.CONFIGURATION_ERROR,
      });

      expect(request).not.toHaveBeenCalled();
      expect(getToken).not.toHaveBeenCalled();
    },
  );

  it('should allow writes when dry-run is disabled', async () => {
    getOrThrow.mockReturnValue(false);

    await client.request({
      endpoint: '/test',
      method: 'POST',
      body: {
        name: 'Test product',
      },
    });

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should refresh the token after an authentication error', async () => {
    getToken
      .mockResolvedValueOnce('old-token')
      .mockResolvedValueOnce('new-token');

    request
      .mockRejectedValueOnce(authenticationError())
      .mockResolvedValueOnce(mockResponse);

    await client.request({
      endpoint: '/test',
      method: 'GET',
    });

    expect(invalidateToken).toHaveBeenCalledWith(
      'old-token',
    );

    expect(getToken).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenCalledTimes(2);

    expect(request).toHaveBeenLastCalledWith(
      expect.objectContaining({
        headers: {
          Authorization: 'Bearer new-token',
          Accept: 'application/json',
        },
      }),
    );
  });

  it('should not retry writes after authentication errors', async () => {
    getOrThrow.mockReturnValue(false);

    request.mockRejectedValue(
      authenticationError(),
    );

    await expect(
      client.request({
        endpoint: '/test',
        method: 'POST',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should reject external URLs', async () => {
    await expect(
      client.request({
        endpoint: 'https://external.example/test',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });

    expect(request).not.toHaveBeenCalled();
    expect(getToken).not.toHaveBeenCalled();
  });

  it('should reject protocol-relative URLs', async () => {
    await expect(
      client.request({
        endpoint: '//external.example/test',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
    });

    expect(request).not.toHaveBeenCalled();
  });

  it('should propagate connection errors', async () => {
    request.mockRejectedValue(
      new IntegrationError(
        ErrorCode.CONNECTION_ERROR,
        'Connection failed',
        {
          provider: 'laudus',
          retryable: true,
        },
      ),
    );

    await expect(
      client.request({
        endpoint: '/test',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.CONNECTION_ERROR,
    });

    expect(request).toHaveBeenCalledTimes(1);
  });
});