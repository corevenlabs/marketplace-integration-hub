import { registerAs } from '@nestjs/config';

export default registerAs('laudus', () => ({
  enabled: process.env.LAUDUS_ENABLED === 'true',

  baseUrl: 'https://api.laudus.cl',

  companyVatId: process.env.LAUDUS_COMPANY_VAT_ID ?? '',

  username: process.env.LAUDUS_USERNAME ?? '',

  password: process.env.LAUDUS_PASSWORD ?? '',

  timeout: 30000,

  tokenRefreshBuffer: 60000,
}));