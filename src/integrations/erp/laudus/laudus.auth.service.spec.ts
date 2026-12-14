import {
  describe,
  it,
  expect,
  beforeEach,
  vi,
} from 'vitest';

import { LaudusAuthService } from './laudus.auth.service.js';

import type { HttpService } from '../../../common/http/http.service.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';

describe('LaudusAuthService', () => {
  const config = {
    enabled: true,
    baseUrl: 'https://api.laudus.cl',
    companyVatId: 'RUT-TEST',
    username: 'test-user',
    password: 'test-password',
    timeout: 30000,
    tokenRefreshBuffer: 60000,
  };

  const request = vi.fn();

  const httpService = {
    request,
  } as unknown as HttpService;

  let service: LaudusAuthService;

  function mockToken(
    token = 'mock-jwt-token',
    expiresIn = 3600000,
  ) {
    return {
      status: 200,
      headers: new Headers(),
      data: {
        token,
        expiration: new Date(
          Date.now() + expiresIn,
        ).toISOString(),
      },
    };
  }

  beforeEach(() => {
    request.mockReset();

    service = new LaudusAuthService(
      { ...config },
      httpService,
    );
  });

  it('should authenticate successfully', async () => {
    request.mockResolvedValue(mockToken());

    const token = await service.getToken();

    expect(token).toBe('mock-jwt-token');

    expect(request).toHaveBeenCalledTimes(1);

    expect(request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'https://api.laudus.cl/security/login',
        method: 'POST',
        body: {
          userName: config.username,
          password: config.password,
          companyVATId: config.companyVatId,
        },
      }),
    );
  });

  it('should reuse a valid token', async () => {
    request.mockResolvedValue(mockToken());

    const firstToken = await service.getToken();
    const secondToken = await service.getToken();

    expect(firstToken).toBe(secondToken);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should renew a token close to expiration', async () => {
    request
      .mockResolvedValueOnce(
        mockToken('old-token', 30000),
      )
      .mockResolvedValueOnce(
        mockToken('new-token'),
      );

    expect(await service.getToken()).toBe('old-token');

    expect(await service.getToken()).toBe('new-token');

    expect(request).toHaveBeenCalledTimes(2);
  });

  it('should prevent simultaneous login requests', async () => {
    request.mockResolvedValue(mockToken());

    const tokens = await Promise.all([
      service.getToken(),
      service.getToken(),
      service.getToken(),
    ]);

    expect(tokens).toEqual([
      'mock-jwt-token',
      'mock-jwt-token',
      'mock-jwt-token',
    ]);

    expect(request).toHaveBeenCalledTimes(1);
  });

  it('should reject authentication when disabled', async () => {
    const disabledService = new LaudusAuthService(
      {
        ...config,
        enabled: false,
      },
      httpService,
    );

    await expect(
      disabledService.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFIGURATION_ERROR,
    });

    expect(request).not.toHaveBeenCalled();
  });

  it('should reject missing credentials', async () => {
    const invalidService = new LaudusAuthService(
      {
        ...config,
        password: '',
      },
      httpService,
    );

    await expect(
      invalidService.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.CONFIGURATION_ERROR,
    });

    expect(request).not.toHaveBeenCalled();
  });

  it('should reject an invalid API response', async () => {
    request.mockResolvedValue({
      status: 200,
      data: {},
    });

    await expect(
      service.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.EXTERNAL_API_ERROR,
    });
  });

  it('should reject an expired token', async () => {
    request.mockResolvedValue(
      mockToken('expired-token', -1000),
    );

    await expect(
      service.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });
  });

  it('should handle invalid credentials from the API', async () => {
    request.mockRejectedValue(
      new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Invalid credentials',
        {
          provider: 'laudus',
          statusCode: 502,
        },
      ),
    );

    await expect(
      service.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });
  });

  it('should handle connection failures', async () => {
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
      service.getToken(),
    ).rejects.toMatchObject({
      code: ErrorCode.CONNECTION_ERROR,
    });
  });

  it('should authenticate again after invalidation', async () => {
    request
      .mockResolvedValueOnce(
        mockToken('first-token'),
      )
      .mockResolvedValueOnce(
        mockToken('second-token'),
      );

    await service.getToken();

    service.invalidateToken();

    expect(await service.getToken()).toBe(
      'second-token',
    );

    expect(request).toHaveBeenCalledTimes(2);
  });
});