import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { ApolloServer, type ApolloServerPlugin } from '@apollo/server';
import { unwrapResolverError } from '@apollo/server/errors';
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { expressMiddleware } from '@as-integrations/express5';
import cors from 'cors';
import express, { type ErrorRequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Config } from './config.js';
import { isDatabaseReady } from './db.js';
import { buildContext, type GraphQLContext } from './graphql/context.js';
import { DEFAULT_LIMITS, MAX_QUERY_TOKENS, queryLimits } from './graphql/queryLimits.js';
import { resolvers } from './graphql/resolvers.js';
import { typeDefs } from './graphql/schema.js';
import type { Logger } from './logger.js';
import { createServices } from './services/index.js';
import { serveWebClient } from './static.js';

export interface App {
  app: express.Express;
  httpServer: http.Server;
  apollo: ApolloServer<GraphQLContext>;
}

export async function createApp(config: Config, logger: Logger): Promise<App> {
  const app = express();
  const httpServer = http.createServer(app);
  const services = createServices(config);

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);

  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id = typeof incoming === 'string' && incoming.length <= 128 ? incoming : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      autoLogging: {
        ignore: (req) => /^\/(healthz|readyz|assets\/.*)$/.test(req.url ?? ''),
      },
    }),
  );

  // The Apollo Sandbox page used in development loads scripts from Apollo's
  // CDN, so the strict default CSP only applies in production.
  app.use(
    helmet({
      contentSecurityPolicy: config.isProduction && {
        directives: {
          styleSrc: ["'self'"],
          fontSrc: ["'self'"],
          // Everything is same-origin, and the host terminates HTTPS. Leaving
          // this on breaks running the production image on plain localhost.
          upgradeInsecureRequests: null,
        },
      },
    }),
  );

  /** Liveness: the process is up. */
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok' });
  });
  /** Readiness: the process can serve traffic (database reachable). */
  app.get('/readyz', (_req, res) => {
    const ready = isDatabaseReady();
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'unavailable' });
  });

  const apollo = new ApolloServer<GraphQLContext>({
    typeDefs,
    resolvers,
    introspection: config.graphql.introspection,
    // server.ts owns shutdown. In production Apollo would also handle SIGTERM by
    // calling stop(), and a second stop() waits for ever.
    stopOnTerminationSignals: false,
    includeStacktraceInErrorResponses: !config.isProduction,
    parseOptions: { maxTokens: MAX_QUERY_TOKENS },
    validationRules: [queryLimits({ ...DEFAULT_LIMITS, maxDepth: config.graphql.maxDepth })],
    plugins: [
      ApolloServerPluginDrainHttpServer({ httpServer }),
      ...(config.isProduction ? [ApolloServerPluginLandingPageDisabled()] : []),
      operationLogger(logger),
    ],
    formatError: (formatted, error) => {
      // AppErrors and Apollo's own parse/validation/input errors all carry a
      // specific code and are safe to return. Anything else (a bug, a driver
      // error) gets INTERNAL_SERVER_ERROR from Apollo and is masked here.
      // The code is checked rather than `instanceof GraphQLError`, which breaks
      // when two copies of `graphql` are loaded.
      const code = formatted.extensions?.code;
      if (typeof code === 'string' && code !== 'INTERNAL_SERVER_ERROR') return formatted;
      const original = unwrapResolverError(error);
      logger.error({ err: original, path: formatted.path }, 'Unhandled error in resolver');
      return {
        message: config.isProduction ? 'Internal server error' : formatted.message,
        extensions: { code: 'INTERNAL_SERVER_ERROR' },
        ...(formatted.path ? { path: formatted.path } : {}),
        ...(formatted.locations ? { locations: formatted.locations } : {}),
      };
    },
  });
  await apollo.start();

  app.use(
    '/graphql',
    cors({ origin: config.corsOrigins.length > 0 ? config.corsOrigins : false, maxAge: 600 }),
    rateLimit({
      windowMs: 60_000,
      limit: config.rateLimitPerMinute,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      message: {
        errors: [{ message: 'Too many requests', extensions: { code: 'TOO_MANY_REQUESTS' } }],
      },
    }),
    express.json({ limit: '100kb' }),
    expressMiddleware(apollo, { context: ({ req }) => buildContext(req, services) }),
  );

  if (config.staticDir) serveWebClient(app, config.staticDir);

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const errorHandler: ErrorRequestHandler = (err: unknown, req, res, _next) => {
    const status =
      typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 500;
    if (status >= 500) req.log.error({ err }, 'Unhandled request error');
    res.status(status).json({ error: status >= 500 ? 'Internal server error' : 'Bad request' });
  };
  app.use(errorHandler);

  return { app, httpServer, apollo };
}

/** Logs each GraphQL operation's name and outcome, but never its variables. */
function operationLogger(logger: Logger): ApolloServerPlugin<GraphQLContext> {
  return {
    requestDidStart() {
      const started = performance.now();
      return Promise.resolve({
        willSendResponse({ request, errors, contextValue }) {
          logger.info(
            {
              operation: request.operationName ?? 'anonymous',
              // The address rate limits apply to; use it to check TRUST_PROXY is right.
              clientIp: contextValue.clientIp,
              durationMs: Math.round(performance.now() - started),
              errorCodes: errors?.map((e) => e.extensions.code ?? 'UNKNOWN') ?? [],
            },
            'graphql operation',
          );
          return Promise.resolve();
        },
      });
    },
  };
}
