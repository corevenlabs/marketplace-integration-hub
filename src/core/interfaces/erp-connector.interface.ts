import type { Erp } from '../types/erp.enum.js';

import type { Product } from '../entities/product.entity.js';
import type { Customer } from '../entities/customer.entity.js';
import type { Order } from '../entities/order.entity.js';
import type { Inventory } from '../entities/inventory.entity.js';
import type { Price } from '../entities/price.entity.js';
import type { Invoice } from '../entities/invoice.entity.js';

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

export interface ErpConnector {
  readonly provider: Erp;

  testConnection(): Promise<ConnectionResult>;

  getProducts?(
    params?: QueryParams,
  ): Promise<PaginatedResult<Product>>;

  getProductBySku?(
    sku: string,
  ): Promise<Product | null>;

  getInventory?(
    sku: string,
    warehouseId?: string,
  ): Promise<Inventory[]>;

  getPrices?(
    sku: string,
    priceListId?: string,
  ): Promise<Price[]>;

  getCustomer?(
    externalId: string,
  ): Promise<Customer | null>;

  createCustomer?(
    customer: Customer,
    context: OperationContext,
  ): Promise<OperationResult<Customer>>;

  createOrder?(
    order: Order,
    context: OperationContext,
  ): Promise<OperationResult<Order>>;

  getOrder?(
    externalId: string,
  ): Promise<Order | null>;

  createInvoice?(
    invoice: Invoice,
    context: OperationContext,
  ): Promise<OperationResult<Invoice>>;

  getInvoice?(
    externalId: string,
  ): Promise<Invoice | null>;
}