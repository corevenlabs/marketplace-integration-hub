import { Module } from '@nestjs/common';
import { MercadoLibreModule } from './mercadolibre/mercadolibre.module.js';
import { MercadoLibreOperations } from './mercadolibre/mercadolibre.operations.js';
import { ParisAdapter } from './paris/paris.adapter.js';
import { FalabellaAdapter } from './falabella/falabella.adapter.js';
import { RipleyAdapter } from './ripley/ripley.adapter.js';
import { ChannelsService } from './channels.service.js';
@Module({
  imports: [MercadoLibreModule],
  providers: [
    MercadoLibreOperations,
    ParisAdapter,
    FalabellaAdapter,
    RipleyAdapter,
    ChannelsService,
  ],
  exports: [ChannelsService],
})
export class ChannelsModule {}
