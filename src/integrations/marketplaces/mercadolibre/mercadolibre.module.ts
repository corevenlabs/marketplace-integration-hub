import { Module } from '@nestjs/common';

import { ConfigModule } from '@nestjs/config';

import mercadolibreConfig from './mercadolibre.config.js';
import { PersistenceModule } from '../../../common/persistence/persistence.module.js';
import { MercadoLibrePersistentTokenStore } from './mercadolibre-persistent-token.store.js';
import { MercadoLibreOAuthController } from './mercadolibre-oauth.controller.js';
import { AdminGuard } from '../../../common/security/admin.guard.js';

import { MercadoLibreAuthService } from './mercadolibre.auth.service.js';

import { MercadoLibreOAuthSessionService } from './mercadolibre.oauth-session.service.js';

import { MercadoLibreTokenService } from './mercadolibre-token.service.js';

import { MERCADOLIBRE_TOKEN_STORE } from './mercadolibre-token.interface.js';

import { MercadoLibreClient } from './mercadolibre.client.js';

import { MercadoLibreConnector } from './mercadolibre.connector.js';

@Module({
  imports: [ConfigModule.forFeature(mercadolibreConfig), PersistenceModule],

  providers: [
    MercadoLibreOAuthSessionService,

    MercadoLibreAuthService,

    {
      provide: MERCADOLIBRE_TOKEN_STORE,
      useClass: MercadoLibrePersistentTokenStore,
    },

    MercadoLibreTokenService,

    MercadoLibreClient,

    MercadoLibreConnector,
    AdminGuard,
  ],

  exports: [MercadoLibreConnector, MercadoLibreClient],
  controllers: [MercadoLibreOAuthController],
})
export class MercadoLibreModule {}
