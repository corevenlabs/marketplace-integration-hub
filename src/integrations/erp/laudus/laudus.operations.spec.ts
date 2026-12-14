import { describe, expect, it, vi } from 'vitest';
import type { LaudusClient } from './laudus.client.js';
import { LaudusOperations } from './laudus.operations.js';
import {
  ClientConfigService,
  clientSchema,
} from '../../../config/client-config.service.js';

describe('Laudus business mapping', () => {
  const settings = clientSchema.parse({
    clientId: 'demo',
    mappings: [
      {
        sku: 'A',
        erpProductId: '10',
        channel: 'mercadolibre',
        listingId: 'MLC1',
        warehouseIds: ['one', 'two'],
        safetyStock: 2,
        priceListId: '1',
        priceMultiplier: '1.10',
        roundPriceTo: 10,
      },
    ],
    orderDefaults: {
      customerId: 1,
      termId: 'CA',
      pricesIncludeTax: true,
      vatRate: 19,
      shippingMode: 'exclude',
    },
  });
  const service = (request: ReturnType<typeof vi.fn>) =>
    new LaudusOperations(
      { request } as unknown as LaudusClient,
      { value: settings } as ClientConfigService,
    );
  it('aggregates only configured warehouses, subtracts safety stock and floors units', async () => {
    const request = vi.fn().mockResolvedValue({
      data: {
        productId: 10,
        warehouses: [
          { warehouseId: 'one', stock: 4.7 },
          { warehouseId: 'two', stock: 3.1 },
          { warehouseId: 'other', stock: 1000 },
        ],
      },
    });
    expect(await service(request).inventory(settings.mappings[0])).toBe(5);
  });
  it('refuses to turn a missing warehouse into zero stock', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        data: { productId: 10, warehouses: [{ warehouseId: 'one', stock: 4 }] },
      });
    await expect(
      service(request).inventory(settings.mappings[0]),
    ).rejects.toThrow('warehouse');
  });
  it('applies decimal price rules and rejects a different currency', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        data: { productId: 10, currencyCode: 'CLP', unitPriceWithTaxes: 1190 },
      });
    expect(await service(request).price(settings.mappings[0])).toBe('1310');
    request.mockResolvedValue({
      data: { productId: 10, currencyCode: 'USD', unitPriceWithTaxes: 1190 },
    });
    await expect(service(request).price(settings.mappings[0])).rejects.toThrow(
      'currency',
    );
  });
  it('maps gross line prices to ERP net prices using the explicit tax policy', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ data: [] })
      .mockResolvedValueOnce({ data: { salesOrderId: 55 } });
    const order = {
      externalId: '123',
      sellerId: 'seller',
      status: 'paid',
      currency: 'CLP',
      createdAt: '2026-01-01T00:00:00Z',
      shipping: '10',
      items: [{ sku: 'A', quantity: 2, unitPrice: '1190', name: 'Product' }],
    };
    expect(
      await service(request).importOrder(
        order,
        'demo:ml:seller:123',
        settings.mappings,
      ),
    ).toBe('55');
    expect(request.mock.calls[1][0].body).toMatchObject({
      sourceOrderId: 'demo:ml:seller:123',
      customer: { customerId: 1 },
      deliveryCost: 0,
      items: [{ product: { productId: 10 }, quantity: 2, unitPrice: 1000 }],
    });
  });
  it('reconciles an already-created ERP order without creating a second one', async () => {
    const request = vi.fn().mockResolvedValue({ data: [{ salesOrderId: 55 }] });
    const order = {
      externalId: '123',
      sellerId: 'seller',
      status: 'paid',
      currency: 'CLP',
      createdAt: '2026-01-01T00:00:00Z',
      items: [{ sku: 'A', quantity: 1, unitPrice: '1190', name: 'Product' }],
    };
    expect(
      await service(request).importOrder(
        order,
        'demo:ml:seller:123',
        settings.mappings,
      ),
    ).toBe('55');
    expect(request).toHaveBeenCalledTimes(1);
  });
});
