import { z } from 'zod';
import { forbidden } from '../lib/errors.js';
import { idCursor, pageArgsSchema, toPage, type Page } from '../lib/pagination.js';
import { parseInput, toObjectId } from '../lib/validation.js';
import {
  caseInsensitive,
  DoctorModel,
  type DoctorDocument,
  type UserDocument,
} from '../models/index.js';

const listSchema = pageArgsSchema.extend({
  specialization: z.string().trim().min(1).max(100).nullish(),
});

export class DoctorService {
  async list(args: unknown): Promise<Page<DoctorDocument>> {
    const { first, after, specialization } = parseInput(listSchema, args);
    const docs = await DoctorModel.find({
      approved: true,
      ...(specialization ? { specialization } : {}),
      ...idCursor.filter(after),
    })
      .collation(caseInsensitive)
      .sort(idCursor.sort)
      .limit(first + 1);
    return toPage(docs, first, idCursor.encode);
  }

  async getById(id: string): Promise<DoctorDocument | null> {
    return DoctorModel.findOne({ _id: toObjectId(id), approved: true });
  }

  /** Specializations that at least one listed doctor has, A to Z. */
  async specializations(): Promise<string[]> {
    const values = await DoctorModel.distinct('specialization', { approved: true });
    // "cardiology" and "Cardiology" are the same choice, as in `list`.
    const unique = new Map(values.map((value) => [value.toLowerCase(), value]));
    return [...unique.values()].sort((a, b) => a.localeCompare(b));
  }

  /** The doctor profile of a signed-in DOCTOR user. */
  async profileOf(user: UserDocument): Promise<DoctorDocument> {
    const doctor = await DoctorModel.findOne({ userId: user._id });
    if (!doctor) throw forbidden('Only doctors can do this');
    return doctor;
  }
}
