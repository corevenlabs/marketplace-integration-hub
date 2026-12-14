import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';

import { HttpService } from './http.service.js';

import {
  ErrorCode,
} from '../../core/errors/error-code.enum.js';

describe('HttpService - Form Requests', () => {
  let service: HttpService;

  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();

    vi.stubGlobal('fetch', fetchMock);

    service = new HttpService();

    fetchMock.mockImplementation(async () => {
      return new Response(
        JSON.stringify({
          access_token: 'mock-access-token',
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json',
          },
        },
      );
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('should send a URL-encoded form request', async () => {
    const body = new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: '123456',
      client_secret: 'mock-client-secret',
      code: 'mock-authorization-code',
    });

    const result = await service.request({
      url: 'https://example.test/oauth/token',
      method: 'POST',
      provider: 'test-provider',
      bodyType: 'form',
      body,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const request = fetchMock.mock.calls[0][1];

    expect(request.method).toBe('POST');

    expect(request.body).toBe(body.toString());

    expect(result.status).toBe(200);

    expect(result.data).toEqual({
      access_token: 'mock-access-token',
    });
  });

  it('should set the correct form content type', async () => {
    await service.request({
      url: 'https://example.test/oauth/token',
      method: 'POST',
      bodyType: 'form',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
      }),
    });

    const request = fetchMock.mock.calls[0][1];

    const headers = new Headers(request.headers);

    expect(
      headers.get('Content-Type'),
    ).toBe('application/x-www-form-urlencoded');
  });

  it('should override an incompatible content type', async () => {
    await service.request({
      url: 'https://example.test/oauth/token',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      bodyType: 'form',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
      }),
    });

    const request = fetchMock.mock.calls[0][1];

    const headers = new Headers(request.headers);

    expect(
      headers.get('Content-Type'),
    ).toBe('application/x-www-form-urlencoded');
  });

  it('should correctly encode special characters', async () => {
    const body = new URLSearchParams({
      client_secret: 'secret+value&test=123',

      redirect_uri:
        'https://example.test/callback?a=1&b=2',

      description: 'Texto con espacios y ñ',
    });

    await service.request({
      url: 'https://example.test/oauth/token',
      method: 'POST',
      bodyType: 'form',
      body,
    });

    const request = fetchMock.mock.calls[0][1];

    const encodedBody = request.body as string;

    expect(encodedBody).toContain(
      'secret%2Bvalue%26test%3D123',
    );

    const decodedBody = new URLSearchParams(
      encodedBody,
    );

    expect(
      decodedBody.get('client_secret'),
    ).toBe('secret+value&test=123');

    expect(
      decodedBody.get('redirect_uri'),
    ).toBe(
      'https://example.test/callback?a=1&b=2',
    );

    expect(
      decodedBody.get('description'),
    ).toBe('Texto con espacios y ñ');
  });

  it('should reject an invalid form body', async () => {
    await expect(
      service.request({
        url: 'https://example.test/oauth/token',
        method: 'POST',
        bodyType: 'form',
        body: {
          grant_type: 'refresh_token',
        },
      }),
    ).rejects.toMatchObject({
      code: ErrorCode.VALIDATION_ERROR,
      statusCode: 400,
      retryable: false,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should not send a form body with GET requests', async () => {
    await service.request({
      url: 'https://example.test/resource',
      method: 'GET',
      bodyType: 'form',
      body: new URLSearchParams({
        test: 'value',
      }),
    });

    const request = fetchMock.mock.calls[0][1];

    expect(request.method).toBe('GET');

    expect(request.body).toBeUndefined();
  });

  it('should not send a form body with HEAD requests', async () => {
    await service.request({
      url: 'https://example.test/resource',
      method: 'HEAD',
      bodyType: 'form',
      body: new URLSearchParams({
        test: 'value',
      }),
    });

    const request = fetchMock.mock.calls[0][1];

    expect(request.method).toBe('HEAD');

    expect(request.body).toBeUndefined();
  });

  it('should preserve JSON as the default body format', async () => {
    const body = {
      sku: 'TEST-001',
      quantity: 10,
    };

    await service.request({
      url: 'https://example.test/products',
      method: 'POST',
      body,
    });

    const request = fetchMock.mock.calls[0][1];

    const headers = new Headers(request.headers);

    expect(
      headers.get('Content-Type'),
    ).toBe('application/json');

    expect(request.body).toBe(
      JSON.stringify(body),
    );
  });

  it('should prevent automatic redirects for form requests', async () => {
    await service.request({
      url: 'https://example.test/oauth/token',
      method: 'POST',
      bodyType: 'form',
      body: new URLSearchParams({
        client_secret: 'mock-secret',
      }),
    });

    const request = fetchMock.mock.calls[0][1];

    expect(request.redirect).toBe('error');
  });
});