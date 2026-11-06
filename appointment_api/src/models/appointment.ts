import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';
import { ROLES, type Role } from './user.js';

export const APPOINTMENT_STATUSES = ['BOOKED', 'CANCELLED'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

const appointmentSchema = new Schema(
  {
    patientId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
    slotId: { type: Schema.Types.ObjectId, ref: 'Slot', required: true },
    // Copied from the slot so appointments can be sorted, filtered and
    // overlap-checked without a join.
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: APPOINTMENT_STATUSES, required: true, default: 'BOOKED' },
    cancelledAt: { type: Date },
    cancelledBy: { type: String, enum: ROLES },
    cancellationReason: { type: String, trim: true, maxlength: 500 },
  },
  { timestamps: true },
);

// Last line of defence against double booking: at most one live appointment per slot.
appointmentSchema.index(
  { slotId: 1 },
  { unique: true, partialFilterExpression: { status: 'BOOKED' } },
);
appointmentSchema.index({ patientId: 1, startsAt: 1, _id: 1 });
appointmentSchema.index({ doctorId: 1, startsAt: 1, _id: 1 });

export type Appointment = InferSchemaType<typeof appointmentSchema> & {
  status: AppointmentStatus;
  cancelledBy?: Role | null;
};
export type AppointmentDocument = HydratedDocument<Appointment>;
export const AppointmentModel = model<Appointment>('Appointment', appointmentSchema);
