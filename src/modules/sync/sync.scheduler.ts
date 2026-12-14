import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { ConfigService } from '@nestjs/config';
import { SyncService } from './sync.service.js';

@Injectable()
export class SyncScheduler {
  private readonly logger = new Logger(SyncScheduler.name);
  constructor(
    private readonly sync: SyncService,
    private readonly config: ConfigService,
  ) {}
  @Interval(1000)
  async tick() {
    if (!this.config.get<boolean>('WORKER_ENABLED', false)) return;
    try {
      this.sync.poll();
    } catch {
      this.logger.error('Sync polling failed; inspect client configuration');
    }
    try {
      await this.sync.processNext();
    } catch {
      this.logger.error('Sync worker failed; inspect job status');
    }
  }
}
