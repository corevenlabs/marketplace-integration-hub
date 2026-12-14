import type { ErrorCode } from '../errors/error-code.enum.js';

export interface OperationContext {
  idempotencyKey: string;
  dryRun: boolean;
}

export interface OperationResult<T = unknown> {
  success: boolean;
  provider: string;

  externalId?: string;
  data?: T;

  simulated: boolean;

  errorCode?: ErrorCode;
  message?: string;

  timestamp: string;
}