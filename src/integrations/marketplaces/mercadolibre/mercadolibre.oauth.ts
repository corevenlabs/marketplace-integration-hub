import {
  randomBytes,
  createHash,
  timingSafeEqual,
} from 'node:crypto';

export interface MercadoLibrePkce {
  codeVerifier: string;
  codeChallenge: string;
  codeChallengeMethod: 'S256';
}

export class MercadoLibreOAuth {
  static generateState(): string {
    return randomBytes(32).toString('base64url');
  }

  static generatePkce(): MercadoLibrePkce {
    const codeVerifier = randomBytes(64)
      .toString('base64url');

    const codeChallenge = createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    return {
      codeVerifier,
      codeChallenge,
      codeChallengeMethod: 'S256',
    };
  }

  static validateState(
    expectedState: string,
    receivedState: string,
  ): boolean {
    if (!expectedState || !receivedState) {
      return false;
    }

    const expected = Buffer.from(
      expectedState,
      'utf8',
    );

    const received = Buffer.from(
      receivedState,
      'utf8',
    );

    if (expected.length !== received.length) {
      return false;
    }

    return timingSafeEqual(expected, received);
  }
}