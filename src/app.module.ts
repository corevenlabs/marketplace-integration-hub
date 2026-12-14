import { Module } from '@nestjs/common';

import { ConfigModule } from '@nestjs/config';
import { ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { StandardSchemaValidationPipe } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { ObserveModule } from './observe.js';
import { SyncModule } from './modules/sync/sync.module.js';
import { GlobalExceptionFilter } from './core/errors/global-exception.filter.js';

import { AppController } from './app.controller.js';

import { AppService } from './app.service.js';

import { validateEnv } from './config/env.validation.js';

import { LoggerModule } from './common/logger/logger.module.js';

import { HttpModule } from './common/http/http.module.js';

import { HealthModule } from './modules/health/health.module.js';

import { LaudusModule } from './integrations/erp/laudus/laudus.module.js';

import { MercadoLibreModule } from './integrations/marketplaces/mercadolibre/mercadolibre.module.js';

@Module({
  imports: [
    ObserveModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        enabled:
          config.get('NODE_ENV') === 'production' &&
          Boolean(config.get('OBSERVE_APP_KEY')),
        appKey: config.get('OBSERVE_APP_KEY', ''),
        appSecret: config.get('OBSERVE_APP_SECRET', ''),
        serviceId: 'marketplace-integration',
        http: { ignore: ['/health'] },
      }),
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
      validate: validateEnv,
      cache: true,
    }),

    LoggerModule,

    HttpModule,

    HealthModule,

    LaudusModule,

    MercadoLibreModule,
    ScheduleModule.forRoot(),
    SyncModule,
  ],

  controllers: [AppController],

  providers: [
    AppService,
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_PIPE, useClass: StandardSchemaValidationPipe },
  ],
})
export class AppModule {}
