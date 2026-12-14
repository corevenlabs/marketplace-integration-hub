import {
  describe,
  it,
  expect,
} from 'vitest';

import { createHash } from 'node:crypto';

import {
  MercadoLibreOAuth,
} from './mercadolibre.oauth.js';

describe('MercadoLibreOAuth', () => {
  it('should generate a valid state', () => {
    const state = MercadoLibreOAuth.generateState();

    expect(state).toHaveLength(43);

    expect(state).toMatch(
      /^[A-Za-z0-9_-]+$/,
    );
  });

  it('should generate unique states', () => {
    const states = Array.from(
      { length: 100 },
      () => MercadoLibreOAuth.generateState(),
    );

    expect(new Set(states).size).toBe(100);
  });

  it('should generate a valid PKCE verifier', () => {
    const pkce = MercadoLibreOAuth.generatePkce();

    expect(
      pkce.codeVerifier.length,
    ).toBeGreaterThanOrEqual(43);

    expect(
      pkce.codeVerifier.length,
    ).toBeLessThanOrEqual(128);

    expect(pkce.codeVerifier).toMatch(
      /^[A-Za-z0-9_-]+$/,
    );
  });

  it('should use the S256 challenge method', () => {
    const pkce = MercadoLibreOAuth.generatePkce();

    expect(
      pkce.codeChallengeMethod,
    ).toBe('S256');
  });

  it('should generate the correct SHA-256 challenge', () => {
    const pkce = MercadoLibreOAuth.generatePkce();

    const expectedChallenge = createHash('sha256')
      .update(pkce.codeVerifier)
      .digest('base64url');

    expect(pkce.codeChallenge).toBe(
      expectedChallenge,
    );

    expect(pkce.codeChallenge).toHaveLength(43);
  });

  it('should generate unique PKCE verifiers', () => {
    const first = MercadoLibreOAuth.generatePkce();

    const second = MercadoLibreOAuth.generatePkce();

    expect(first.codeVerifier).not.toBe(
      second.codeVerifier,
    );

    expect(first.codeChallenge).not.toBe(
      second.codeChallenge,
    );
  });

  it('should accept matching states', () => {
    const state = MercadoLibreOAuth.generateState();

    expect(
      MercadoLibreOAuth.validateState(
        state,
        state,
      ),
    ).toBe(true);
  });

  it('should reject different states of equal length', () => {
    expect(
      MercadoLibreOAuth.validateState(
        'state-123',
        'state-456',
      ),
    ).toBe(false);
  });

  it('should reject states with different lengths', () => {
    expect(
      MercadoLibreOAuth.validateState(
        'valid-state',
        'invalid',
      ),
    ).toBe(false);
  });

  it('should reject empty states', () => {
    expect(
      MercadoLibreOAuth.validateState('', ''),
    ).toBe(false);

    expect(
      MercadoLibreOAuth.validateState(
        'valid-state',
        '',
      ),
    ).toBe(false);

    expect(
      MercadoLibreOAuth.validateState(
        '',
        'valid-state',
      ),
    ).toBe(false);
  });
});