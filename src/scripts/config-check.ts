import { ConfigModule, ConfigService } from '@nestjs/config';
import { validateEnv } from '../config/env.validation.js';
import { ClientConfigService } from '../config/client-config.service.js';

try {
  await ConfigModule.forRoot({
    isGlobal: true,
    envFilePath: '.env',
    validate: validateEnv,
  });
  const config = new ConfigService(validateEnv(process.env));
  const client = new ClientConfigService(config);
  console.log(
    JSON.stringify(
      {
        valid: true,
        clientId: client.value.clientId,
        mappings: client.value.mappings.length,
        polling: client.value.polling.enabled,
        dryRun: config.get('DRY_RUN'),
      },
      null,
      2,
    ),
  );
} catch {
  console.error(
    'Invalid environment or client configuration. Check .env.example and config/client.example.json.',
  );
  process.exitCode = 1;
}
