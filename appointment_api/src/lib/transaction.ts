import mongoose, { type ClientSession } from 'mongoose';

/**
 * Runs `work` as one all-or-nothing transaction. The driver re-runs it when it
 * loses a write conflict, so it must not have side effects outside the database.
 *
 * - snapshot: every read sees the database as it was when the transaction began.
 * - majority: a commit is only acknowledged once most replicas have it, so a
 *   confirmed booking survives the primary failing.
 */
export function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  return mongoose.connection.transaction(work, {
    readConcern: { level: 'snapshot' },
    writeConcern: { w: 'majority' },
  });
}
