import { Types } from 'mongoose';
import { z } from 'zod';
import { badInput } from './errors.js';

export const pageArgsSchema = z.object({
  first: z.number().int().min(1).max(100).default(20),
  after: z.string().max(200).nullish(),
});
export type PageArgs = z.infer<typeof pageArgsSchema>;

export interface Page<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}

function encode(parts: unknown[]): string {
  return Buffer.from(JSON.stringify(parts)).toString('base64url');
}

function decode(cursor: string): unknown[] {
  try {
    const parts: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parts)) return parts;
  } catch {
    // fall through to the error below
  }
  throw badInput('after: invalid cursor');
}

function isObjectIdString(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{24}$/i.test(value);
}

/** Keyset cursor over documents ordered by (startsAt, _id), soonest first unless `newestFirst`. */
export const timeCursor = {
  encode: (doc: { startsAt: Date; _id: Types.ObjectId }) =>
    encode([doc.startsAt.getTime(), doc._id.toHexString()]),
  filter(cursor: string | null | undefined, newestFirst = false): Record<string, unknown> {
    if (!cursor) return {};
    const [time, id] = decode(cursor);
    if (typeof time !== 'number' || !isObjectIdString(id)) throw badInput('after: invalid cursor');
    const startsAt = new Date(time);
    const _id = new Types.ObjectId(id);
    const beyond = newestFirst ? '$lt' : '$gt';
    return { $or: [{ startsAt: { [beyond]: startsAt } }, { startsAt, _id: { [beyond]: _id } }] };
  },
  sort: { startsAt: 1, _id: 1 } as const,
  sortNewestFirst: { startsAt: -1, _id: -1 } as const,
};

/** Keyset cursor over documents ordered by _id ASC. */
export const idCursor = {
  encode: (doc: { _id: Types.ObjectId }) => encode([doc._id.toHexString()]),
  filter(cursor: string | null | undefined): Record<string, unknown> {
    if (!cursor) return {};
    const [id] = decode(cursor);
    if (!isObjectIdString(id)) throw badInput('after: invalid cursor');
    return { _id: { $gt: new Types.ObjectId(id) } };
  },
  sort: { _id: 1 } as const,
};

/** `docs` must be fetched with limit `first + 1` so we can tell whether another page exists. */
export function toPage<T>(docs: T[], first: number, encodeCursor: (doc: T) => string): Page<T> {
  const hasNextPage = docs.length > first;
  const nodes = hasNextPage ? docs.slice(0, first) : docs;
  const last = nodes.at(-1);
  return { nodes, pageInfo: { hasNextPage, endCursor: last ? encodeCursor(last) : null } };
}
