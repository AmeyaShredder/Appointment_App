import DataLoader from 'dataloader';
import { Types } from 'mongoose';
import {
  DoctorModel,
  SlotModel,
  UserModel,
  type DoctorDocument,
  type SlotDocument,
  type UserDocument,
} from '../models/index.js';

/**
 * Batches every `load(id)` made while resolving one request into a single
 * `$in` query, so listing 20 appointments costs 3 extra queries, not 60.
 */
function byId<T extends { _id: Types.ObjectId }>(
  find: (ids: Types.ObjectId[]) => Promise<T[]>,
): DataLoader<string, T | null> {
  return new DataLoader<string, T | null>(async (ids) => {
    const docs = await find(ids.map((id) => new Types.ObjectId(id)));
    const byKey = new Map(docs.map((doc) => [doc._id.toHexString(), doc]));
    return ids.map((id) => byKey.get(id) ?? null);
  });
}

export function createLoaders() {
  return {
    users: byId<UserDocument>((ids) => UserModel.find({ _id: { $in: ids } })),
    doctors: byId<DoctorDocument>((ids) => DoctorModel.find({ _id: { $in: ids } })),
    slots: byId<SlotDocument>((ids) => SlotModel.find({ _id: { $in: ids } })),
  };
}

export type Loaders = ReturnType<typeof createLoaders>;

/** Loads a document that must exist (a broken reference is a server-side bug). */
export async function loadRequired<T>(
  loader: DataLoader<string, T | null>,
  id: Types.ObjectId,
  what: string,
): Promise<T> {
  const doc = await loader.load(id.toHexString());
  if (!doc) throw new Error(`Dangling reference: ${what} ${id.toHexString()} does not exist`);
  return doc;
}
