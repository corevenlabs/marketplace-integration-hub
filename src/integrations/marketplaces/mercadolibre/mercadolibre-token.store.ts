import { Injectable } from '@nestjs/common';

import type {
  MercadoLibreStoredToken,
  MercadoLibreTokenStore,
} from './mercadolibre-token.interface.js';

@Injectable()
export class MercadoLibreInMemoryTokenStore
  implements MercadoLibreTokenStore
{
  private readonly tokens = new Map<
    string,
    MercadoLibreStoredToken
  >();

  async get(
    sellerId: string,
  ): Promise<MercadoLibreStoredToken | null> {
    const token = this.tokens.get(sellerId);

    return token ? { ...token } : null;
  }

  async save(
    token: MercadoLibreStoredToken,
  ): Promise<void> {
    this.tokens.set(
      token.sellerId,
      { ...token },
    );
  }

  async delete(
    sellerId: string,
  ): Promise<void> {
    this.tokens.delete(sellerId);
  }
}