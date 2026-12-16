import { Schema, model, type HydratedDocument, type InferSchemaType } from 'mongoose';

export const ROLES = ['USER', 'DOCTOR'] as const;
export type Role = (typeof ROLES)[number];

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    // Never returned by queries unless explicitly selected with `+passwordHash`.
    passwordHash: { type: String, required: true, select: false },
    name: { type: String, required: true, trim: true, maxlength: 100 },
    phone: { type: String, required: true, trim: true },
    role: { type: String, enum: ROLES, required: true },
    // Embedded in every JWT; bumping it revokes all of the user's tokens.
    tokenVersion: { type: Number, required: true, default: 0 },
    // Written inside every booking transaction so two concurrent bookings by
    // the same patient conflict and are serialised by MongoDB.
    lastBookedAt: { type: Date },
  },
  { timestamps: true },
);

// Signing in loads the hash; make sure serialising that document can't expose it.
userSchema.set('toJSON', {
  transform: (_doc, ret) => {
    Reflect.deleteProperty(ret, 'passwordHash');
    return ret;
  },
});

export type User = InferSchemaType<typeof userSchema> & { role: Role };
export type UserDocument = HydratedDocument<User>;
export const UserModel = model<User>('User', userSchema);
