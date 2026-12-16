/**
 * Creates/updates every index defined on the models and drops ones that no
 * longer exist. Run as a deploy step when MONGO_AUTO_INDEX=false.
 */
import mongoose from 'mongoose';
import { loadConfig } from '../config.js';
import { connectDatabase, disconnectDatabase } from '../db.js';
import { createLogger } from '../logger.js';
import '../models/index.js';

const config = loadConfig();
const logger = createLogger(config);

try {
  await connectDatabase({ ...config, mongoAutoIndex: false }, logger);
  for (const model of Object.values(mongoose.models)) {
    const dropped = await model.syncIndexes();
    logger.info({ model: model.modelName, dropped }, 'Indexes in sync');
  }
} catch (error) {
  logger.error({ err: error }, 'Index sync failed');
  process.exitCode = 1;
} finally {
  await disconnectDatabase();
}
