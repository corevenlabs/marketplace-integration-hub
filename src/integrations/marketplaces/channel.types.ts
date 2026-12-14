import type {
  Channel,
  ProductMapping,
} from '../../config/client-config.service.js';

export interface ImportedOrder {
  externalId: string;
  sellerId: string;
  status: string;
  currency: string;
  createdAt: string;
  customer?: { taxId?: string; name?: string; email?: string };
  items: { sku: string; quantity: number; unitPrice: string; name: string }[];
  shipping?: string;
}
export interface Page<T = unknown> {
  items: T[];
  nextOffset?: number;
}
export interface ChannelResult {
  externalId?: string;
  submitted?: boolean;
  data?: unknown;
}
export type ChannelOperation =
  | 'inventory'
  | 'price'
  | 'catalog.create'
  | 'catalog.update'
  | 'invoice.upload'
  | 'shipment.update'
  | 'order.cancel';
export interface ChannelCommand {
  operation: ChannelOperation;
  id?: string;
  mapping?: ProductMapping;
  quantity?: number;
  price?: string;
  payload?: Record<string, unknown>;
}
export interface ChannelAdapter {
  channel: Channel;
  sellerId: string;
  capabilities: readonly ChannelOperation[];
  products(offset: number): Promise<Page>;
  orders(
    from: string,
    to: string,
    offset: number,
  ): Promise<Page<ImportedOrder>>;
  execute(command: ChannelCommand): Promise<ChannelResult>;
}
