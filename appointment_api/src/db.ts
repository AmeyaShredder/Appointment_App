import mongoose from 'mongoose';
import type { Config } from './config.js';
import type { Logger } from './logger.js';

export async function connectDatabase(
  config: Pick<Config, 'mongoUri' | 'mongoAutoIndex'>,
  logger: Logger,
  options: { dbName?: string } = {},
): Promise<typeof mongoose> {
  mongoose.set('strictQuery', true);

  const { connection } = mongoose;
  connection.on('disconnected', () => logger.warn('MongoDB disconnected'));
  connection.on('reconnected', () => logger.info('MongoDB reconnected'));
  connection.on('error', (err) => logger.error({ err }, 'MongoDB connection error'));

  await mongoose.connect(config.mongoUri, {
    serverSelectionTimeoutMS: 10_000,
    autoIndex: config.mongoAutoIndex,
    ...(options.dbName ? { dbName: options.dbName } : {}),
  });
  logger.info({ db: connection.name }, 'MongoDB connected');
  return mongoose;
}

/**
 * Waits until every model's indexes exist. Call before accepting traffic: the
 * unique indexes are what stop duplicate emails and double bookings.
 */
export async function ensureIndexes(): Promise<void> {
  await Promise.all(Object.values(mongoose.models).map((model) => model.init()));
}

export function isDatabaseReady(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

export async function disconnectDatabase(): Promise<void> {
  await mongoose.disconnect();
}
