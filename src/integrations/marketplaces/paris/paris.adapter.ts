import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { z } from 'zod';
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
export class ParisAdapter implements ChannelAdapter {
  readonly channel = 'paris' as const;
  readonly capabilities = [
    'inventory',
    'price',
    'catalog.create',
    'catalog.update',
    'invoice.upload',
    'order.cancel',
  ] as const;
  get sellerId() {
    return required(this.config.get('PARIS_SELLER_ID'), 'PARIS_SELLER_ID');
  }
  private token?: { value: string; expiresAt: number };
  private pending?: Promise<string>;
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}
  private baseUrl(): string {
    const url = new URL(
      required(this.config.get('PARIS_BASE_URL'), 'PARIS_BASE_URL'),
    );
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.pathname !== '/' ||
      url.search ||
      url.hash ||
      !/^api-developers\.ecomm(?:-stg)?\.cencosud\.(com|cl)$/.test(url.hostname)
    )
      throw new Error('Invalid Paris API origin');
    return url.origin;
  }
  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60000)
      return this.token.value;
    if (this.pending) return this.pending;
    this.pending = this.login();
    try {
      return await this.pending;
    } finally {
      this.pending = undefined;
    }
  }
  private async login(): Promise<string> {
    const start = Date.now();
    const response = await this.http.request({
      url: `${this.baseUrl()}/v1/auth/apiKey`,
      method: 'POST',
      provider: 'paris',
      headers: {
        Authorization: `Bearer ${required(this.config.get('PARIS_API_KEY'), 'PARIS_API_KEY')}`,
      },
    });
    const data = z
      .object({
        accessToken: z.string().min(1),
        expiresIn: z.coerce.number().positive().max(86400),
      })
      .parse(response.data);
    this.token = {
      value: data.accessToken,
      expiresAt: start + data.expiresIn * 1000,
    };
    return data.accessToken;
  }
  async request(
    path: string,
    method: HttpMethod = 'GET',
    body?: unknown,
    query?: Record<string, string | number | undefined>,
    bodyType?: HttpBodyType,
  ): Promise<unknown> {
    if (this.config.get('PARIS_ENABLED') !== 'true')
      throw new Error('Paris integration is disabled');
    if (method !== 'GET' && this.config.getOrThrow<boolean>('DRY_RUN'))
      throw new Error('Paris writes blocked by DRY_RUN');
    const token = await this.accessToken();
    return (
      await this.http.request({
        url: `${this.baseUrl()}${path}`,
        method,
        body,
        query,
        bodyType,
        provider: 'paris',
        headers: { Authorization: `Bearer ${token}` },
      })
    ).data;
  }
  async products(offset: number): Promise<Page> {
    const data = object(
      await this.request('/v2/products/search', 'GET', undefined, {
        sellerId: this.sellerId,
        limit: 50,
        offset,
      }),
    );
    const items = array(data.results);
    const total = z.number().int().parse(data.total);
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
    const data = object(
      await this.request('/v1/orders', 'GET', undefined, {
        sellerId: this.sellerId,
        gteUpdatedAt: from,
        lteUpdatedAt: to,
        limit: 50,
        offset,
      }),
    );
    const rows = array(data.data);
    const items: ImportedOrder[] = [];
    for (const value of rows) {
      const order = object(value);
      for (const subValue of array(order.subOrders)) {
        const sub = object(subValue);
        const customer = object(order.customer);
        items.push({
          externalId: text(sub.subOrderNumber),
          sellerId: this.sellerId,
          status: text(object(sub.status).name),
          currency: this.config.get('PARIS_CURRENCY', 'CLP'),
          createdAt: text(order.originOrderDate),
          shipping: money(sub.cost),
          customer: {
            taxId:
              typeof customer.documentNumber === 'string'
                ? customer.documentNumber
                : undefined,
            name: typeof customer.name === 'string' ? customer.name : undefined,
          },
          items: array(sub.items).map((value) => {
            const line = object(value);
            if (text(line.sellerId) !== this.sellerId)
              throw new Error('Unexpected Paris seller');
            return {
              sku: text(line.sellerSku ?? line.sku),
              quantity: 1,
              unitPrice: money(line.priceAfterDiscounts),
              name: text(line.name),
            };
          }),
        });
      }
    }
    return {
      items,
      nextOffset: rows.length === 50 ? offset + rows.length : undefined,
    };
  }
  async execute(c: ChannelCommand): Promise<ChannelResult> {
    const id = c.mapping?.listingId ?? c.id;
    let data: unknown;
    switch (c.operation) {
      case 'inventory':
        data = await this.request('/v2/stock', 'POST', {
          skus: [
            {
              sku: required(id, 'listingId'),
              quantity: z.number().int().nonnegative().parse(c.quantity),
            },
          ],
        });
        break;
      case 'price':
        data = await this.request(
          `/v2/prices/product/${segment(required(id, 'listingId'))}`,
          'PATCH',
          {
            prices: [
              {
                value: numericMoney(required(c.price, 'price')),
                type: required(c.mapping?.parisPriceType, 'parisPriceType'),
                storePrice: required(
                  c.mapping?.parisStorePrice,
                  'parisStorePrice',
                ),
              },
            ],
          },
        );
        break;
      case 'catalog.create':
        data = await this.request('/v2/products', 'POST', c.payload);
        break;
      case 'catalog.update':
        data = await this.request(
          `/v2/products/${segment(required(id, 'productId'))}`,
          'PATCH',
          c.payload,
        );
        break;
      case 'invoice.upload': {
        const form = new FormData();
        for (const [key, value] of Object.entries(c.payload ?? {}))
          form.set(key, text(value));
        form.set('seller_id', this.sellerId);
        form.set('order_number', required(id, 'orderNumber'));
        data = await this.request(
          '/v1/invoice',
          'POST',
          form,
          undefined,
          'multipart',
        );
        break;
      }
      case 'order.cancel':
        data = await this.request(
          `/v1/sub-orders/cancel/${segment(required(id, 'subOrderNumber'))}`,
          'PUT',
          c.payload,
        );
        break;
      default:
        return unsupported(c.operation);
    }
    return { externalId: id, data };
  }
}
