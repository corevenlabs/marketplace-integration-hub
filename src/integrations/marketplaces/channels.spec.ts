import { describe, expect, it, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import type { HttpService } from '../../common/http/http.service.js';
import {
  FalabellaAdapter,
  signFalabella,
} from './falabella/falabella.adapter.js';
import { ParisAdapter } from './paris/paris.adapter.js';
import { RipleyAdapter } from './ripley/ripley.adapter.js';

describe('marketplace HTTP contracts', () => {
  it('signs Falabella parameters with RFC3986 encoding and stable key order', () => {
    expect(
      signFalabella(
        {
          Version: '1.0',
          UserID: 'seller+test@example.com',
          Timestamp: '2026-12-14T00:00:00Z',
          Format: 'JSON',
          Filter: 'a b!*()',
          Action: 'GetProducts',
        },
        'test-key',
      ),
    ).toBe('498d3150e028f67e3cbe413e1cfe4c1ec22af9d1fa446c751d9c35b31024b02b');
  });
  it('sends escaped XML for Falabella stock and tracks the feed, not false completion', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        data: { SuccessResponse: { Head: { RequestId: 'feed-1' }, Body: '' } },
      });
    const adapter = new FalabellaAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        DRY_RUN: false,
        FALABELLA_ENABLED: 'true',
        FALABELLA_USER_ID: 'seller',
        FALABELLA_API_KEY: 'secret',
      }),
    );
    expect(
      await adapter.execute({
        operation: 'inventory',
        id: 'SKU<&',
        quantity: 3,
      }),
    ).toEqual({ externalId: 'feed-1', submitted: true });
    const call = request.mock.calls[0][0];
    expect(call.method).toBe('POST');
    expect(call.bodyType).toBe('xml');
    expect(call.body).toContain('<SellerSku>SKU&lt;&amp;</SellerSku>');
    expect(call.body).toContain('<OperatorCode>facl</OperatorCode>');
    expect(JSON.stringify(call)).not.toContain('secret');
  });
  it('rejects a Falabella error even when HTTP status is successful', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        data: { ErrorResponse: { Head: { ErrorCode: 'E007' } } },
      });
    const adapter = new FalabellaAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        DRY_RUN: false,
        FALABELLA_ENABLED: 'true',
        FALABELLA_USER_ID: 'seller',
        FALABELLA_API_KEY: 'secret',
      }),
    );
    await expect(adapter.products(0)).rejects.toThrow('Falabella rejected');
  });
  it('does not report partial feed errors as success', async () => {
    const request = vi
      .fn()
      .mockResolvedValue({
        data: {
          SuccessResponse: {
            Body: { FeedDetail: { Status: 'Finished', FailedRecords: '1' } },
          },
        },
      });
    const adapter = new FalabellaAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        FALABELLA_ENABLED: 'true',
        FALABELLA_USER_ID: 'seller',
        FALABELLA_API_KEY: 'secret',
      }),
    );
    expect(await adapter.feed('feed')).toMatchObject({
      done: true,
      failed: true,
    });
  });
  it('exchanges a Paris API key once and uses the resulting token for requests', async () => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({
        data: { accessToken: 'access', expiresIn: 14400 },
      })
      .mockResolvedValue({ data: { results: [], total: 0 } });
    const adapter = new ParisAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        PARIS_ENABLED: 'true',
        PARIS_BASE_URL: 'https://api-developers.ecomm-stg.cencosud.com',
        PARIS_API_KEY: 'api-key',
        PARIS_SELLER_ID: 'seller',
        DRY_RUN: true,
      }),
    );
    await adapter.products(0);
    await adapter.products(0);
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      headers: { Authorization: 'Bearer api-key' },
    });
    expect(request.mock.calls[1][0]).toMatchObject({
      headers: { Authorization: 'Bearer access' },
      query: { sellerId: 'seller' },
    });
    await expect(
      adapter.execute({ operation: 'inventory', id: 'sku', quantity: 1 }),
    ).rejects.toThrow('DRY_RUN');
  });
  it('rejects non-Cencosud API hosts before sending the API key', async () => {
    const request = vi.fn();
    const adapter = new ParisAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        PARIS_ENABLED: 'true',
        PARIS_BASE_URL: 'https://attacker.example',
        PARIS_API_KEY: 'key',
        PARIS_SELLER_ID: 'seller',
      }),
    );
    await expect(adapter.products(0)).rejects.toThrow('Invalid Paris');
    expect(request).not.toHaveBeenCalled();
  });
  it('uses PARTIAL_UPDATE for Ripley stock so unrelated offer fields are preserved', async () => {
    const request = vi.fn().mockResolvedValue({ data: { import_id: 42 } });
    const adapter = new RipleyAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        RIPLEY_ENABLED: 'true',
        RIPLEY_SHOP_ID: '7',
        RIPLEY_API_KEY: 'key',
        DRY_RUN: false,
      }),
    );
    expect(
      await adapter.execute({
        operation: 'inventory',
        id: 'SKU;"A',
        quantity: 4,
      }),
    ).toMatchObject({ submitted: true, externalId: '42' });
    const call = request.mock.calls[0][0];
    expect(call.url).toBe('https://ripley-prod.mirakl.net/api/offers/imports');
    expect(call.method).toBe('POST');
    expect(call.body.get('import_mode')).toBe('PARTIAL_UPDATE');
    expect(await call.body.get('file').text()).toBe(
      'sku;quantity\n"SKU;""A";4\n',
    );
  });
  it('does not send Ripley credentials to an unrelated origin', async () => {
    const request = vi.fn();
    const adapter = new RipleyAdapter(
      { request } as unknown as HttpService,
      new ConfigService({
        RIPLEY_ENABLED: 'true',
        RIPLEY_BASE_URL: 'https://ripley-prod.mirakl.net.attacker.example',
        RIPLEY_SHOP_ID: '1',
        RIPLEY_API_KEY: 'key',
      }),
    );
    await expect(adapter.products(0)).rejects.toThrow('Invalid Ripley');
    expect(request).not.toHaveBeenCalled();
  });
});
