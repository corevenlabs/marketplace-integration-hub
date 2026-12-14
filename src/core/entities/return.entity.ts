import type { Marketplace } from '../types/marketplace.enum.js';
import type { ReturnStatus } from '../types/return-status.enum.js';
import type { Currency } from '../types/currency.enum.js';

export interface ReturnItem {
  orderItemId?: string;
  sku: string;
  quantity: number;
  reason?: string;
  refundAmount?: string;
}

export interface Return {
  id?: string;
  externalId: string;

  orderId: string;
  marketplace: Marketplace;
  sellerAccountId: string;

  status: ReturnStatus;
  externalStatus?: string;

  reason?: string;
  items: ReturnItem[];

  currency: Currency;
  refundAmount?: string;

  trackingNumber?: string;

  requestedAt?: string;
  approvedAt?: string;
  receivedAt?: string;
  refundedAt?: string;
  updatedAt?: string;
}