import { z } from 'zod';

const booleanString = z.enum(['true', 'false']).transform((value) => value === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65_535).default(4000),
  MONGODB_URI: z.string().min(1, 'is required'),
  MONGO_AUTO_INDEX: booleanString.default(true),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  JWT_TTL_SECONDS: z.coerce.number().int().min(60).default(3600),
  JWT_ISSUER: z.string().min(1).default('appointment-api'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),
  CORS_ORIGINS: z.string().default(''),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  GRAPHQL_INTROSPECTION: booleanString.optional(),
  GRAPHQL_MAX_DEPTH: z.coerce.number().int().min(1).default(8),
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).default(300),
  LOGIN_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  LOGIN_WINDOW_SECONDS: z.coerce.number().int().min(1).default(900),
  AUTH_MAX_PER_IP: z.coerce.number().int().min(1).default(50),
  DOCTOR_APPROVAL_REQUIRED: booleanString.default(true),
  STATIC_DIR: z.string().min(1).optional(),
});

export interface Config {
  env: 'development' | 'test' | 'production';
  isProduction: boolean;
  port: number;
  mongoUri: string;
  mongoAutoIndex: boolean;
  jwt: { secret: string; ttlSeconds: number; issuer: string };
  bcryptRounds: number;
  corsOrigins: string[];
  trustProxy: number;
  logLevel: string;
  graphql: { introspection: boolean; maxDepth: number };
  rateLimitPerMinute: number;
  login: {
    /** Failed sign-ins allowed per IP and email within the window. */
    maxAttempts: number;
    windowSeconds: number;
    /** Sign-ins and sign-ups allowed per IP within the window, for any email. */
    maxPerIp: number;
  };
  /** New doctors can't publish slots until approved with `npm run doctors`. */
  doctorApprovalRequired: boolean;
  /** Folder with the built web client, when this server should also serve it. */
  staticDir?: string | undefined;
}

/** Parses and validates environment variables. Throws a readable error listing every problem. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid configuration:\n${problems}`);
  }
  const e = parsed.data;
  const isProduction = e.NODE_ENV === 'production';

  if (isProduction && /change-me/i.test(e.JWT_SECRET)) {
    throw new Error(
      'Invalid configuration:\n  - JWT_SECRET: the example value must not be used in production',
    );
  }

  return {
    env: e.NODE_ENV,
    isProduction,
    port: e.PORT,
    mongoUri: e.MONGODB_URI,
    mongoAutoIndex: e.MONGO_AUTO_INDEX,
    jwt: { secret: e.JWT_SECRET, ttlSeconds: e.JWT_TTL_SECONDS, issuer: e.JWT_ISSUER },
    bcryptRounds: e.BCRYPT_ROUNDS,
    corsOrigins: e.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    trustProxy: e.TRUST_PROXY,
    logLevel: e.LOG_LEVEL,
    graphql: {
      introspection: e.GRAPHQL_INTROSPECTION ?? !isProduction,
      maxDepth: e.GRAPHQL_MAX_DEPTH,
    },
    rateLimitPerMinute: e.RATE_LIMIT_PER_MINUTE,
    login: {
      maxAttempts: e.LOGIN_MAX_ATTEMPTS,
      windowSeconds: e.LOGIN_WINDOW_SECONDS,
      maxPerIp: e.AUTH_MAX_PER_IP,
    },
    doctorApprovalRequired: e.DOCTOR_APPROVAL_REQUIRED,
    staticDir: e.STATIC_DIR,
  };
}
