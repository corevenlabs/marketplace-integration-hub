import {
  Controller,
  Get,
  Query,
  UseGuards,
  HttpCode,
  Header,
} from '@nestjs/common';
import { z } from 'zod';
import { AdminGuard } from '../../../common/security/admin.guard.js';
import { MercadoLibreAuthService } from './mercadolibre.auth.service.js';
import { MercadoLibreTokenService } from './mercadolibre-token.service.js';

@Controller('integrations/mercadolibre/oauth')
export class MercadoLibreOAuthController {
  constructor(
    private readonly auth: MercadoLibreAuthService,
    private readonly tokens: MercadoLibreTokenService,
  ) {}
  @Get('authorize')
  @UseGuards(AdminGuard)
  @Header('Cache-Control', 'no-store')
  authorize() {
    return { url: this.auth.createAuthorizationUrl() };
  }

  // The one-use state authenticates the callback. Never return OAuth tokens.
  @Get('callback')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  async callback(
    @Query('code', { schema: z.string().min(1).max(2048) }) code: string,
    @Query('state', { schema: z.string().regex(/^[\w-]{43}$/) }) state: string,
  ) {
    await this.tokens.authorize(code, state);
    return { authorized: true };
  }
}
