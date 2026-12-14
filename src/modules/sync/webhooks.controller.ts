import {
  Body,
  Controller,
  HttpCode,
  Param,
  Post,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerGuard } from '@nestjs/throttler';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { SyncService } from './sync.service.js';

const notification = z.object({
  _id: z.string().min(1).optional(),
  topic: z.string(),
  resource: z.string(),
  user_id: z.number().int().positive(),
  application_id: z.number().int().positive(),
  sent: z.string().optional(),
});
type Notification = z.infer<typeof notification>;
@Controller('webhooks')
@UseGuards(ThrottlerGuard)
export class WebhooksController {
  constructor(
    private readonly config: ConfigService,
    private readonly sync: SyncService,
  ) {}
  // Configure the complete URL, including a random secret, in the app's notification settings.
  @Post('mercadolibre/:secret')
  @HttpCode(200)
  receive(
    @Param('secret') secret: string,
    @Body({ schema: notification }) body: Notification,
  ) {
    const expected = this.config.get<string>('MERCADOLIBRE_WEBHOOK_SECRET', '');
    const actual = Buffer.from(secret);
    const target = Buffer.from(expected);
    if (
      !expected ||
      actual.length !== target.length ||
      !timingSafeEqual(actual, target)
    )
      throw new UnauthorizedException();
    if (
      String(body.user_id) !== this.config.get('MERCADOLIBRE_SELLER_ID') ||
      String(body.application_id) !== this.config.get('MERCADOLIBRE_CLIENT_ID')
    )
      throw new UnauthorizedException();
    if (body.topic !== 'orders_v2') return { accepted: true, ignored: true };
    const match = /^\/orders\/(\d+)$/.exec(body.resource);
    if (!match) return { accepted: true, ignored: true };
    const job = this.sync.enqueue({
      channel: 'mercadolibre',
      kind: 'order.fetch',
      key: body._id ?? `${match[1]}:${body.sent ?? 'notification'}`,
      payload: { id: match[1] },
      dryRun: this.config.getOrThrow<boolean>('DRY_RUN'),
    });
    return { accepted: true, jobId: job.id };
  }
}
