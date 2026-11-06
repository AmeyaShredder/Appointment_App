import mongoose from 'mongoose';
import { RateLimiterMemory } from 'rate-limiter-flexible';
import { z } from 'zod';
import type { Config } from '../config.js';
import { AppError, conflict, isDuplicateKeyError, unauthenticated } from '../lib/errors.js';
import type { PasswordHasher } from '../lib/password.js';
import type { TokenService } from '../lib/tokens.js';
import { parseInput } from '../lib/validation.js';
import { DoctorModel, ROLES, UserModel, type UserDocument } from '../models/index.js';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('must be a valid email address'));

const passwordSchema = z
  .string()
  .min(8, 'must be at least 8 characters')
  // bcrypt silently ignores everything after 72 bytes.
  .refine((value) => Buffer.byteLength(value, 'utf8') <= 72, 'must be at most 72 bytes');

export const signupSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    name: z.string().trim().min(1, 'is required').max(100),
    phone: z
      .string()
      .trim()
      .regex(
        /^\+?[1-9]\d{7,14}$/,
        'must be a phone number in international format, e.g. +919876543210',
      ),
    role: z.enum(ROLES),
    doctorProfile: z
      .object({
        specialization: z.string().trim().min(2).max(100),
        experienceYears: z.number().int().min(0).max(80),
      })
      .nullish(),
  })
  .superRefine((value, ctx) => {
    if (value.role === 'DOCTOR' && !value.doctorProfile) {
      ctx.addIssue({ code: 'custom', path: ['doctorProfile'], message: 'is required for doctors' });
    }
    if (value.role === 'USER' && value.doctorProfile) {
      ctx.addIssue({
        code: 'custom',
        path: ['doctorProfile'],
        message: 'is only allowed for doctors',
      });
    }
  });

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'is required').max(200),
});

export interface AuthResult {
  token: string;
  expiresAt: Date;
  user: UserDocument;
}

export class AuthService {
  private readonly loginLimiter: RateLimiterMemory;

  constructor(
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenService,
    private readonly loginOptions: Config['login'],
  ) {
    // In-memory, so limits are per instance. Swap for RateLimiterRedis when
    // running more than one replica.
    this.loginLimiter = new RateLimiterMemory({
      points: loginOptions.maxAttempts,
      duration: loginOptions.windowSeconds,
    });
  }

  async signup(input: unknown): Promise<AuthResult> {
    const data = parseInput(signupSchema, input);
    const passwordHash = await this.hasher.hash(data.password);

    try {
      const user = await mongoose.connection.transaction(async (session) => {
        const [created] = await UserModel.create(
          [
            {
              email: data.email,
              passwordHash,
              name: data.name,
              phone: data.phone,
              role: data.role,
            },
          ],
          { session },
        );
        if (!created) throw new Error('User insert returned nothing');
        if (data.role === 'DOCTOR' && data.doctorProfile) {
          await DoctorModel.create([{ userId: created._id, ...data.doctorProfile }], { session });
        }
        return created;
      });
      return this.issue(user);
    } catch (error) {
      if (isDuplicateKeyError(error)) throw conflict('An account with this email already exists');
      throw error;
    }
  }

  async login(input: unknown, clientIp: string): Promise<AuthResult> {
    const { email, password } = parseInput(loginSchema, input);
    const key = `${clientIp}|${email}`;

    const attempts = await this.loginLimiter.get(key);
    if (attempts && attempts.consumedPoints >= this.loginOptions.maxAttempts) {
      throw new AppError(
        'TOO_MANY_REQUESTS',
        'Too many failed sign-in attempts. Try again later.',
        {
          retryAfterSeconds: Math.ceil(attempts.msBeforeNext / 1000),
        },
      );
    }

    const user = await UserModel.findOne({ email }).select('+passwordHash');
    const valid = await this.hasher.verify(password, user?.passwordHash);
    if (!user || !valid) {
      // consume() rejects once the limit is hit; the next call reports it.
      await this.loginLimiter.consume(key).catch(() => undefined);
      throw unauthenticated('Invalid email or password');
    }

    await this.loginLimiter.delete(key);
    return this.issue(user);
  }

  /** Revokes every token issued to this user so far. */
  async logoutEverywhere(user: UserDocument): Promise<void> {
    await UserModel.updateOne({ _id: user._id }, { $inc: { tokenVersion: 1 } });
  }

  /** Returns the user a bearer token belongs to, or null if it is invalid or revoked. */
  async userFromToken(token: string): Promise<UserDocument | null> {
    const claims = this.tokens.verify(token);
    if (!claims || !/^[0-9a-f]{24}$/i.test(claims.userId)) return null;
    const user = await UserModel.findById(claims.userId);
    if (!user || user.tokenVersion !== claims.tokenVersion) return null;
    return user;
  }

  private issue(user: UserDocument): AuthResult {
    const { token, expiresAt } = this.tokens.issue(user._id.toHexString(), user.tokenVersion);
    return { token, expiresAt, user };
  }
}
