import { describe, expect, it } from 'vitest';
import { clientSchema } from './client-config.service.js';
import { renderCatalogTemplate } from './catalog-template.js';
import { validateEnv } from './env.validation.js';

describe('client configuration', () => {
  it('defaults to no automation and no importable states', () => {
    const settings = clientSchema.parse({ clientId: 'demo' });
    expect(settings.polling.enabled).toBe(false);
    expect(settings.importableOrderStatuses).toEqual({});
  });
  it('rejects duplicate targets and missing warehouses', () => {
    const mapping = {
      sku: 'A',
      erpProductId: '1',
      channel: 'mercadolibre',
      listingId: 'MLC1',
      warehouseIds: ['one'],
    };
    expect(
      clientSchema.safeParse({ clientId: 'demo', mappings: [mapping, mapping] })
        .success,
    ).toBe(false);
    expect(
      clientSchema.safeParse({
        clientId: 'demo',
        mappings: [{ ...mapping, warehouseIds: [] }],
      }).success,
    ).toBe(false);
  });
  it('allows blank credentials for disabled integrations but fails enabled incomplete ones', () => {
    expect(
      validateEnv({
        MERCADOLIBRE_REDIRECT_URI: '',
        PARIS_BASE_URL: '',
        TOKEN_ENCRYPTION_KEY: '',
      }).DRY_RUN,
    ).toBe(true);
    expect(() => validateEnv({ MERCADOLIBRE_ENABLED: 'true' })).toThrow();
    expect(() => validateEnv({ LAUDUS_ENABLED: 'true' })).toThrow();
  });
  it('substitutes product data in nested templates without evaluating code', () => {
    const product = { sku: 'A', name: 'Name', active: true };
    expect(
      renderCatalogTemplate(
        {
          Product: {
            SellerSku: '{{sku}}',
            Name: '{{name}}',
            Attributes: [{ value: 'literal ${process.env}' }],
          },
        },
        product,
      ),
    ).toEqual({
      Product: {
        SellerSku: 'A',
        Name: 'Name',
        Attributes: [{ value: 'literal ${process.env}' }],
      },
    });
    expect(() =>
      renderCatalogTemplate({ Brand: '{{brand}}' }, product),
    ).toThrow('brand');
  });
});
