import { z } from 'zod';
export const LaudusProductSchema = z.object({
  productId: z
    .union([z.number().int().positive(), z.string().min(1)])
    .transform(String),
  sku: z.string().min(1),
  description: z.string().min(1),
  barCode: z.string().nullish(),
  discontinued: z.boolean(),
  canBeSold: z.boolean(),
});
export type LaudusProduct = z.infer<typeof LaudusProductSchema>;
