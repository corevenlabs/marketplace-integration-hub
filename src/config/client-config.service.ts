import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readFileSync, existsSync } from 'node:fs';
import { z } from 'zod';

export const channelSchema = z.enum([
  'mercadolibre',
  'falabella',
  'paris',
  'ripley',
]);
export type Channel = z.infer<typeof channelSchema>;
export const mappingSchema = z.object({
  sku: z.string().min(1),
  erpProductId: z.string().min(1),
  channel: channelSchema,
  listingId: z.string().min(1),
  variationId: z.string().optional(),
  warehouseIds: z.array(z.string().min(1)).min(1),
  safetyStock: z.number().int().nonnegative().default(0),
  priceListId: z.string().optional(),
  currency: z.enum(['CLP', 'USD', 'EUR']).default('CLP'),
  priceMultiplier: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .default('1'),
  priceAdjustment: z
    .string()
    .regex(/^-?\d+(\.\d+)?$/)
    .default('0'),
  roundPriceTo: z.number().int().positive().default(1),
  parisPriceType: z.string().optional(),
  parisStorePrice: z.string().optional(),
});
export type ProductMapping = z.infer<typeof mappingSchema>;
export const clientSchema = z
  .object({
    clientId: z.string().regex(/^[a-zA-Z0-9_-]+$/),
    mappings: z.array(mappingSchema).default([]),
    importableOrderStatuses: z
      .partialRecord(channelSchema, z.array(z.string().min(1)))
      .default({}),
    catalogTemplates: z
      .partialRecord(channelSchema, z.record(z.string(), z.unknown()))
      .default({}),
    orderDefaults: z
      .object({
        customerId: z.number().int().positive().optional(),
        termId: z.string().min(1).max(2).optional(),
        pricesIncludeTax: z.boolean(),
        vatRate: z.number().min(0).max(100),
        shippingMode: z.enum(['exclude', 'source']),
        branchId: z.number().int().positive().optional(),
        sourceCode: z.string().min(1).max(3).optional(),
      })
      .optional(),
    polling: z
      .object({
        enabled: z.boolean().default(false),
        intervalSeconds: z.number().int().min(60).default(900),
        ordersFrom: z.iso.datetime().optional(),
        stock: z.boolean().default(false),
        prices: z.boolean().default(false),
        orders: z.boolean().default(false),
      })
      .default({
        enabled: false,
        intervalSeconds: 900,
        stock: false,
        prices: false,
        orders: false,
      }),
  })
  .superRefine((v, ctx) => {
    const keys = v.mappings.map(
      (m) => `${m.channel}:${m.listingId}:${m.variationId ?? ''}`,
    );
    if (new Set(keys).size !== keys.length)
      ctx.addIssue({ code: 'custom', message: 'Duplicate listing mapping' });
    if (v.polling.enabled && v.polling.orders && !v.polling.ordersFrom)
      ctx.addIssue({
        code: 'custom',
        message: 'polling.ordersFrom is required for automatic order polling',
      });
  });
export type ClientConfig = z.infer<typeof clientSchema>;

@Injectable()
export class ClientConfigService {
  readonly value: ClientConfig;
  constructor(config: ConfigService) {
    const path = config.get<string>('CLIENT_CONFIG_PATH', 'config/client.json');
    this.value = clientSchema.parse(
      existsSync(path)
        ? JSON.parse(readFileSync(path, 'utf8'))
        : { clientId: 'unconfigured' },
    );
  }
  mapping(
    channel: Channel,
    sku: string,
    listingId?: string,
    variationId?: string,
  ): ProductMapping {
    const matches = this.value.mappings.filter(
      (m) =>
        m.channel === channel &&
        m.sku === sku &&
        (!listingId || m.listingId === listingId) &&
        (!variationId || m.variationId === variationId),
    );
    if (matches.length !== 1)
      throw new Error(
        'Configure exactly one mapping for this channel/SKU or enqueue by listing',
      );
    return matches[0];
  }
}
