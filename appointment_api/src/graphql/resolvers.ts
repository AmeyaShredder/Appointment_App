import { DateTimeResolver } from 'graphql-scalars';
import type {
  AppointmentDocument,
  DoctorDocument,
  SlotDocument,
  UserDocument,
} from '../models/index.js';
import type { AuthResult } from '../services/authService.js';
import { requireRole, requireUser, type GraphQLContext } from './context.js';
import { loadRequired } from './loaders.js';

type Args = Record<string, unknown>;

export const resolvers = {
  DateTime: DateTimeResolver,

  Query: {
    me: (_: unknown, __: Args, ctx: GraphQLContext) =>
      ctx.invalidToken ? requireUser(ctx) : ctx.user,

    doctors: (_: unknown, args: Args, ctx: GraphQLContext) => ctx.services.doctors.list(args),

    doctor: (_: unknown, args: { id: string }, ctx: GraphQLContext) =>
      ctx.services.doctors.getById(args.id),

    specializations: (_: unknown, __: Args, ctx: GraphQLContext) =>
      ctx.services.doctors.specializations(),

    myDoctorProfile: async (_: unknown, __: Args, ctx: GraphQLContext) => {
      const doctor = await ctx.services.doctors.profileOf(requireRole(ctx, 'DOCTOR'));
      return { doctor, approved: doctor.approved };
    },

    availableSlots: (_: unknown, args: Args, ctx: GraphQLContext) =>
      ctx.services.slots.listAvailable(args),

    mySlots: async (_: unknown, args: Args, ctx: GraphQLContext) => {
      const doctor = await ctx.services.doctors.profileOf(requireRole(ctx, 'DOCTOR'));
      return ctx.services.slots.listForDoctor(doctor, args);
    },

    myAppointments: (_: unknown, args: Args, ctx: GraphQLContext) =>
      ctx.services.appointments.listFor(requireUser(ctx), args),
  },

  Mutation: {
    signup: (_: unknown, args: { input: unknown }, ctx: GraphQLContext): Promise<AuthResult> =>
      ctx.services.auth.signup(args.input, ctx.clientIp),

    login: (_: unknown, args: { input: unknown }, ctx: GraphQLContext): Promise<AuthResult> =>
      ctx.services.auth.login(args.input, ctx.clientIp),

    logoutEverywhere: async (_: unknown, __: Args, ctx: GraphQLContext) => {
      await ctx.services.auth.logoutEverywhere(requireUser(ctx));
      return true;
    },

    createSlot: async (_: unknown, args: { input: unknown }, ctx: GraphQLContext) => {
      const doctor = await ctx.services.doctors.profileOf(requireRole(ctx, 'DOCTOR'));
      return ctx.services.slots.create(doctor, args.input);
    },

    withdrawSlot: async (_: unknown, args: { id: string }, ctx: GraphQLContext) => {
      const doctor = await ctx.services.doctors.profileOf(requireRole(ctx, 'DOCTOR'));
      return ctx.services.slots.withdraw(doctor, args.id);
    },

    bookAppointment: (_: unknown, args: { slotId: string }, ctx: GraphQLContext) =>
      ctx.services.appointments.book(requireRole(ctx, 'USER'), args.slotId),

    cancelAppointment: (
      _: unknown,
      args: { id: string; reason?: string | null },
      ctx: GraphQLContext,
    ) => ctx.services.appointments.cancel(requireUser(ctx), args.id, args.reason),
  },

  Doctor: {
    name: async (doctor: DoctorDocument, _: Args, ctx: GraphQLContext) =>
      (await loadRequired<UserDocument>(ctx.loaders.users, doctor.userId, 'user')).name,
  },

  Slot: {
    doctor: (slot: SlotDocument, _: Args, ctx: GraphQLContext) =>
      loadRequired(ctx.loaders.doctors, slot.doctorId, 'doctor'),
  },

  Appointment: {
    patient: (appointment: AppointmentDocument, _: Args, ctx: GraphQLContext) =>
      loadRequired(ctx.loaders.users, appointment.patientId, 'user'),
    doctor: (appointment: AppointmentDocument, _: Args, ctx: GraphQLContext) =>
      loadRequired(ctx.loaders.doctors, appointment.doctorId, 'doctor'),
    slot: (appointment: AppointmentDocument, _: Args, ctx: GraphQLContext) =>
      loadRequired(ctx.loaders.slots, appointment.slotId, 'slot'),
  },
};
