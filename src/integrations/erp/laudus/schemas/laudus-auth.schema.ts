import { z } from 'zod';

export const LaudusLoginRequestSchema = z.object({
  userName: z.string().min(1),
  password: z.string().min(1),
  companyVATId: z.string().min(1),
});

export const LaudusLoginResponseSchema = z.object({
  token: z.string().min(1),
  expiration: z.iso.datetime({
    offset: true,
  }),
});

export type LaudusLoginRequest = z.infer<
  typeof LaudusLoginRequestSchema
>;

export type LaudusLoginResponse = z.infer<
  typeof LaudusLoginResponseSchema
>;