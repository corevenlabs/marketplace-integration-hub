import type { Currency } from '../types/currency.enum.js';
import type { Marketplace } from '../types/marketplace.enum.js';

export interface Price {
  sku: string;
  currency: Currency;

  regularPrice: string;
  salePrice?: string;

  includesTax: boolean;

  marketplace?: Marketplace;
  priceListId?: string;

  validFrom?: string;
  validUntil?: string;

  updatedAt?: string;
}