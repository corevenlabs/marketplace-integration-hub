import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';

import type { Request, Response } from 'express';

import { IntegrationError } from './integration.error.js';
import { ErrorCode } from './error-code.enum.js';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(
    GlobalExceptionFilter.name,
  );

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const response = context.getResponse<Response>();
    const request = context.getRequest<Request>();

    let statusCode = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCode.INTERNAL_ERROR;
    let message = 'Internal server error';

    if (exception instanceof IntegrationError) {
      statusCode = exception.statusCode;
      code = exception.code;
      message = 'Integration operation failed';
    } else if (exception instanceof HttpException) {
      statusCode = exception.getStatus();
      code = `HTTP_${statusCode}`;

      if (statusCode < 500) {
        message = exception.message;
      }
    }

    if (statusCode >= 500) {
      this.logger.error(
        `${request.method} failed: ${code}`,
      );
    }

    response.status(statusCode).json({
      success: false,
      error: {
        code,
        message,
        statusCode,
        timestamp: new Date().toISOString(),
      },
    });
  }
}