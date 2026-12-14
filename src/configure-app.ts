import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

export function configureApp(app: NestExpressApplication): void {
  // Allows base64 PDFs while keeping a bounded request size.
  app.useBodyParser('json', { limit: '2mb' });
  app.enableShutdownHooks();
  const document = () =>
    SwaggerModule.createDocument(
      app,
      new DocumentBuilder()
        .setTitle('ERP Marketplace Integration')
        .setVersion('1.0.0')
        .addBearerAuth()
        .build(),
    );
  SwaggerModule.setup('docs', app, document);
}
