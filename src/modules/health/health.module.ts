import { Module } from '@nestjs/common';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { PersistenceModule } from '../../common/persistence/persistence.module.js';
import { ReadinessController } from './readiness.controller.js';

@Module({
  imports: [PersistenceModule],
  controllers: [HealthController, ReadinessController],
  providers: [HealthService],
})
export class HealthModule {}
