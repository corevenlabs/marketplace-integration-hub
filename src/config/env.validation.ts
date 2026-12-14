import { z } from 'zod';

const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),

    PORT: z.coerce.number().int().min(1).max(65535).default(8080),

    APP_NAME: z.string().min(1).default('marketplace-integration'),

    APP_VERSION: z.string().default('1.0.0'),

    DRY_RUN: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),

    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    DATABASE_PATH: z.string().min(1).default('data/integration.sqlite'),
    CLIENT_CONFIG_PATH: z.string().min(1).default('config/client.json'),
    ADMIN_API_KEY: z.union([z.literal(''), z.string().min(32)]).optional(),
    TOKEN_ENCRYPTION_KEY: z
      .union([z.literal(''), z.string().regex(/^[a-f\d]{64}$/i)])
      .optional(),
    WORKER_ENABLED: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    OBSERVE_APP_KEY: z.string().optional(),
    OBSERVE_APP_SECRET: z.string().optional(),
    LAUDUS_ENABLED: z.enum(['true', 'false']).default('false'),
    LAUDUS_COMPANY_VAT_ID: z.string().optional(),
    LAUDUS_USERNAME: z.string().optional(),
    LAUDUS_PASSWORD: z.string().optional(),
    MERCADOLIBRE_ENABLED: z.enum(['true', 'false']).default('false'),
    MERCADOLIBRE_CLIENT_ID: z.string().optional(),
    MERCADOLIBRE_CLIENT_SECRET: z.string().optional(),
    MERCADOLIBRE_REDIRECT_URI: z.union([z.literal(''), z.url()]).optional(),
    MERCADOLIBRE_SELLER_ID: z.string().optional(),
    MERCADOLIBRE_WEBHOOK_SECRET: z
      .union([z.literal(''), z.string().min(32)])
      .optional(),
    FALABELLA_ENABLED: z.enum(['true', 'false']).default('false'),
    FALABELLA_USER_ID: z.string().optional(),
    FALABELLA_API_KEY: z.string().optional(),
    PARIS_ENABLED: z.enum(['true', 'false']).default('false'),
    PARIS_BASE_URL: z.union([z.literal(''), z.url()]).optional(),
    PARIS_API_KEY: z.string().optional(),
    PARIS_SELLER_ID: z.string().optional(),
    RIPLEY_ENABLED: z.enum(['true', 'false']).default('false'),
    RIPLEY_API_KEY: z.string().optional(),
    RIPLEY_SHOP_ID: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const requireKeys = (keys: (keyof typeof env)[]) => {
      for (const key of keys)
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required for enabled integration`,
          });
    };
    if (env.LAUDUS_ENABLED === 'true')
      requireKeys([
        'LAUDUS_COMPANY_VAT_ID',
        'LAUDUS_USERNAME',
        'LAUDUS_PASSWORD',
      ]);
    if (env.MERCADOLIBRE_ENABLED === 'true')
      requireKeys([
        'MERCADOLIBRE_CLIENT_ID',
        'MERCADOLIBRE_CLIENT_SECRET',
        'MERCADOLIBRE_REDIRECT_URI',
        'MERCADOLIBRE_SELLER_ID',
        'TOKEN_ENCRYPTION_KEY',
        'ADMIN_API_KEY',
      ]);
    if (env.FALABELLA_ENABLED === 'true')
      requireKeys(['FALABELLA_USER_ID', 'FALABELLA_API_KEY']);
    if (env.PARIS_ENABLED === 'true')
      requireKeys(['PARIS_BASE_URL', 'PARIS_API_KEY', 'PARIS_SELLER_ID']);
    if (env.RIPLEY_ENABLED === 'true')
      requireKeys(['RIPLEY_API_KEY', 'RIPLEY_SHOP_ID']);
    if (env.WORKER_ENABLED) requireKeys(['ADMIN_API_KEY']);
    if (Boolean(env.OBSERVE_APP_KEY) !== Boolean(env.OBSERVE_APP_SECRET))
      ctx.addIssue({
        code: 'custom',
        message: 'Both Observe keys are required',
      });
  });

export type EnvConfig = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): EnvConfig {
  return envSchema.parse(config);
}
