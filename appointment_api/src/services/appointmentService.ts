import { z } from 'zod';
import { conflict, isDuplicateKeyError, notFound } from '../lib/errors.js';
import { pageArgsSchema, timeCursor, toPage, type Page } from '../lib/pagination.js';
import { inTransaction } from '../lib/transaction.js';
import { parseInput, toObjectId } from '../lib/validation.js';
import {
  APPOINTMENT_STATUSES,
  AppointmentModel,
  DoctorModel,
  SlotModel,
  UserModel,
  type AppointmentDocument,
  type UserDocument,
} from '../models/index.js';

const listSchema = pageArgsSchema.extend({
  status: z.enum(APPOINTMENT_STATUSES).nullish(),
  from: z.date().nullish(),
  to: z.date().nullish(),
  newestFirst: z.boolean().nullish(),
});

const reasonSchema = z.string().trim().max(500).nullish();

export class AppointmentService {
  async book(patient: UserDocument, slotId: string): Promise<AppointmentDocument> {
    const id = toObjectId(slotId, 'slotId');

    try {
      return await inTransaction(async (session) => {
        const now = new Date();

        // Claim the slot atomically. If two patients race for the same slot,
        // MongoDB lets only one transaction win; the other is retried and
        // then sees the slot as BOOKED.
        const slot = await SlotModel.findOneAndUpdate(
          { _id: id, status: 'AVAILABLE', startsAt: { $gt: now } },
          { $set: { status: 'BOOKED' } },
          { returnDocument: 'after', session },
        );
        if (!slot) {
          const existing = await SlotModel.findById(id).session(session);
          if (!existing) throw notFound('Slot');
          if (existing.startsAt <= now) throw conflict('This slot has already started');
          throw conflict('This slot is no longer available');
        }

        // Serialise concurrent bookings by the same patient, then make sure
        // they are not double-booked at this time.
        await UserModel.updateOne(
          { _id: patient._id },
          { $set: { lastBookedAt: now } },
          { session },
        );
        const clash = await AppointmentModel.exists({
          patientId: patient._id,
          status: 'BOOKED',
          startsAt: { $lt: slot.endsAt },
          endsAt: { $gt: slot.startsAt },
        }).session(session);
        if (clash) throw conflict('You already have an appointment at this time');

        const [appointment] = await AppointmentModel.create(
          [
            {
              patientId: patient._id,
              doctorId: slot.doctorId,
              slotId: slot._id,
              startsAt: slot.startsAt,
              endsAt: slot.endsAt,
            },
          ],
          { session },
        );
        if (!appointment) throw new Error('Appointment insert returned nothing');
        return appointment;
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) throw conflict('This slot is no longer available');
      throw error;
    }
  }

  /**
   * Cancels an upcoming appointment. A patient cancelling frees the slot for
   * someone else; a doctor cancelling withdraws the slot.
   */
  async cancel(
    user: UserDocument,
    appointmentId: string,
    reason: unknown,
  ): Promise<AppointmentDocument> {
    const id = toObjectId(appointmentId);
    const cancellationReason = parseInput(reasonSchema, reason);

    const appointment = await AppointmentModel.findById(id);
    if (!appointment) throw notFound('Appointment');

    // Respond "not found" rather than "forbidden" so ids of other people's
    // appointments can't be probed.
    if (user.role === 'USER') {
      if (!appointment.patientId.equals(user._id)) throw notFound('Appointment');
    } else {
      const doctor = await DoctorModel.findOne({ userId: user._id });
      if (!doctor || !appointment.doctorId.equals(doctor._id)) throw notFound('Appointment');
    }

    if (appointment.status !== 'BOOKED') throw conflict('This appointment is already cancelled');
    if (appointment.startsAt <= new Date()) {
      throw conflict('Appointments that have already started cannot be cancelled');
    }

    return inTransaction(async (session) => {
      const now = new Date();
      const updated = await AppointmentModel.findOneAndUpdate(
        { _id: id, status: 'BOOKED', startsAt: { $gt: now } },
        {
          $set: {
            status: 'CANCELLED',
            cancelledAt: now,
            cancelledBy: user.role,
            ...(cancellationReason ? { cancellationReason } : {}),
          },
        },
        { returnDocument: 'after', session },
      );
      // It changed after the friendly checks above: cancelled by the other side, or started.
      if (!updated) throw conflict('This appointment can no longer be cancelled');

      await SlotModel.updateOne(
        { _id: updated.slotId, status: 'BOOKED' },
        { $set: { status: user.role === 'USER' ? 'AVAILABLE' : 'WITHDRAWN' } },
        { session },
      );
      return updated;
    });
  }

  /** Patients see the appointments they booked; doctors see the ones booked with them. */
  async listFor(user: UserDocument, args: unknown): Promise<Page<AppointmentDocument>> {
    const { first, after, status, from, to, newestFirst } = parseInput(listSchema, args);

    let owner: Record<string, unknown>;
    if (user.role === 'USER') {
      owner = { patientId: user._id };
    } else {
      const doctor = await DoctorModel.findOne({ userId: user._id });
      if (!doctor) return toPage<AppointmentDocument>([], first, timeCursor.encode);
      owner = { doctorId: doctor._id };
    }

    const range = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };
    const docs = await AppointmentModel.find({
      ...owner,
      ...(status ? { status } : {}),
      ...(Object.keys(range).length ? { startsAt: range } : {}),
      ...timeCursor.filter(after, newestFirst ?? false),
    })
      .sort(newestFirst ? timeCursor.sortNewestFirst : timeCursor.sort)
      .limit(first + 1);
    return toPage(docs, first, timeCursor.encode);
  }
}
