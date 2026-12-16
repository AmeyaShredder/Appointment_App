import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

/** Case-insensitive comparison, used for the specialization filter and its index. */
export const caseInsensitive = { locale: 'en', strength: 2 } as const;

const doctorSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    specialization: { type: String, required: true, trim: true, maxlength: 100 },
    experienceYears: { type: Number, required: true, min: 0, max: 80 },
    // Unapproved doctors are not listed and can't publish slots.
    approved: { type: Boolean, required: true, default: false },
    // Incremented inside every slot-creation transaction so two concurrent
    // overlapping slots for the same doctor conflict and are serialised.
    scheduleVersion: { type: Number, required: true, default: 0 },
  },
  { timestamps: true },
);

doctorSchema.index({ approved: 1, specialization: 1, _id: 1 }, { collation: caseInsensitive });

export type Doctor = InferSchemaType<typeof doctorSchema>;
export type DoctorDocument = HydratedDocument<Doctor>;
export const DoctorModel = model<Doctor>('Doctor', doctorSchema);
