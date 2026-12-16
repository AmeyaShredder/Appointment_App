import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const SLOT_STATUSES = ['AVAILABLE', 'BOOKED', 'WITHDRAWN'] as const;
export type SlotStatus = (typeof SLOT_STATUSES)[number];

const slotSchema = new Schema(
  {
    doctorId: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, required: true },
    status: { type: String, enum: SLOT_STATUSES, required: true, default: 'AVAILABLE' },
  },
  { timestamps: true },
);

// A doctor's own schedule, and the overlap check when creating a slot.
slotSchema.index({ doctorId: 1, startsAt: 1, _id: 1 });
// One doctor's available slots: equality on both fields, then time order.
slotSchema.index({ doctorId: 1, status: 1, startsAt: 1, _id: 1 });
// Browsing available slots across all doctors.
slotSchema.index({ status: 1, startsAt: 1, _id: 1 });

export type Slot = InferSchemaType<typeof slotSchema> & { status: SlotStatus };
export type SlotDocument = HydratedDocument<Slot>;
export const SlotModel = model<Slot>('Slot', slotSchema);
