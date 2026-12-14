import { z } from 'zod';
import { channelSchema } from '../../config/client-config.service.js';

export const jobKinds = [
  'inventory',
  'price',
  'orders.pull',
  'order.fetch',
  'order.import',
  'catalog.create',
  'catalog.update',
  'invoice.upload',
  'shipment.update',
  'order.cancel',
  'erp.customer',
  'erp.invoice',
] as const;
export type JobKind = (typeof jobKinds)[number];
export const enqueueSchema = z.object({
  channel: channelSchema,
  kind: z.enum(jobKinds),
  key: z.string().min(1).max(200),
  payload: z.record(z.string(), z.unknown()).default({}),
  dryRun: z.boolean().default(true),
});
export const importedOrderSchema = z.object({
  externalId: z.string().min(1),
  sellerId: z.string().min(1),
  status: z.string().min(1),
  currency: z.enum(['CLP', 'USD', 'EUR']),
  createdAt: z.iso.datetime({ offset: true }),
  customer: z
    .object({
      taxId: z.string().optional(),
      name: z.string().optional(),
      email: z.string().optional(),
    })
    .optional(),
  shipping: z
    .string()
    .regex(/^\d+(\.\d+)?$/)
    .optional(),
  items: z
    .array(
      z.object({
        sku: z.string().min(1),
        quantity: z.number().int().positive(),
        unitPrice: z.string().regex(/^\d+(\.\d+)?$/),
        name: z.string().min(1),
      }),
    )
    .min(1),
});
export type EnqueueInput = z.infer<typeof enqueueSchema>;
export interface StoredJob {
  id: string;
  dedupe_key: string;
  kind: JobKind;
  channel: z.infer<typeof channelSchema>;
  payload: string;
  dry_run: number;
  status: string;
  attempts: number;
  available_at: number;
  created_at: number;
  updated_at: number;
  result: string | null;
  error_code: string | null;
  lease_until: number | null;
}
