import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import laudusConfig from './laudus.config.js';

import { LaudusAuthService } from './laudus.auth.service.js';
import { LaudusClient } from './laudus.client.js';
import { LaudusConnector } from './laudus.connector.js';
import { LaudusOperations } from './laudus.operations.js';
import { ClientConfigModule } from '../../../config/client-config.module.js';

@Module({
  imports: [ConfigModule.forFeature(laudusConfig), ClientConfigModule],
  providers: [
    LaudusAuthService,
    LaudusClient,
    LaudusConnector,
    LaudusOperations,
  ],
  exports: [LaudusConnector, LaudusOperations],
})
export class LaudusModule {}
