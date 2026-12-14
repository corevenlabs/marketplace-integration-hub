import { Injectable, ConsoleLogger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { LogLevel } from '@nestjs/common';

@Injectable()
export class LoggerService extends ConsoleLogger {
  constructor(configService: ConfigService) {
    const level = configService.get<string>('LOG_LEVEL', 'info');

    const levels: Record<string, LogLevel[]> = {
      debug: ['debug', 'log', 'warn', 'error', 'fatal'],
      info: ['log', 'warn', 'error', 'fatal'],
      warn: ['warn', 'error', 'fatal'],
      error: ['error', 'fatal'],
    };

    super({
      json: true,
      colors: false,
      logLevels: levels[level] ?? levels.info,
    });
  }
}