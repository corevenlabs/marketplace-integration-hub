import type { Marketplace } from '../types/marketplace.enum.js';
import type { Erp } from '../types/erp.enum.js';
import type { SyncDirection } from '../types/sync-direction.enum.js';
import type { SyncStatus } from '../types/sync-status.enum.js';
import type { SyncResource } from '../types/sync-resource.enum.js';
import type { ErrorCode } from '../errors/error-code.enum.js';

export interface SyncJob {
  id: string;
  idempotencyKey: string;

  resource: SyncResource;
  direction: SyncDirection;
  status: SyncStatus;

  erp: Erp;
  marketplace: Marketplace;
  sellerAccountId: string;

  externalId?: string;
  internalId?: string;

  attempts: number;
  maxAttempts: number;

  dryRun: boolean;

  errorCode?: ErrorCode;
  errorMessage?: string;

  createdAt: string;
  updatedAt?: string;
  startedAt?: string;
  completedAt?: string;
  nextRetryAt?: string;
}