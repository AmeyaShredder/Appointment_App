import { Types } from 'mongoose';
import type { z } from 'zod';
import { badInput, fromZodError } from './errors.js';

export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const result = schema.safeParse(input);
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

export function toObjectId(id: string, field = 'id'): Types.ObjectId {
  if (!/^[0-9a-f]{24}$/i.test(id)) throw badInput(`${field} is not a valid id`);
  return new Types.ObjectId(id);
}
