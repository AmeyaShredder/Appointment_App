import { pino, type Logger } from 'pino';
import type { Config } from './config.js';

export function createLogger(config: Pick<Config, 'logLevel' | 'env'>): Logger {
  return pino({
    level: config.logLevel,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'password',
        '*.password',
        'passwordHash',
        '*.passwordHash',
        'variables.input.password',
      ],
      censor: '[redacted]',
    },
    // Human-readable logs locally; structured JSON everywhere else.
    ...(config.env === 'development' ? { transport: { target: 'pino-pretty' } } : {}),
  });
}

export type { Logger };
