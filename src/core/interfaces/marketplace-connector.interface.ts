import type { Marketplace } from '../types/marketplace.enum.js';

import type { Product } from '../entities/product.entity.js';
import type { Order } from '../entities/order.entity.js';
import type { Inventory } from '../entities/inventory.entity.js';
import type { Price } from '../entities/price.entity.js';
import type { Invoice } from '../entities/invoice.entity.js';
import type { Shipment } from '../entities/shipment.entity.js';
import type { Return } from '../entities/return.entity.js';

import type {
  QueryParams,
  PaginatedResult,
} from '../contracts/pagination.contract.js';

import type {
  ConnectionResult,
} from '../contracts/connection.contract.js';

import type {
  OperationContext,
  OperationResult,
} from '../contracts/operation-result.contract.js';

export interface MarketplaceConnector {
  readonly provider: Marketplace;
  readonly sellerAccountId: string;

  testConnection(): Promise<ConnectionResult>;

  getProducts?(
    params?: QueryParams,
  ): Promise<PaginatedResult<Product>>;

  getProduct?(
    externalId: string,
  ): Promise<Product | null>;

  getOrders?(
    params?: QueryParams,
  ): Promise<PaginatedResult<Order>>;

  getOrder?(
    externalId: string,
  ): Promise<Order | null>;

  updateInventory?(
    inventory: Inventory,
    context: OperationContext,
  ): Promise<OperationResult<Inventory>>;

  updatePrice?(
    price: Price,
    context: OperationContext,
  ): Promise<OperationResult<Price>>;

  uploadInvoice?(
    invoice: Invoice,
    context: OperationContext,
  ): Promise<OperationResult<Invoice>>;

  getShipments?(
    orderId: string,
  ): Promise<Shipment[]>;

  updateShipment?(
    shipment: Shipment,
    context: OperationContext,
  ): Promise<OperationResult<Shipment>>;

  getReturns?(
    params?: QueryParams,
  ): Promise<PaginatedResult<Return>>;
}