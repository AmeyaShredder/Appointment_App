import { z } from 'zod';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { pageArgsSchema, timeCursor, toPage, type Page } from '../lib/pagination.js';
import { inTransaction } from '../lib/transaction.js';
import { parseInput, toObjectId } from '../lib/validation.js';
import {
  DoctorModel,
  SLOT_STATUSES,
  SlotModel,
  type DoctorDocument,
  type SlotDocument,
} from '../models/index.js';

const MINUTE = 60_000;
const MIN_DURATION = 10 * MINUTE;
const MAX_DURATION = 8 * 60 * MINUTE;
const BOOKING_HORIZON = 366 * 24 * 60 * MINUTE;

const createSchema = z
  .object({ startsAt: z.date(), endsAt: z.date() })
  .superRefine(({ startsAt, endsAt }, ctx) => {
    const now = Date.now();
    if (startsAt.getTime() <= now) {
      ctx.addIssue({ code: 'custom', path: ['startsAt'], message: 'must be in the future' });
    } else if (startsAt.getTime() > now + BOOKING_HORIZON) {
      ctx.addIssue({ code: 'custom', path: ['startsAt'], message: 'must be within the next year' });
    }
    const duration = endsAt.getTime() - startsAt.getTime();
    if (duration <= 0) {
      ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'must be after startsAt' });
    } else if (duration < MIN_DURATION || duration > MAX_DURATION) {
      ctx.addIssue({
        code: 'custom',
        path: ['endsAt'],
        message: 'slot length must be between 10 minutes and 8 hours',
      });
    }
  });

const rangeSchema = pageArgsSchema.extend({
  from: z.date().nullish(),
  to: z.date().nullish(),
});

const availableSchema = rangeSchema.extend({ doctorId: z.string().nullish() });
const mineSchema = rangeSchema.extend({ status: z.enum(SLOT_STATUSES).nullish() });

function timeRange(from?: Date | null, to?: Date | null): Record<string, Date> {
  return { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
}

export class SlotService {
  async create(doctor: DoctorDocument, input: unknown): Promise<SlotDocument> {
    if (!doctor.approved) throw forbidden('Your doctor account is waiting for approval');
    const { startsAt, endsAt } = parseInput(createSchema, input);

    return inTransaction(async (session) => {
      // Touch the doctor document first: concurrent transactions creating
      // slots for the same doctor now write-conflict instead of both passing
      // the overlap check below.
      await DoctorModel.updateOne(
        { _id: doctor._id },
        { $inc: { scheduleVersion: 1 } },
        { session },
      );

      const overlapping = await SlotModel.exists({
        doctorId: doctor._id,
        status: { $ne: 'WITHDRAWN' },
        startsAt: { $lt: endsAt },
        endsAt: { $gt: startsAt },
      }).session(session);
      if (overlapping) throw conflict('This slot overlaps one of your existing slots');

      const [slot] = await SlotModel.create([{ doctorId: doctor._id, startsAt, endsAt }], {
        session,
      });
      if (!slot) throw new Error('Slot insert returned nothing');
      return slot;
    });
  }

  /** Takes an unbooked slot off the schedule. Booked slots must be cancelled via the appointment. */
  async withdraw(doctor: DoctorDocument, slotId: string): Promise<SlotDocument> {
    const id = toObjectId(slotId);
    const slot = await SlotModel.findOneAndUpdate(
      { _id: id, doctorId: doctor._id, status: 'AVAILABLE' },
      { $set: { status: 'WITHDRAWN' } },
      { returnDocument: 'after' },
    );
    if (slot) return slot;

    const existing = await SlotModel.findById(id);
    if (!existing?.doctorId.equals(doctor._id)) throw notFound('Slot');
    if (existing.status === 'BOOKED') {
      throw conflict('This slot is booked. Cancel the appointment instead.');
    }
    throw conflict('This slot is already withdrawn');
  }

  /** Future slots that can be booked, optionally for one doctor and/or a time window. */
  async listAvailable(args: unknown): Promise<Page<SlotDocument>> {
    const { first, after, doctorId, from, to } = parseInput(availableSchema, args);
    const now = new Date();
    const earliest = from && from > now ? from : now;

    const docs = await SlotModel.find({
      status: 'AVAILABLE',
      startsAt: timeRange(earliest, to),
      ...(doctorId ? { doctorId: toObjectId(doctorId, 'doctorId') } : {}),
      ...timeCursor.filter(after),
    })
      .sort(timeCursor.sort)
      .limit(first + 1);
    return toPage(docs, first, timeCursor.encode);
  }

  /** A doctor's own schedule, in any status. */
  async listForDoctor(doctor: DoctorDocument, args: unknown): Promise<Page<SlotDocument>> {
    const { first, after, from, to, status } = parseInput(mineSchema, args);
    const range = timeRange(from, to);

    const docs = await SlotModel.find({
      doctorId: doctor._id,
      ...(Object.keys(range).length ? { startsAt: range } : {}),
      ...(status ? { status } : {}),
      ...timeCursor.filter(after),
    })
      .sort(timeCursor.sort)
      .limit(first + 1);
    return toPage(docs, first, timeCursor.encode);
  }
}
