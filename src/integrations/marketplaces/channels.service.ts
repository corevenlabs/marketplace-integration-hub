import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Channel } from '../../config/client-config.service.js';
import type { ChannelAdapter } from './channel.types.js';
import { MercadoLibreOperations } from './mercadolibre/mercadolibre.operations.js';
import { ParisAdapter } from './paris/paris.adapter.js';
import { FalabellaAdapter } from './falabella/falabella.adapter.js';
import { RipleyAdapter } from './ripley/ripley.adapter.js';
import { object, text } from './api-validation.js';

@Injectable()
export class ChannelsService {
  constructor(
    private readonly ml: MercadoLibreOperations,
    private readonly paris: ParisAdapter,
    private readonly falabella: FalabellaAdapter,
    private readonly ripley: RipleyAdapter,
    private readonly config: ConfigService,
  ) {}
  enabled(): Channel[] {
    return (['mercadolibre', 'paris', 'falabella', 'ripley'] as const).filter(
      (c) => this.config.get(`${c.toUpperCase()}_ENABLED`) === 'true',
    );
  }
  get(channel: Channel): ChannelAdapter {
    if (!this.enabled().includes(channel))
      throw new ServiceUnavailableException(`Channel ${channel} is disabled`);
    return {
      mercadolibre: this.ml,
      paris: this.paris,
      falabella: this.falabella,
      ripley: this.ripley,
    }[channel];
  }
  async order(channel: Channel, id: string) {
    this.get(channel);
    if (channel !== 'mercadolibre')
      throw new Error(
        'Single-order notifications are supported by Mercado Libre; use polling for this channel',
      );
    return this.ml.order(id);
  }
  async feed(
    channel: Channel,
    id: string,
    type: 'offers' | 'products' = 'products',
  ) {
    this.get(channel);
    if (channel === 'falabella') return this.falabella.feed(id);
    if (channel === 'ripley') {
      const data = object(await this.ripley.importStatus(id, type));
      const status = text(data.status ?? data.import_status);
      const failed =
        status === 'FAILED' ||
        Number(data.lines_in_error ?? data.product_import_error_count ?? 0) > 0;
      return {
        done: failed || (type === 'offers' && status === 'COMPLETE'),
        failed,
        data,
      };
    }
    throw new Error('This channel does not use asynchronous feeds');
  }
}
