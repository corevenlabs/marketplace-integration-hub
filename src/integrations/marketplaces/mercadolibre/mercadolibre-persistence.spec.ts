import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { DatabaseService } from '../../../common/persistence/database.service.js';
import { MercadoLibreOAuthSessionService } from './mercadolibre.oauth-session.service.js';

describe('persistent OAuth state', () => {
  const db = new DatabaseService(
    new ConfigService({
      DATABASE_PATH: ':memory:',
      TOKEN_ENCRYPTION_KEY: 'a'.repeat(64),
    }),
  );
  afterEach(() => db.db.exec('DELETE FROM oauth_sessions'));
  afterAll(() => db.onModuleDestroy());
  it('consumes state from another service instance exactly once', () => {
    const first = new MercadoLibreOAuthSessionService(db);
    const second = new MercadoLibreOAuthSessionService(db);
    const session = first.create(true);
    expect(second.consume(session.state).codeVerifier).toBeDefined();
    expect(() => first.consume(session.state)).toThrow('Invalid or expired');
  });
  it('does not consume expired persistent sessions', () => {
    const sessions = new MercadoLibreOAuthSessionService(db);
    const session = sessions.create();
    db.db
      .prepare('UPDATE oauth_sessions SET expires_at=0 WHERE state=?')
      .run(session.state);
    expect(() => sessions.consume(session.state)).toThrow('Invalid or expired');
  });
});
