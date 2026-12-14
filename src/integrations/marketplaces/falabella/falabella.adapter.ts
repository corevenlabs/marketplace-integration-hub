import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { XMLBuilder, XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import { DateTime } from 'luxon';
import { HttpService } from '../../../common/http/http.service.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';
import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import type {
  ChannelAdapter,
  ChannelCommand,
  ChannelResult,
  ImportedOrder,
  Page,
} from '../channel.types.js';
import {
  money,
  object,
  required,
  text,
  unsupported,
} from '../api-validation.js';

const rfc3986 = (value: string) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
export function signFalabella(
  parameters: Record<string, string>,
  key: string,
): string {
  const canonical = Object.keys(parameters)
    .filter((k) => k !== 'Signature')
    .sort()
    .map((k) => `${rfc3986(k)}=${rfc3986(parameters[k])}`)
    .join('&');
  return createHmac('sha256', key).update(canonical).digest('hex');
}
const many = (value: unknown): unknown[] =>
  value == null || value === '' ? [] : Array.isArray(value) ? value : [value];

@Injectable()
export class FalabellaAdapter implements ChannelAdapter {
  readonly channel = 'falabella' as const;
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
    return required(this.config.get('FALABELLA_USER_ID'), 'FALABELLA_USER_ID');
  }
  constructor(
    private readonly http: HttpService,
    private readonly config: ConfigService,
  ) {}
  async request(
    action: string,
    parameters: Record<string, string> = {},
    payload?: Record<string, unknown>,
    post = false,
  ): Promise<Record<string, unknown>> {
    if (this.config.get('FALABELLA_ENABLED') !== 'true')
      throw new Error('Falabella integration is disabled');
    if ((payload || post) && this.config.getOrThrow<boolean>('DRY_RUN'))
      throw new Error('Falabella writes blocked by DRY_RUN');
    const query = {
      ...parameters,
      Action: action,
      Format: 'JSON',
      Timestamp: new Date().toISOString(),
      UserID: this.sellerId,
      Version: '1.0',
    };
    const signature = signFalabella(
      query,
      required(this.config.get('FALABELLA_API_KEY'), 'FALABELLA_API_KEY'),
    );
    const response = await this.http.request({
      url: 'https://sellercenter-api.falabella.com/',
      method: payload || post ? 'POST' : 'GET',
      query: { ...query, Signature: signature },
      provider: 'falabella',
      body: payload
        ? new XMLBuilder({ ignoreAttributes: false }).build({
            Request: payload,
          })
        : undefined,
      bodyType: payload ? 'xml' : undefined,
    });
    const raw = object(
      typeof response.data === 'string'
        ? new XMLParser({ parseTagValue: false, processEntities: false }).parse(
            response.data,
          )
        : response.data,
    );
    if (raw.ErrorResponse)
      throw new IntegrationError(
        ErrorCode.EXTERNAL_API_ERROR,
        'Falabella rejected request',
        { provider: 'falabella', statusCode: 502 },
      );
    return object(raw.SuccessResponse);
  }
  async products(offset: number): Promise<Page> {
    const response = await this.request('GetProducts', {
      Limit: '50',
      Offset: String(offset),
      Filter: 'all',
    });
    const body = object(response.Body);
    const items = many(
      body.Products ? object(body.Products).Product : undefined,
    );
    return { items, nextOffset: items.length === 50 ? offset + 50 : undefined };
  }
  async orders(
    from: string,
    to: string,
    offset: number,
  ): Promise<Page<ImportedOrder>> {
    const response = await this.request('GetOrders', {
      UpdatedAfter: from,
      UpdatedBefore: to,
      Limit: '50',
      Offset: String(offset),
    });
    const rows = many(
      object(response.Body).Orders
        ? object(object(response.Body).Orders).Order
        : undefined,
    );
    const items: ImportedOrder[] = [];
    for (const value of rows) {
      const order = object(value);
      const id = text(order.OrderId);
      const details = await this.request('GetOrderItems', { OrderId: id });
      const body = object(details.Body);
      const lines = many(
        body.OrderItems ? object(body.OrderItems).OrderItem : undefined,
      ).map(object);
      // Seller Center represents each purchased unit as an OrderItem.
      const rawDate = text(order.CreatedAt);
      const date = DateTime.fromISO(rawDate.replace(' ', 'T'), {
        zone: this.config.get('FALABELLA_TIMEZONE', 'America/Santiago'),
      });
      if (!date.isValid || date.getPossibleOffsets().length !== 1)
        throw new Error('Invalid or ambiguous Falabella order date');
      items.push({
        externalId: id,
        sellerId: this.sellerId,
        status: lines
          .map((l) => text(l.Status))
          .every((s) => s === text(lines[0]?.Status))
          ? text(lines[0]?.Status)
          : 'mixed',
        currency: this.config.get('FALABELLA_CURRENCY', 'CLP'),
        createdAt: date.toUTC().toISO()!,
        shipping: money(order.ShippingFeeTotal ?? 0),
        items: lines.map((line) => ({
          sku: text(line.Sku),
          quantity: 1,
          unitPrice: money(line.PaidPrice),
          name: text(line.Name),
        })),
      });
    }
    return { items, nextOffset: rows.length === 50 ? offset + 50 : undefined };
  }
  async execute(c: ChannelCommand): Promise<ChannelResult> {
    let action: string;
    let payload: Record<string, unknown>;
    const id = c.mapping?.listingId ?? c.id;
    switch (c.operation) {
      case 'invoice.upload': {
        if (
          this.config.get('FALABELLA_ENABLED') !== 'true' ||
          this.config.getOrThrow<boolean>('DRY_RUN')
        )
          throw new Error('Falabella writes are disabled');
        const headers = {
          Action: 'SetInvoicePDF',
          Format: 'JSON',
          Service: 'Invoice',
          Timestamp: new Date().toISOString(),
          UserID: this.sellerId,
          Version: '1.0',
        };
        const body = z
          .object({
            orderItemIds: z.array(z.string().min(1)).min(1),
            invoiceNumber: z.string().min(1),
            invoiceDate: z.iso.date(),
            invoiceType: z.enum(['BOLETA', 'FACTURA']),
            invoiceDocument: z.string().min(1),
            invoiceDocumentFormat: z.literal('pdf'),
            operatorCode: z.string().min(1),
          })
          .parse(c.payload);
        const response = await this.http.request({
          url: 'https://sellercenter-api.falabella.com/v1/marketplace-sellers/invoice/pdf',
          method: 'POST',
          provider: 'falabella',
          headers: {
            ...headers,
            Signature: signFalabella(
              headers,
              required(
                this.config.get('FALABELLA_API_KEY'),
                'FALABELLA_API_KEY',
              ),
            ),
          },
          body,
        });
        if (object(response.data).ErrorResponse)
          throw new Error('Falabella rejected invoice');
        return { externalId: id, data: response.data };
      }
      case 'order.cancel': {
        const params = z
          .object({
            OrderItemId: z.string().min(1),
            Reason: z.string().min(1),
            ReasonDetail: z.string().min(1),
          })
          .parse(c.payload);
        await this.request('SetStatusToCanceled', params, undefined, true);
        return { externalId: id };
      }
      case 'shipment.update': {
        const params = z
          .object({
            OrderItemIds: z.string().min(1),
            PackageId: z.string().min(1),
          })
          .parse(c.payload);
        await this.request('SetStatusToReadyToShip', params, undefined, true);
        return { externalId: id };
      }
      case 'inventory':
      case 'price':
        action = 'ProductUpdate';
        payload = {
          Product: {
            SellerSku: required(id, 'listingId'),
            BusinessUnits: {
              BusinessUnit: {
                OperatorCode: this.config.get(
                  'FALABELLA_OPERATOR_CODE',
                  'facl',
                ),
                ...(c.operation === 'inventory'
                  ? { Stock: z.number().int().nonnegative().parse(c.quantity) }
                  : { Price: money(required(c.price, 'price')) }),
              },
            },
          },
        };
        break;
      case 'catalog.create':
        action = 'ProductCreate';
        payload = c.payload ?? {};
        break;
      case 'catalog.update':
        action = 'ProductUpdate';
        payload = c.payload ?? {};
        break;
      default:
        return unsupported(c.operation);
    }
    const response = await this.request(action, {}, payload);
    const head = object(response.Head);
    return { externalId: text(head.RequestId), submitted: true };
  }
  async feed(
    id: string,
  ): Promise<{ done: boolean; failed: boolean; data: unknown }> {
    const response = await this.request('FeedStatus', { FeedID: id });
    const feed = object(object(response.Body).FeedDetail);
    const status = text(feed.Status);
    const failed =
      Number(feed.FailedRecords) > 0 || ['Error', 'Canceled'].includes(status);
    return { done: status === 'Finished' || failed, failed, data: feed };
  }
}
