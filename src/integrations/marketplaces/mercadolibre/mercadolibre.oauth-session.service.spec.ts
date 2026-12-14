import {
  describe,
  it,
  expect,
  beforeEach,
  afterEach,
  vi,
} from 'vitest';

import { createHash } from 'node:crypto';

import {
  MercadoLibreOAuthSessionService,
} from './mercadolibre.oauth-session.service.js';

import {
  ErrorCode,
} from '../../../core/errors/error-code.enum.js';

describe('MercadoLibreOAuthSessionService', () => {
  let service: MercadoLibreOAuthSessionService;

  beforeEach(() => {
    vi.useFakeTimers();

    vi.setSystemTime(
      new Date('2026-01-01T12:00:00.000Z'),
    );

    service = new MercadoLibreOAuthSessionService();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('should create an OAuth session with PKCE', () => {
    const session = service.create(true);

    expect(session.state).toBeTruthy();

    expect(session.codeChallenge).toBeTruthy();

    expect(
      session.codeChallengeMethod,
    ).toBe('S256');

    expect(session.expiresAt).toBe(
      Date.now() + 10 * 60 * 1000,
    );
  });

  it('should create an OAuth session without PKCE', () => {
    const session = service.create(false);

    expect(session.state).toBeTruthy();

    expect(
      session.codeChallenge,
    ).toBeUndefined();

    expect(
      session.codeChallengeMethod,
    ).toBeUndefined();

    const storedSession = service.consume(
      session.state,
    );

    expect(
      storedSession.codeVerifier,
    ).toBeUndefined();
  });

  it('should enable PKCE by default', () => {
    const session = service.create();

    expect(session.codeChallenge).toBeTruthy();

    expect(
      session.codeChallengeMethod,
    ).toBe('S256');
  });

  it('should not expose the code verifier when creating a session', () => {
    const session = service.create(true);

    expect(session).not.toHaveProperty(
      'codeVerifier',
    );
  });

  it('should consume a valid OAuth session', () => {
    const session = service.create(true);

    const storedSession = service.consume(
      session.state,
    );

    expect(storedSession.state).toBe(
      session.state,
    );

    expect(
      storedSession.codeVerifier,
    ).toBeTruthy();

    expect(storedSession.createdAt).toBe(
      Date.now(),
    );

    expect(storedSession.expiresAt).toBe(
      session.expiresAt,
    );
  });

  it('should preserve the correct PKCE verifier', () => {
    const session = service.create(true);

    const storedSession = service.consume(
      session.state,
    );

    const expectedChallenge = createHash('sha256')
      .update(storedSession.codeVerifier!)
      .digest('base64url');

    expect(expectedChallenge).toBe(
      session.codeChallenge,
    );
  });

  it('should reject an unknown state', () => {
    expect(() => {
      service.consume('invalid-state');
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.AUTHENTICATION_ERROR,
        statusCode: 400,
      }),
    );
  });

  it('should reject a reused OAuth session', () => {
    const session = service.create();

    service.consume(session.state);

    expect(() => {
      service.consume(session.state);
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.AUTHENTICATION_ERROR,
      }),
    );
  });

  it('should reject an expired OAuth session', () => {
    const session = service.create();

    vi.advanceTimersByTime(
      10 * 60 * 1000 + 1,
    );

    expect(() => {
      service.consume(session.state);
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.AUTHENTICATION_ERROR,
      }),
    );
  });

  it('should reject a session at its expiration boundary', () => {
    const session = service.create();

    vi.advanceTimersByTime(
      10 * 60 * 1000,
    );

    expect(() => {
      service.consume(session.state);
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.AUTHENTICATION_ERROR,
      }),
    );
  });

  it('should accept a session before expiration', () => {
    const session = service.create();

    vi.advanceTimersByTime(
      10 * 60 * 1000 - 1,
    );

    const storedSession = service.consume(
      session.state,
    );

    expect(storedSession.state).toBe(
      session.state,
    );
  });

  it('should maintain independent OAuth sessions', () => {
    const first = service.create();

    const second = service.create();

    expect(first.state).not.toBe(
      second.state,
    );

    const firstSession = service.consume(
      first.state,
    );

    const secondSession = service.consume(
      second.state,
    );

    expect(firstSession.state).toBe(
      first.state,
    );

    expect(secondSession.state).toBe(
      second.state,
    );

    expect(
      firstSession.codeVerifier,
    ).not.toBe(
      secondSession.codeVerifier,
    );
  });

  it('should enforce the maximum session limit', () => {
    for (let i = 0; i < 1000; i++) {
      service.create(false);
    }

    expect(() => {
      service.create(false);
    }).toThrow(
      expect.objectContaining({
        code: ErrorCode.RATE_LIMIT,
        statusCode: 429,
      }),
    );
  });

  it('should remove expired sessions and free capacity', () => {
    for (let i = 0; i < 1000; i++) {
      service.create(false);
    }

    vi.advanceTimersByTime(
      10 * 60 * 1000,
    );

    expect(() => {
      service.create(false);
    }).not.toThrow();
  });
});