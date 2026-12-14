import { z } from 'zod';

export const MercadoLibreAuthorizationCodeSchema = z.object({
  grant_type: z.literal('authorization_code'),

  client_id: z.string().min(1),

  client_secret: z.string().min(1),

  code: z.string().min(1),

  redirect_uri: z.url(),

  code_verifier: z.string().min(43).max(128).optional(),
});

export const MercadoLibreRefreshTokenSchema = z.object({
  grant_type: z.literal('refresh_token'),

  client_id: z.string().min(1),

  client_secret: z.string().min(1),

  refresh_token: z.string().min(1),
});

export const MercadoLibreTokenResponseSchema = z.object({
  access_token: z.string().min(1),

  token_type: z.string().refine(
    (value) => value.toLowerCase() === 'bearer',
  ),

  expires_in: z.number().int().positive(),

  scope: z.string().optional(),

  user_id: z.number().int().positive(),

  refresh_token: z.string().min(1),
});

export const MercadoLibreUserResponseSchema = z.object({
  id: z.number().int().positive(),

  nickname: z.string().min(1),

  site_id: z.string().min(1),

  country_id: z.string().optional(),
});

export const MercadoLibreOAuthCallbackSchema = z.object({
  code: z.string().min(1),

  state: z.string().min(1),
});

export type MercadoLibreAuthorizationCode = z.infer<
  typeof MercadoLibreAuthorizationCodeSchema
>;

export type MercadoLibreRefreshToken = z.infer<
  typeof MercadoLibreRefreshTokenSchema
>;

export type MercadoLibreTokenResponse = z.infer<
  typeof MercadoLibreTokenResponseSchema
>;

export type MercadoLibreUserResponse = z.infer<
  typeof MercadoLibreUserResponseSchema
>;

export type MercadoLibreOAuthCallback = z.infer<
  typeof MercadoLibreOAuthCallbackSchema
>;