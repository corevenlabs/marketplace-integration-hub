import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import { z } from 'zod';
import { LaudusClient } from './laudus.client.js';
import { ClientConfigService } from '../../../config/client-config.service.js';
import type { ProductMapping } from '../../../config/client-config.service.js';
import type { ImportedOrder } from '../../marketplaces/channel.types.js';
import {
  array,
  money,
  numericMoney,
  object,
  required,
  segment,
  text,
} from '../../marketplaces/api-validation.js';
import { LaudusProductSchema } from './schemas/laudus-product.schema.js';
import { mapLaudusProduct } from './mappers/laudus-product.mapper.js';

@Injectable()
export class LaudusOperations {
  constructor(
    private readonly client: LaudusClient,
    private readonly settings: ClientConfigService,
  ) {}
  async products(offset = 0, limit = 50) {
    const response = await this.client.request({
      endpoint: '/production/products/list',
      method: 'POST',
      body: {
        options: { offset, limit },
        fields: [
          'productId',
          'sku',
          'description',
          'barCode',
          'discontinued',
          'canBeSold',
        ],
        orderBy: [{ field: 'productId', direction: 'ASC' }],
      },
    });
    const rows = array(response.data);
    return {
      items: rows.map((v) => mapLaudusProduct(LaudusProductSchema.parse(v))),
      nextOffset: rows.length === limit ? offset + limit : undefined,
    };
  }
  async productBySku(sku: string) {
    const response = await this.client.request({
      endpoint: '/production/products/list',
      method: 'POST',
      body: {
        options: { offset: 0, limit: 2 },
        fields: [
          'productId',
          'sku',
          'description',
          'discontinued',
          'canBeSold',
        ],
        filterBy: [{ field: 'sku', operator: '=', value: sku }],
      },
    });
    const rows = array(response.data);
    if (rows.length > 1) throw new Error('Ambiguous ERP SKU');
    return rows.length
      ? mapLaudusProduct(LaudusProductSchema.parse(rows[0]))
      : null;
  }
  async inventory(mapping: ProductMapping): Promise<number> {
    const response = await this.client.request({
      endpoint: `/production/products/${segment(mapping.erpProductId)}/stockByWarehouses`,
    });
    const data = z
      .object({
        productId: z.union([z.string(), z.number()]).transform(String),
        warehouses: z.array(
          z.object({ warehouseId: z.string(), stock: z.number().finite() }),
        ),
      })
      .parse(response.data);
    if (data.productId !== mapping.erpProductId)
      throw new Error('Unexpected ERP product');
    const rows = data.warehouses.filter((w) =>
      mapping.warehouseIds.includes(w.warehouseId),
    );
    if (
      new Set(rows.map((w) => w.warehouseId)).size !==
        mapping.warehouseIds.length ||
      rows.length !== mapping.warehouseIds.length
    )
      throw new Error(
        'Configured warehouse missing or duplicated in ERP response',
      );
    const total = rows.reduce((sum, w) => sum.plus(w.stock), new Decimal(0));
    const quantity = Math.max(
      0,
      total.minus(mapping.safetyStock).floor().toNumber(),
    );
    if (!Number.isSafeInteger(quantity))
      throw new Error('ERP quantity exceeds safe range');
    return quantity;
  }
  async price(mapping: ProductMapping): Promise<string> {
    required(mapping.priceListId, 'priceListId');
    const response = await this.client.request({
      endpoint: `/production/products/${segment(mapping.erpProductId)}/salesPrice`,
      query: { priceListId: mapping.priceListId },
    });
    const data = object(response.data);
    if (
      text(data.productId) !== mapping.erpProductId ||
      text(data.currencyCode) !== mapping.currency
    )
      throw new Error('ERP price product or currency mismatch');
    const price = new Decimal(money(data.unitPriceWithTaxes))
      .mul(mapping.priceMultiplier)
      .plus(mapping.priceAdjustment)
      .div(mapping.roundPriceTo)
      .ceil()
      .mul(mapping.roundPriceTo);
    if (price.lte(0))
      throw new Error('Configured price policy produces a non-positive price');
    return price.toFixed();
  }
  async importOrder(
    order: ImportedOrder,
    reference: string,
    mappings: ProductMapping[],
  ): Promise<string> {
    const defaults = this.settings.value.orderDefaults;
    if (!defaults || !defaults.customerId || !defaults.termId)
      throw new Error(
        'Configure orderDefaults: customerId, termId, pricesIncludeTax and vatRate',
      );
    // Reconcile against ERP before any creation, including after a previous ambiguous exchange.
    const existing = await this.client.request({
      endpoint: '/sales/orders/list',
      method: 'POST',
      body: {
        options: { offset: 0, limit: 2 },
        fields: ['salesOrderId'],
        filterBy: [{ field: 'sourceOrderId', operator: '=', value: reference }],
      },
    });
    const matches = array(existing.data);
    if (matches.length > 1)
      throw new Error('Duplicate ERP source order reference');
    if (matches.length === 1) return text(object(matches[0]).salesOrderId);
    if (order.items.length === 0) throw new Error('Order contains no items');
    const net = (value: string) =>
      defaults.pricesIncludeTax
        ? new Decimal(value).div(
            new Decimal(1).plus(new Decimal(defaults.vatRate).div(100)),
          )
        : new Decimal(value);
    const items = order.items.map((line, index) => {
      const matches = mappings.filter(
        (m) => m.sku === line.sku || m.listingId === line.sku,
      );
      if (
        matches.length === 0 ||
        new Set(matches.map((m) => m.erpProductId)).size !== 1
      )
        throw new Error('Missing or ambiguous order SKU mapping');
      if (matches[0].currency !== order.currency)
        throw new Error('Order currency differs from mapping');
      return {
        itemOrder: index + 1,
        product: {
          productId: Number(
            z.string().regex(/^\d+$/).parse(matches[0].erpProductId),
          ),
        },
        itemDescription: line.name,
        quantity: line.quantity,
        unitPrice: numericMoney(net(line.unitPrice).toFixed(8)),
        currencyCode: order.currency,
        discountPercentage: 0,
      };
    });
    const shipping =
      defaults.shippingMode === 'exclude'
        ? '0'
        : required(order.shipping, 'source shipping amount');
    const response = await this.client.request({
      endpoint: '/sales/orders',
      method: 'POST',
      body: {
        customer: { customerId: defaults.customerId },
        term: { termId: defaults.termId },
        ...(defaults.branchId
          ? { branch: { branchId: defaults.branchId } }
          : {}),
        ...(defaults.sourceCode
          ? { source: { code: defaults.sourceCode } }
          : {}),
        issuedDate: order.createdAt,
        dueDate: order.createdAt,
        sourceOrderId: reference,
        purchaseOrderNumber: order.externalId,
        deliveryCost: numericMoney(net(shipping).toFixed(8)),
        items,
      },
    });
    return text(object(response.data).salesOrderId);
  }
  async create(
    resource: 'customer' | 'invoice',
    payload: Record<string, unknown>,
  ): Promise<string> {
    const endpoint =
      resource === 'customer' ? '/sales/customers' : '/sales/invoices';
    const response = await this.client.request({
      endpoint,
      method: 'POST',
      body: payload,
    });
    return text(
      object(response.data)[
        resource === 'customer' ? 'customerId' : 'salesInvoiceId'
      ],
    );
  }
}
