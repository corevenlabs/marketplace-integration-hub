import { Injectable, Logger } from '@nestjs/common';

import { ErrorCode } from '../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../core/errors/integration.error.js';

import type { HttpRequestOptions, HttpResponse } from './http.types.js';

@Injectable()
export class HttpService {
  private readonly logger = new Logger(HttpService.name);

  private readonly defaultTimeout = 30000;

  async request<T = unknown>(
    options: HttpRequestOptions,
  ): Promise<HttpResponse<T>> {
    const method = options.method ?? 'GET';
    const provider = options.provider ?? 'external';

    const url = new URL(options.url);

    if (options.query) {
      for (const [key, value] of Object.entries(options.query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }

    const headers = new Headers(options.headers);

    if (!headers.has('Accept')) {
      headers.set('Accept', 'application/json');
    }

    const request: RequestInit = {
      method,
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(options.timeout ?? this.defaultTimeout),
    };

    if (options.body !== undefined && method !== 'GET' && method !== 'HEAD') {
      const bodyType = options.bodyType ?? 'json';

      if (bodyType === 'xml') {
        if (typeof options.body !== 'string')
          throw new Error('XML body must be a string');
        headers.set('Content-Type', 'application/xml');
        request.body = options.body;
      } else if (bodyType === 'multipart') {
        if (!(options.body instanceof FormData))
          throw new Error('Multipart body must be FormData');
        headers.delete('Content-Type');
        request.body = options.body;
      } else if (bodyType === 'form') {
        if (!(options.body instanceof URLSearchParams)) {
          throw new IntegrationError(
            ErrorCode.VALIDATION_ERROR,
            'Form body must be URLSearchParams',
            {
              provider,
              statusCode: 400,
              retryable: false,
            },
          );
        }

        headers.set('Content-Type', 'application/x-www-form-urlencoded');

        request.body = options.body.toString();
      } else {
        if (!headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }

        request.body = JSON.stringify(options.body);
      }
    }

    const startTime = Date.now();

    try {
      this.logger.debug(`[${provider}] ${method} request`);

      const response = await fetch(url, request);

      if (!response.ok) {
        throw this.handleHttpError(response.status, provider, response.headers);
      }

      const raw = await response.text();

      let data: unknown = null;

      if (raw) {
        const contentType = response.headers.get('content-type') ?? '';

        if (
          contentType.includes('application/json') ||
          contentType.includes('+json')
        ) {
          try {
            data = JSON.parse(raw);
          } catch {
            throw new IntegrationError(
              ErrorCode.EXTERNAL_API_ERROR,
              'Invalid JSON response',
              {
                provider,
                statusCode: 502,
                retryable: false,
              },
            );
          }
        } else {
          data = raw;
        }
      }

      this.logger.debug(
        `[${provider}] ${method} ${response.status} - ${
          Date.now() - startTime
        }ms`,
      );

      return {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        data: data as T,
      };
    } catch (error) {
      if (error instanceof IntegrationError) {
        throw error;
      }

      if (
        error instanceof Error &&
        (error.name === 'TimeoutError' || error.name === 'AbortError')
      ) {
        throw new IntegrationError(
          ErrorCode.TIMEOUT,
          'External API request timed out',
          {
            provider,
            statusCode: 504,
            retryable: true,
            cause: error,
          },
        );
      }

      throw new IntegrationError(
        ErrorCode.CONNECTION_ERROR,
        'Could not connect to external API',
        {
          provider,
          statusCode: 502,
          retryable: true,
          cause: error,
        },
      );
    }
  }

  private handleHttpError(
    status: number,
    provider: string,
    headers: Headers,
  ): IntegrationError {
    let code = ErrorCode.EXTERNAL_API_ERROR;
    let retryable = false;

    switch (status) {
      case 400:
        code = ErrorCode.VALIDATION_ERROR;
        break;

      case 401:
        code = ErrorCode.AUTHENTICATION_ERROR;
        break;

      case 403:
        code = ErrorCode.AUTHORIZATION_ERROR;
        break;

      case 404:
        code = ErrorCode.NOT_FOUND;
        break;

      case 409:
        code = ErrorCode.CONFLICT;
        break;

      case 408:
        code = ErrorCode.TIMEOUT;
        retryable = true;
        break;

      case 429:
        code = ErrorCode.RATE_LIMIT;
        retryable = true;
        break;

      default:
        retryable = status >= 500;
    }

    return new IntegrationError(code, `External API returned HTTP ${status}`, {
      provider,
      statusCode: 502,
      retryable,
      upstreamStatus: status,
      retryAfterMs: this.retryAfter(headers.get('retry-after')),
    });
  }

  private retryAfter(value: string | null): number | undefined {
    if (!value) return undefined;
    const milliseconds = /^\d+$/.test(value)
      ? Number(value) * 1000
      : Date.parse(value) - Date.now();
    return Number.isFinite(milliseconds)
      ? Math.max(0, milliseconds)
      : undefined;
  }
}
