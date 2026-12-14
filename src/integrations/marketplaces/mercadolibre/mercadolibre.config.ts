import { registerAs } from '@nestjs/config';

export default registerAs('mercadolibre', () => ({
  enabled: process.env.MERCADOLIBRE_ENABLED === 'true',

  baseUrl: 'https://api.mercadolibre.com',

  authorizationUrl: 'https://auth.mercadolibre.cl',

  clientId: process.env.MERCADOLIBRE_CLIENT_ID ?? '',

  clientSecret: process.env.MERCADOLIBRE_CLIENT_SECRET ?? '',

  redirectUri: process.env.MERCADOLIBRE_REDIRECT_URI ?? '',

  sellerId: process.env.MERCADOLIBRE_SELLER_ID ?? '',

  siteId: process.env.MERCADOLIBRE_SITE_ID ?? 'MLC',

  pkceEnabled:
    process.env.MERCADOLIBRE_PKCE_ENABLED === 'true',

  timeout: 30000,

  tokenRefreshBuffer: 300000,
}));