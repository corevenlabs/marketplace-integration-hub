import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';

import { LaudusConnector } from '../integrations/erp/laudus/laudus.connector.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(
    AppModule,
    {
      logger: false,
      abortOnError: false,
    },
  );

  try {
    const connector = app.get(LaudusConnector);

    console.log('Checking Laudus connection...');

    const result = await connector.testConnection();

    console.log(JSON.stringify(result, null, 2));

    process.exitCode = result.connected ? 0 : 1;
  } finally {
    await app.close();
  }
}

bootstrap().catch(() => {
  console.error('Laudus connection test failed');
  process.exitCode = 1;
});