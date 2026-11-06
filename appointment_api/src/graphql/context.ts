import type { Request } from 'express';
import { forbidden, unauthenticated } from '../lib/errors.js';
import type { Role, UserDocument } from '../models/index.js';
import type { Services } from '../services/index.js';
import { createLoaders, type Loaders } from './loaders.js';

export interface GraphQLContext {
  user: UserDocument | null;
  /** A token was sent but was malformed, expired or revoked. */
  invalidToken: boolean;
  clientIp: string;
  services: Services;
  loaders: Loaders;
}

export async function buildContext(req: Request, services: Services): Promise<GraphQLContext> {
  let user: UserDocument | null = null;
  let invalidToken = false;

  const header = req.headers.authorization;
  if (header) {
    const token = /^Bearer\s+(\S+)$/i.exec(header.trim())?.[1];
    user = token ? await services.auth.userFromToken(token) : null;
    invalidToken = !user;
  }

  return {
    user,
    invalidToken,
    clientIp: req.ip ?? 'unknown',
    services,
    loaders: createLoaders(),
  };
}

export function requireUser(ctx: GraphQLContext): UserDocument {
  if (!ctx.user) {
    throw unauthenticated(
      ctx.invalidToken ? 'Your session is invalid or has expired. Sign in again.' : undefined,
    );
  }
  return ctx.user;
}

export function requireRole(ctx: GraphQLContext, role: Role): UserDocument {
  const user = requireUser(ctx);
  if (user.role !== role) {
    throw forbidden(role === 'DOCTOR' ? 'Only doctors can do this' : 'Only patients can do this');
  }
  return user;
}
