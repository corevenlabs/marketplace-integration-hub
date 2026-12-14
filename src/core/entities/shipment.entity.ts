import type { Marketplace } from '../types/marketplace.enum.js';
import type { ShipmentStatus } from '../types/shipment-status.enum.js';
import type { CustomerAddress } from './customer.entity.js';

export interface ShipmentItem {
  orderItemId?: string;
  sku: string;
  quantity: number;
}

export interface Shipment {
  id?: string;
  externalId?: string;

  orderId: string;
  marketplace: Marketplace;
  sellerAccountId: string;

  status: ShipmentStatus;
  externalStatus?: string;

  carrier?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  shippingMethod?: string;

  items?: ShipmentItem[];
  destination?: CustomerAddress;

  labelUrl?: string;

  createdAt?: string;
  shippedAt?: string;
  estimatedDeliveryAt?: string;
  deliveredAt?: string;
  updatedAt?: string;
}