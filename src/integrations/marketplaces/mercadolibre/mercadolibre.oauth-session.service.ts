import { Injectable, Optional } from '@nestjs/common';
import { DatabaseService } from '../../../common/persistence/database.service.js';

import { MercadoLibreOAuth } from './mercadolibre.oauth.js';

import { ErrorCode } from '../../../core/errors/error-code.enum.js';
import { IntegrationError } from '../../../core/errors/integration.error.js';

export interface MercadoLibreOAuthSession {
  state: string;

  codeVerifier?: string;

  createdAt: number;

  expiresAt: number;
}

export interface MercadoLibreOAuthSessionResult {
  state: string;

  codeChallenge?: string;

  codeChallengeMethod?: 'S256';

  expiresAt: number;
}

@Injectable()
export class MercadoLibreOAuthSessionService {
  constructor(@Optional() private readonly database?: DatabaseService) {}
  private readonly sessions = new Map<string, MercadoLibreOAuthSession>();

  private readonly sessionTtl = 10 * 60 * 1000;

  private readonly maxSessions = 1000;

  create(pkceEnabled = true): MercadoLibreOAuthSessionResult {
    this.cleanupExpired();

    const count = this.database
      ? Number(
          this.database.db
            .prepare('SELECT count(*) AS n FROM oauth_sessions')
            .get()?.n,
        )
      : this.sessions.size;
    if (count >= this.maxSessions) {
      throw new IntegrationError(
        ErrorCode.RATE_LIMIT,
        'Too many pending OAuth sessions',
        {
          provider: 'mercadolibre',
          statusCode: 429,
        },
      );
    }

    const state = MercadoLibreOAuth.generateState();

    const pkce = pkceEnabled ? MercadoLibreOAuth.generatePkce() : undefined;

    const now = Date.now();

    const session: MercadoLibreOAuthSession = {
      state,
      codeVerifier: pkce?.codeVerifier,
      createdAt: now,
      expiresAt: now + this.sessionTtl,
    };

    if (this.database)
      this.database.db
        .prepare('INSERT INTO oauth_sessions VALUES (?,?,?)')
        .run(state, this.database.seal(session), session.expiresAt);
    else this.sessions.set(state, session);

    return {
      state,
      codeChallenge: pkce?.codeChallenge,
      codeChallengeMethod: pkce?.codeChallengeMethod,
      expiresAt: session.expiresAt,
    };
  }

  consume(state: string): MercadoLibreOAuthSession {
    this.cleanupExpired();

    const row = this.database?.db
      .prepare('DELETE FROM oauth_sessions WHERE state=? RETURNING value')
      .get(state);
    const session = this.database
      ? row
        ? this.database.unseal<MercadoLibreOAuthSession>(String(row.value))
        : undefined
      : this.sessions.get(state);

    if (!session) {
      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Invalid or expired OAuth session',
        {
          provider: 'mercadolibre',
          statusCode: 400,
        },
      );
    }

    if (!MercadoLibreOAuth.validateState(session.state, state)) {
      throw new IntegrationError(
        ErrorCode.AUTHENTICATION_ERROR,
        'Invalid OAuth state',
        {
          provider: 'mercadolibre',
          statusCode: 400,
        },
      );
    }

    this.sessions.delete(state);

    return session;
  }

  private cleanupExpired(): void {
    const now = Date.now();
    this.database?.db
      .prepare('DELETE FROM oauth_sessions WHERE expires_at<=?')
      .run(now);

    for (const [state, session] of this.sessions) {
      if (session.expiresAt <= now) {
        this.sessions.delete(state);
      }
    }
  }
}
