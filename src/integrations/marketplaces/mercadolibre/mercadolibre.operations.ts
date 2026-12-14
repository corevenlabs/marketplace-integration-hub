import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { MercadoLibreClient } from './mercadolibre.client.js';
import type {
  ChannelAdapter,
  ChannelCommand,
  ChannelResult,
  ImportedOrder,
  Page,
} from '../channel.types.js';
import {
  array,
  money,
  numericMoney,
  object,
  required,
  segment,
  text,
  unsupported,
} from '../api-validation.js';

@Injectable()
export class MercadoLibreOperations implements ChannelAdapter {
  readonly channel = 'mercadolibre' as const;
  readonly capabilities = [
    'inventory',
    'price',
    'catalog.create',
    'catalog.update',
    'invoice.upload',
    'shipment.update',
  ] as const;
  get sellerId() {
    return required(
      this.config.get('MERCADOLIBRE_SELLER_ID'),
      'MERCADOLIBRE_SELLER_ID',
    );
  }
  constructor(
    private readonly client: MercadoLibreClient,
    private readonly config: ConfigService,
  ) {}
  private async get(
    endpoint: string,
    query?: Record<string, string | number | undefined>,
  ) {
    return (await this.client.request({ endpoint, query })).data;
  }
  async products(offset: number): Promise<Page> {
    const page = object(
      await this.get(`/users/${segment(this.sellerId)}/items/search`, {
        offset,
        limit: 50,
      }),
    );
    const items = [];
    for (const id of array(page.results))
      items.push(await this.get(`/items/${segment(text(id))}`));
    const total = z.number().int().parse(object(page.paging).total);
    return {
      items,
      nextOffset:
        offset + items.length < total ? offset + items.length : undefined,
    };
  }
  async orders(
    from: string,
    to: string,
    offset: number,
  ): Promise<Page<ImportedOrder>> {
    const page = object(
      await this.get('/orders/search', {
        seller: this.sellerId,
        'order.date_last_updated.from': from,
        'order.date_last_updated.to': to,
        offset,
        limit: 50,
        sort: 'date_asc',
      }),
    );
    const items = array(page.results).map((value) => this.mapOrder(value));
    const total = z.number().int().parse(object(page.paging).total);
    return {
      items,
      nextOffset:
        offset + items.length < total ? offset + items.length : undefined,
    };
  }
  async order(id: string): Promise<ImportedOrder> {
    return this.mapOrder(await this.get(`/orders/${segment(id)}`));
  }
  private mapOrder(value: unknown): ImportedOrder {
    const order = object(value);
    if (text(object(order.seller).id) !== this.sellerId)
      throw new Error('Unexpected Mercado Libre seller');
    return {
      externalId: text(order.id),
      sellerId: this.sellerId,
      status: text(order.status),
      currency: text(order.currency_id),
      createdAt: text(order.date_created),
      shipping:
        order.shipping_cost === undefined
          ? undefined
          : money(order.shipping_cost),
      items: array(order.order_items).map((value) => {
        const line = object(value);
        const item = object(line.item);
        // Do not guess SKU from a listing ID. Missing seller SKU requires mapping.
        return {
          sku: text(item.seller_sku ?? item.seller_custom_field ?? item.id),
          quantity: z.number().int().positive().parse(line.quantity),
          unitPrice: money(line.unit_price),
          name: text(item.title),
        };
      }),
    };
  }
  async execute(c: ChannelCommand): Promise<ChannelResult> {
    const id = c.mapping?.listingId ?? c.id;
    let endpoint: string;
    let method: 'PUT' | 'POST' = 'PUT';
    let body: unknown;
    switch (c.operation) {
      case 'invoice.upload': {
        const pdf = z.string().min(1).max(1400000).parse(c.payload?.pdfBase64);
        const data = Buffer.from(pdf, 'base64');
        if (
          data.length > 1024 * 1024 ||
          data.subarray(0, 5).toString() !== '%PDF-'
        )
          throw new Error('Expected PDF of at most 1 MiB');
        const form = new FormData();
        form.set(
          'fiscal_document',
          new Blob([data], { type: 'application/pdf' }),
          'invoice.pdf',
        );
        const response = await this.client.request({
          endpoint: `/packs/${segment(required(id, 'packId or orderId'))}/fiscal_documents`,
          method: 'POST',
          body: form,
          bodyType: 'multipart',
        });
        return { externalId: id, data: response.data };
      }
      case 'shipment.update': {
        const shipment = object(
          await this.get(`/shipments/${segment(required(id, 'shipmentId'))}`),
        );
        if (text(shipment.mode) !== 'custom')
          unsupported('Shipment updates outside custom shipping');
        if (text(shipment.sender_id) !== this.sellerId)
          throw new Error('Unexpected shipment seller');
        endpoint = `/shipments/${segment(required(id, 'shipmentId'))}`;
        body = z
          .object({
            status: z.enum(['shipped', 'delivered']).optional(),
            tracking_number: z.string().optional(),
            receiver_id: z.number().int().positive(),
            speed: z.number().positive().optional(),
          })
          .parse(c.payload);
        break;
      }
      case 'inventory':
        endpoint = `/items/${segment(required(id, 'listingId'))}${c.mapping?.variationId ? `/variations/${segment(c.mapping.variationId)}` : ''}`;
        body = {
          available_quantity: z.number().int().nonnegative().parse(c.quantity),
        };
        break;
      case 'price':
        if (c.mapping?.variationId)
          unsupported(
            'Variation prices: configure the item-level price policy',
          );
        endpoint = `/items/${segment(required(id, 'listingId'))}`;
        body = { price: numericMoney(required(c.price, 'price')) };
        break;
      case 'catalog.create':
        endpoint = '/items';
        method = 'POST';
        body = c.payload;
        break;
      case 'catalog.update':
        endpoint = `/items/${segment(required(id, 'listingId'))}`;
        body = c.payload;
        break;
      case 'order.cancel':
        return unsupported(
          'Mercado Libre cancellation/refunds: select the applicable claim or payment flow for this client',
        );
      default:
        return unsupported(c.operation);
    }
    const response = await this.client.request({ endpoint, method, body });
    return { externalId: id, data: response.data };
  }
}
