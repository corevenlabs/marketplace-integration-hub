import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
import { XMLBuilder } from 'fast-xml-parser';
import { HttpService } from '../../../common/http/http.service.js';
import type {
  HttpMethod,
  HttpBodyType,
} from '../../../common/http/http.types.js';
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
export class RipleyAdapter implements ChannelAdapter {
  readonly channel = 'ripley' as const;
  readonly capabilities = [
    'inventory',
    'price',
    'catalog.create',
    'catalog.update',
    'invoice.upload',
    'shipment.update',
    'order.cancel',
  ] as const;
  get sellerId() {
    return required(this.config.get('RIPLEY_SHOP_ID'), 'RIPLEY_SHOP_ID');
  }
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}
  async request(
    path: string,
    method: HttpMethod = 'GET',
    body?: unknown,
    query?: Record<string, string | number | undefined>,
    bodyType?: HttpBodyType,
  ): Promise<unknown> {
    if (this.config.get('RIPLEY_ENABLED') !== 'true')
      throw new Error('Ripley integration is disabled');
    if (method !== 'GET' && this.config.getOrThrow<boolean>('DRY_RUN'))
      throw new Error('Ripley writes blocked by DRY_RUN');
    const base = new URL(
      this.config.get('RIPLEY_BASE_URL', 'https://ripley-prod.mirakl.net'),
    );
    if (
      base.protocol !== 'https:' ||
      !/^ripley[\w-]*\.mirakl\.net$/.test(base.hostname) ||
      base.username ||
      base.password ||
      base.pathname !== '/' ||
      base.search ||
      base.hash
    )
      throw new Error('Invalid Ripley API origin');
    return (
      await this.http.request({
        url: `${base.origin}/api${path}`,
        method,
        body,
        bodyType,
        provider: 'ripley',
        headers: {
          Authorization: required(
            this.config.get('RIPLEY_API_KEY'),
            'RIPLEY_API_KEY',
          ),
        },
        query: { ...query, shop_id: this.sellerId },
      })
    ).data;
  }
  async products(offset: number): Promise<Page> {
    const data = object(
      await this.request('/offers', 'GET', undefined, { offset, max: 50 }),
    );
    const items = array(data.offers);
    return {
      items,
      nextOffset:
        offset + items.length < z.number().parse(data.total_count)
          ? offset + items.length
          : undefined,
    };
  }
  async orders(
    from: string,
    to: string,
    offset: number,
  ): Promise<Page<ImportedOrder>> {
    const data = object(
      await this.request('/orders', 'GET', undefined, {
        start_update_date: from,
        end_update_date: to,
        offset,
        max: 50,
      }),
    );
    const rows = array(data.orders);
    const items = rows.map((value) => {
      const order = object(value);
      if (order.shop_id !== undefined && text(order.shop_id) !== this.sellerId)
        throw new Error('Unexpected Ripley shop');
      return {
        externalId: text(order.order_id),
        sellerId: this.sellerId,
        status: text(order.order_state),
        currency: text(order.currency_iso_code),
        createdAt: text(order.created_date),
        shipping: money(order.shipping_price),
        items: array(order.order_lines).map((value) => {
          const line = object(value);
          const quantity = z.number().int().positive().parse(line.quantity);
          return {
            sku: text(line.offer_sku),
            quantity,
            unitPrice: money(line.price_unit),
            name: text(line.product_title),
          };
        }),
      };
    });
    return {
      items,
      nextOffset:
        offset + rows.length < z.number().parse(data.total_count)
          ? offset + rows.length
          : undefined,
    };
  }
  async execute(c: ChannelCommand): Promise<ChannelResult> {
    const id = c.mapping?.listingId ?? c.id;
    let data: unknown;
    switch (c.operation) {
      case 'inventory':
      case 'price': {
        // OF01 PARTIAL_UPDATE preserves offer fields omitted from a stock/price change.
        const value =
          c.operation === 'inventory'
            ? String(z.number().int().nonnegative().parse(c.quantity))
            : String(numericMoney(required(c.price, 'price')));
        const sku = required(id, 'shop_sku').replaceAll('"', '""');
        const csv = `sku;${c.operation === 'inventory' ? 'quantity' : 'price'}\n"${sku}";${value}\n`;
        const form = new FormData();
        form.set('file', new Blob([csv], { type: 'text/csv' }), 'offers.csv');
        form.set('import_mode', 'PARTIAL_UPDATE');
        data = await this.request(
          '/offers/imports',
          'POST',
          form,
          undefined,
          'multipart',
        );
        return { externalId: text(object(data).import_id), submitted: true };
      }
      case 'catalog.create':
      case 'catalog.update': {
        const form = new FormData();
        form.set(
          'file',
          new Blob([required(c.payload?.csv, 'payload.csv')], {
            type: 'text/csv',
          }),
          'products.csv',
        );
        data = await this.request(
          '/products/imports',
          'POST',
          form,
          undefined,
          'multipart',
        );
        return { externalId: text(object(data).import_id), submitted: true };
      }
      case 'shipment.update':
        data = await this.request(
          `/orders/${segment(required(id, 'orderId'))}/tracking`,
          'PUT',
          c.payload,
        );
        break;
      case 'order.cancel':
        data = await this.request(
          `/orders/${segment(required(id, 'orderId'))}/cancel`,
          'PUT',
        );
        break;
      case 'invoice.upload': {
        const bytes = Buffer.from(
          required(c.payload?.pdfBase64, 'pdfBase64'),
          'base64',
        );
        if (bytes.subarray(0, 5).toString() !== '%PDF-')
          throw new Error('Expected a PDF document');
        const form = new FormData();
        form.set(
          'files',
          new Blob([bytes], { type: 'application/pdf' }),
          'invoice.pdf',
        );
        form.set(
          'order_documents',
          new XMLBuilder().build({
            body: {
              order_documents: {
                order_document: {
                  file_name: 'invoice.pdf',
                  type_code: 'CUSTOMER_INVOICE',
                },
              },
            },
          }),
        );
        data = await this.request(
          `/orders/${segment(required(id, 'orderId'))}/documents`,
          'POST',
          form,
          undefined,
          'multipart',
        );
        break;
      }
      default:
        return unsupported(c.operation);
    }
    return { externalId: id, data };
  }
  async importStatus(id: string, type: 'offers' | 'products' = 'products') {
    return this.request(`/${type}/imports/${segment(id)}`);
  }
}
