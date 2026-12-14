import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../../common/persistence/database.service.js';
@Controller('ready')
export class ReadinessController {
  constructor(private readonly database: DatabaseService) {}
  @Get() ready() {
    try {
      this.database.db.prepare('SELECT 1').get();
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('Storage is not ready');
    }
  }
}
