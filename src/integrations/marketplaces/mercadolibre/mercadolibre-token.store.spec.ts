import {
  describe,
  it,
  expect,
  beforeEach,
} from 'vitest';

import {
  MercadoLibreInMemoryTokenStore,
} from './mercadolibre-token.store.js';

import type {
  MercadoLibreStoredToken,
} from './mercadolibre-token.interface.js';

describe('MercadoLibreInMemoryTokenStore', () => {
  let store: MercadoLibreInMemoryTokenStore;

  function createToken(
    sellerId = '987654',
  ): MercadoLibreStoredToken {
    const now = Date.now();

    return {
      sellerId,

      accessToken: 'mock-access-token',

      refreshToken: 'mock-refresh-token',

      tokenType: 'Bearer',

      scope: 'read write',

      expiresAt: now + 21600000,

      createdAt: now,

      updatedAt: now,
    };
  }

  beforeEach(() => {
    store = new MercadoLibreInMemoryTokenStore();
  });

  it('should return null when a token does not exist', async () => {
    const result = await store.get('unknown-seller');

    expect(result).toBeNull();
  });

  it('should save and retrieve a token', async () => {
    const token = createToken();

    await store.save(token);

    const result = await store.get(
      token.sellerId,
    );

    expect(result).toEqual(token);
  });

  it('should update an existing token', async () => {
    const token = createToken();

    await store.save(token);

    const updatedToken = {
      ...token,

      accessToken: 'new-access-token',

      refreshToken: 'new-refresh-token',

      updatedAt: token.updatedAt + 1000,
    };

    await store.save(updatedToken);

    const result = await store.get(
      token.sellerId,
    );

    expect(result).toEqual(updatedToken);
  });

  it('should maintain independent seller accounts', async () => {
    const firstToken = createToken('111111');

    const secondToken = {
      ...createToken('222222'),

      accessToken: 'second-access-token',

      refreshToken: 'second-refresh-token',
    };

    await store.save(firstToken);

    await store.save(secondToken);

    expect(
      await store.get('111111'),
    ).toEqual(firstToken);

    expect(
      await store.get('222222'),
    ).toEqual(secondToken);
  });

  it('should delete a stored token', async () => {
    const token = createToken();

    await store.save(token);

    await store.delete(token.sellerId);

    expect(
      await store.get(token.sellerId),
    ).toBeNull();
  });

  it('should safely delete a nonexistent token', async () => {
    await expect(
      store.delete('unknown-seller'),
    ).resolves.toBeUndefined();
  });

  it('should not affect other sellers when deleting a token', async () => {
    const firstToken = createToken('111111');

    const secondToken = createToken('222222');

    await store.save(firstToken);

    await store.save(secondToken);

    await store.delete('111111');

    expect(
      await store.get('111111'),
    ).toBeNull();

    expect(
      await store.get('222222'),
    ).toEqual(secondToken);
  });

  it('should protect stored tokens from external object modifications', async () => {
    const token = createToken();

    await store.save(token);

    token.accessToken = 'modified-token';

    token.refreshToken = 'modified-refresh-token';

    const result = await store.get(
      token.sellerId,
    );

    expect(result?.accessToken).toBe(
      'mock-access-token',
    );

    expect(result?.refreshToken).toBe(
      'mock-refresh-token',
    );
  });

  it('should return a copy of the stored token', async () => {
    const token = createToken();

    await store.save(token);

    const result = await store.get(
      token.sellerId,
    );

    expect(result).not.toBe(token);

    result!.accessToken = 'modified-token';

    const storedToken = await store.get(
      token.sellerId,
    );

    expect(storedToken?.accessToken).toBe(
      'mock-access-token',
    );
  });

  it('should not share tokens between store instances', async () => {
    const token = createToken();

    await store.save(token);

    const anotherStore =
      new MercadoLibreInMemoryTokenStore();

    expect(
      await anotherStore.get(token.sellerId),
    ).toBeNull();
  });
});