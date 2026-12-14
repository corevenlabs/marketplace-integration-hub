import type { Product } from '../core/entities/product.entity.js';

/** Data substitution only: never execute code from a client configuration. */
export function renderCatalogTemplate(
  template: Record<string, unknown>,
  product: Product,
): Record<string, unknown> {
  const fields: Record<string, string | boolean | undefined> = {
    sku: product.sku,
    name: product.name,
    description: product.description ?? product.name,
    barcode: product.barcode,
    brand: product.brand,
    active: product.active,
  };
  const render = (value: unknown): unknown => {
    if (typeof value === 'string')
      return value.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => {
        if (fields[key] === undefined)
          throw new Error(`Catalog template requires product field ${key}`);
        return String(fields[key]);
      });
    if (Array.isArray(value)) return value.map(render);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, render(v)]),
      );
    return value;
  };
  return render(template) as Record<string, unknown>;
}
