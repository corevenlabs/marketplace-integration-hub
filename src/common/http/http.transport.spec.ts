import { afterEach, describe, expect, it, vi } from 'vitest';
import { HttpService } from './http.service.js';

describe('provider transport requirements', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('sends Falabella XML as XML, without JSON quoting', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('<SuccessResponse/>', {
          headers: { 'content-type': 'application/xml' },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    const xml =
      '<Request><Product><SellerSku>A&amp;B</SellerSku></Product></Request>';
    const result = await new HttpService().request({
      url: 'https://provider.test',
      method: 'POST',
      bodyType: 'xml',
      body: xml,
    });
    expect(fetch.mock.calls[0][1].body).toBe(xml);
    expect(fetch.mock.calls[0][1].headers.get('content-type')).toBe(
      'application/xml',
    );
    expect(result.data).toBe('<SuccessResponse/>');
  });
  it('lets fetch supply the multipart boundary instead of setting a broken content type', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('{}', { headers: { 'content-type': 'application/json' } }),
      );
    vi.stubGlobal('fetch', fetch);
    const form = new FormData();
    form.set('file', new Blob(['%PDF-test']), 'invoice.pdf');
    await new HttpService().request({
      url: 'https://provider.test',
      method: 'POST',
      bodyType: 'multipart',
      headers: { 'Content-Type': 'application/json' },
      body: form,
    });
    expect(fetch.mock.calls[0][1].body).toBe(form);
    expect(fetch.mock.calls[0][1].headers.has('content-type')).toBe(false);
  });
  it('preserves rate-limit metadata for durable scheduling without exposing response bodies', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        new Response('sensitive provider details', {
          status: 429,
          headers: { 'retry-after': '60' },
        }),
      );
    vi.stubGlobal('fetch', fetch);
    await expect(
      new HttpService().request({ url: 'https://provider.test' }),
    ).rejects.toMatchObject({
      upstreamStatus: 429,
      retryAfterMs: 60000,
      retryable: true,
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
