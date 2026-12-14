import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../common/persistence/database.service.js';
import type {
  MercadoLibreStoredToken,
  MercadoLibreTokenStore,
} from './mercadolibre-token.interface.js';

@Injectable()
export class MercadoLibrePersistentTokenStore implements MercadoLibreTokenStore {
  constructor(private readonly database: DatabaseService) {}
  async get(sellerId: string): Promise<MercadoLibreStoredToken | null> {
    return this.database.getSecret(`ml:${sellerId}`);
  }
  async save(token: MercadoLibreStoredToken): Promise<void> {
    this.database.putSecret(`ml:${token.sellerId}`, token);
  }
  async delete(sellerId: string): Promise<void> {
    this.database.deleteSecret(`ml:${sellerId}`);
  }
}
