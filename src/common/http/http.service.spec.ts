import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';

import { HttpService } from './http.service.js';

import { ErrorCode } from '../../core/errors/error-code.enum.js';

describe('HttpService', () => {
  let service: HttpService;

  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();

    vi.stubGlobal('fetch', fetchMock);

    service = new HttpService();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function jsonResponse(
    data: unknown,
    status = 200,
  ): Response {
    return new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json',
      },
    });
  }

  it('should execute GET requests', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ success: true }),
    );

    const result = await service.request({
      url: 'https://example.test/products',
      method: 'GET',
    });

    expect(result.status).toBe(200);

    expect(result.data).toEqual({
      success: true,
    });
  });

  it('should serialize JSON request bodies', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ success: true }),
    );

    const body = {
      userName: 'test-user',
      password: 'test-password',
    };

    await service.request({
      url: 'https://example.test/login',
      method: 'POST',
      body,
    });

    const options = fetchMock.mock.calls[0][1];

    expect(options.method).toBe('POST');

    expect(options.body).toBe(
      JSON.stringify(body),
    );

    expect(
      new Headers(options.headers).get(
        'Content-Type',
      ),
    ).toContain('application/json');
  });

  it('should include query parameters', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse([]),
    );

    await service.request({
      url: 'https://example.test/products',
      query: {
        page: 1,
        limit: 50,
      },
    });

    const url = new URL(
      fetchMock.mock.calls[0][0],
    );

    expect(url.searchParams.get('page')).toBe('1');

    expect(url.searchParams.get('limit')).toBe('50');
  });

  it('should handle authentication errors', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({}, 401),
    );

    await expect(
      service.request({
        url: 'https://example.test/login',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_ERROR,
    });
  });

  it('should handle rate limits', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({}, 429),
    );

    await expect(
      service.request({
        url: 'https://example.test/products',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.RATE_LIMIT,
      retryable: true,
    });
  });

  it('should handle external server errors', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({}, 500),
    );

    await expect(
      service.request({
        url: 'https://example.test/products',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.EXTERNAL_API_ERROR,
      retryable: true,
    });
  });

  it('should handle connection failures', async () => {
    fetchMock.mockRejectedValue(
      new TypeError('fetch failed'),
    );

    await expect(
      service.request({
        url: 'https://example.test/products',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.CONNECTION_ERROR,
      retryable: true,
    });
  });

  it('should handle request timeouts', async () => {
    fetchMock.mockRejectedValue(
      new DOMException(
        'Request timed out',
        'TimeoutError',
      ),
    );

    await expect(
      service.request({
        url: 'https://example.test/products',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.TIMEOUT,
      retryable: true,
    });
  });

  it('should reject invalid JSON responses', async () => {
    fetchMock.mockResolvedValue(
      new Response('invalid-json', {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
        },
      }),
    );

    await expect(
      service.request({
        url: 'https://example.test/products',
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.EXTERNAL_API_ERROR,
    });
  });

  it('should handle empty responses', async () => {
    fetchMock.mockResolvedValue(
      new Response(null, {
        status: 204,
      }),
    );

    const result = await service.request({
      url: 'https://example.test/products',
    });

    expect(result.status).toBe(204);
    expect(result.data).toBeNull();
  });

  it('should prevent automatic redirects', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({ success: true }),
    );

    await service.request({
      url: 'https://example.test/products',
    });

    expect(
      fetchMock.mock.calls[0][1].redirect,
    ).toBe('error');
  });
});