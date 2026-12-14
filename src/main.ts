import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';

import { AppModule } from './app.module.js';
import { LoggerService } from './common/logger/logger.service.js';
import { ObserveInstrument } from './observe.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from './configure-app.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    instrument: ObserveInstrument,
  });

  const logger = app.get(LoggerService);
  const configService = app.get(ConfigService);

  app.useLogger(logger);

  configureApp(app);

  const port = configService.getOrThrow<number>('PORT');

  await app.listen(port, '0.0.0.0');

  logger.log(`Marketplace Integration running on port ${port}`, 'Bootstrap');
}

await bootstrap();
