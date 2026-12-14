import { z } from 'zod';
import { Decimal } from 'decimal.js';
import { IntegrationError } from '../../core/errors/integration.error.js';
import { ErrorCode } from '../../core/errors/error-code.enum.js';

export const objectSchema = z.record(z.string(), z.unknown());
export const identifier = z
  .union([z.string().min(1), z.number().int().nonnegative()])
  .transform(String);
export const moneySchema = z
  .union([z.string().regex(/^\d+(\.\d+)?$/), z.number().finite().nonnegative()])
  .transform(String);
export function object(value: unknown): Record<string, unknown> {
  return objectSchema.parse(value);
}
export function array(value: unknown): unknown[] {
  return z.array(z.unknown()).parse(value);
}
export function text(value: unknown): string {
  return identifier.parse(value);
}
export function money(value: unknown): string {
  return moneySchema.parse(value);
}
export function numericMoney(value: string): number {
  const amount = new Decimal(money(value));
  if (amount.greaterThan(Number.MAX_SAFE_INTEGER))
    throw new Error('Amount exceeds safe API range');
  return amount.toNumber();
}
export function required(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim())
    throw new IntegrationError(
      ErrorCode.CONFIGURATION_ERROR,
      `Configure ${name}`,
      { statusCode: 409 },
    );
  return value;
}
export function unsupported(operation: string): never {
  throw new IntegrationError(
    ErrorCode.CONFIGURATION_ERROR,
    `Operation ${operation} requires a client-specific adapter`,
    { statusCode: 409 },
  );
}
export function segment(value: string): string {
  return encodeURIComponent(value);
}
