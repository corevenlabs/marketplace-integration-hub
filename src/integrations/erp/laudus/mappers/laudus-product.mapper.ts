import type { Product } from '../../../../core/entities/product.entity.js';
import type { LaudusProduct } from '../schemas/laudus-product.schema.js';
export function mapLaudusProduct(value: LaudusProduct): Product {
  return {
    externalId: value.productId,
    sku: value.sku,
    name: value.description,
    barcode: value.barCode ?? undefined,
    active: !value.discontinued && value.canBeSold,
  };
}
