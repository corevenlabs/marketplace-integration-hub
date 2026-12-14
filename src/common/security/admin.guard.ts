import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext): boolean {
    const expected = this.config.get<string>('ADMIN_API_KEY', '');
    const request = context.switchToHttp().getRequest<Request>();
    const actual = request.headers.authorization ?? '';
    const value = Buffer.from(actual);
    const secret = Buffer.from(`Bearer ${expected}`);
    if (
      !expected ||
      value.length !== secret.length ||
      !timingSafeEqual(value, secret)
    )
      throw new UnauthorizedException();
    return true;
  }
}
