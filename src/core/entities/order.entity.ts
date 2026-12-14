import type { Marketplace } from '../types/marketplace.enum.js';
import type { OrderStatus } from '../types/order-status.enum.js';
import type { Currency } from '../types/currency.enum.js';
import type { Customer } from './customer.entity.js';

export interface OrderItem {
  externalId?: string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: string;
  discount: string;
  total: string;
}

export interface Order {
  id?: string;
  externalId: string;
  marketplace: Marketplace;
  sellerAccountId: string;

  status: OrderStatus;
  externalStatus?: string;
  currency: Currency;

  customer?: Customer;
  items: OrderItem[];

  subtotal?: string;
  discount?: string;
  shippingCost?: string;
  taxAmount?: string;
  total: string;

  createdAt: string;
  updatedAt?: string;
  paidAt?: string;
}