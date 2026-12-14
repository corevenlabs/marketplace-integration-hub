import { NestFactory } from '@nestjs/core';

import { AppModule } from '../app.module.js';

import {
  MercadoLibreConnector,
} from '../integrations/marketplaces/mercadolibre/mercadolibre.connector.js';

async function bootstrap(): Promise<void> {
  const app =
    await NestFactory.createApplicationContext(
      AppModule,
      {
        logger: false,
        abortOnError: false,
      },
    );

  try {
    const connector = app.get(
      MercadoLibreConnector,
    );

    console.log(
      'Checking Mercado Libre connection...',
    );

    const result =
      await connector.testConnection();

    console.log(
      JSON.stringify(result, null, 2),
    );

    process.exitCode = result.connected
      ? 0
      : 1;
  } finally {
    await app.close();
  }
}

bootstrap().catch(() => {
  console.error(
    'Mercado Libre connection test failed',
  );

  process.exitCode = 1;
});