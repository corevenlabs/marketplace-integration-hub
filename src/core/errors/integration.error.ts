import { ErrorCode } from './error-code.enum.js';

export interface IntegrationErrorOptions {
  provider?: string;
  statusCode?: number;
  retryable?: boolean;
  cause?: unknown;
  upstreamStatus?: number;
  retryAfterMs?: number;
}

export class IntegrationError extends Error {
  public readonly code: ErrorCode;
  public readonly provider?: string;
  public readonly statusCode: number;
  public readonly retryable: boolean;
  public readonly upstreamStatus?: number;
  public readonly retryAfterMs?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options: IntegrationErrorOptions = {},
  ) {
    super(message, { cause: options.cause });

    this.name = 'IntegrationError';
    this.code = code;
    this.provider = options.provider;
    this.statusCode = options.statusCode ?? 500;
    this.retryable = options.retryable ?? false;
    this.upstreamStatus = options.upstreamStatus;
    this.retryAfterMs = options.retryAfterMs;
  }
}
