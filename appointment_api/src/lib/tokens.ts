import jwt from 'jsonwebtoken';
import type { Config } from '../config.js';

export interface TokenClaims {
  userId: string;
  tokenVersion: number;
}

export class TokenService {
  constructor(private readonly options: Config['jwt']) {}

  issue(userId: string, tokenVersion: number): { token: string; expiresAt: Date } {
    const { secret, ttlSeconds, issuer } = this.options;
    const token = jwt.sign({ ver: tokenVersion }, secret, {
      algorithm: 'HS256',
      subject: userId,
      issuer,
      audience: issuer,
      expiresIn: ttlSeconds,
    });
    return { token, expiresAt: new Date(Date.now() + ttlSeconds * 1000) };
  }

  /** Returns the claims, or null if the token is malformed, expired or forged. */
  verify(token: string): TokenClaims | null {
    const { secret, issuer } = this.options;
    try {
      const payload = jwt.verify(token, secret, {
        algorithms: ['HS256'],
        issuer,
        audience: issuer,
      });
      if (typeof payload === 'string' || typeof payload.sub !== 'string') return null;
      const version: unknown = payload.ver;
      if (typeof version !== 'number') return null;
      return { userId: payload.sub, tokenVersion: version };
    } catch {
      return null;
    }
  }
}
