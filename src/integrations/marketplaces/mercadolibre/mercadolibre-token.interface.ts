export interface MercadoLibreStoredToken {
  sellerId: string;

  accessToken: string;

  refreshToken: string;

  tokenType: string;

  scope?: string;

  expiresAt: number;

  createdAt: number;

  updatedAt: number;
}

export interface MercadoLibreTokenStore {
  get(
    sellerId: string,
  ): Promise<MercadoLibreStoredToken | null>;

  save(
    token: MercadoLibreStoredToken,
  ): Promise<void>;

  delete(
    sellerId: string,
  ): Promise<void>;
}

export const MERCADOLIBRE_TOKEN_STORE = Symbol(
  'MERCADOLIBRE_TOKEN_STORE',
);