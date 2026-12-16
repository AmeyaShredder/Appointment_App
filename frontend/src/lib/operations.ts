import { gql } from './api';
import type { NewSlot } from './time';

export type Role = 'USER' | 'DOCTOR';

export interface Doctor {
  id: string;
  name: string;
  specialization: string;
  experienceYears: number;
}
export interface Slot {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'AVAILABLE' | 'BOOKED' | 'WITHDRAWN';
}
export interface Appointment {
  id: string;
  startsAt: string;
  endsAt: string;
  status: 'BOOKED' | 'CANCELLED';
  cancelledBy: Role | null;
  cancellationReason: string | null;
  doctor: Doctor;
  patient: { id: string; name: string; email: string; phone: string };
}
export interface Page<T> {
  nodes: T[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
}
export interface AuthPayload {
  token: string;
  expiresAt: string;
  user: { id: string; name: string; role: Role };
}
export interface SignupInput {
  email: string;
  password: string;
  name: string;
  phone: string;
  role: Role;
  doctorProfile?: { specialization: string; experienceYears: number };
}

const DOCTOR = 'id name specialization experienceYears';
const PAGE_INFO = 'pageInfo { hasNextPage endCursor }';
const AUTH = 'token expiresAt user { id name role }';

export const signup = (input: SignupInput) =>
  gql<{ signup: AuthPayload }>(
    `mutation Signup($input: SignupInput!) { signup(input: $input) { ${AUTH} } }`,
    { input },
  ).then((d) => d.signup);

export const login = (input: { email: string; password: string }) =>
  gql<{ login: AuthPayload }>(
    `mutation Login($input: LoginInput!) { login(input: $input) { ${AUTH} } }`,
    { input },
  ).then((d) => d.login);

export const logoutEverywhere = () => gql(`mutation LogoutEverywhere { logoutEverywhere }`);

export const fetchMe = () =>
  gql<{ me: { name: string; email: string; phone: string; role: Role } | null }>(
    `query Me { me { name email phone role } }`,
  ).then((d) => d.me);

export const fetchSpecializations = () =>
  gql<{ specializations: string[] }>(`query Specializations { specializations }`).then(
    (d) => d.specializations,
  );

export const fetchDoctors = (specialization: string | null, after: string | null) =>
  gql<{ doctors: Page<Doctor> }>(
    `query Doctors($specialization: String, $after: String) {
      doctors(specialization: $specialization, after: $after) { nodes { ${DOCTOR} } ${PAGE_INFO} }
    }`,
    { specialization, after },
  ).then((d) => d.doctors);

export const fetchDoctor = (id: string) =>
  gql<{ doctor: Doctor | null }>(`query Doctor($id: ID!) { doctor(id: $id) { ${DOCTOR} } }`, {
    id,
  }).then((d) => d.doctor);

export const fetchAvailableSlots = (doctorId: string, after: string | null) =>
  gql<{ availableSlots: Page<Slot> }>(
    `query AvailableSlots($doctorId: ID, $after: String) {
      availableSlots(doctorId: $doctorId, first: 50, after: $after) {
        nodes { id startsAt endsAt status } ${PAGE_INFO}
      }
    }`,
    { doctorId, after },
  ).then((d) => d.availableSlots);

export const fetchMySlots = (from: string, after: string | null) =>
  gql<{ mySlots: Page<Slot> }>(
    `query MySlots($from: DateTime, $after: String) {
      mySlots(from: $from, first: 100, after: $after) {
        nodes { id startsAt endsAt status } ${PAGE_INFO}
      }
    }`,
    { from, after },
  ).then((d) => d.mySlots);

export const fetchMyProfile = () =>
  gql<{ myDoctorProfile: { approved: boolean; doctor: Doctor } }>(
    `query MyDoctorProfile { myDoctorProfile { approved doctor { ${DOCTOR} } } }`,
  ).then((d) => d.myDoctorProfile);

export const fetchAppointments = (
  range: { from?: string; to?: string; newestFirst?: boolean },
  after: string | null,
) =>
  gql<{ myAppointments: Page<Appointment> }>(
    `query MyAppointments($from: DateTime, $to: DateTime, $newestFirst: Boolean, $after: String) {
      myAppointments(from: $from, to: $to, newestFirst: $newestFirst, after: $after) {
        nodes {
          id startsAt endsAt status cancelledBy cancellationReason
          doctor { ${DOCTOR} }
          patient { id name email phone }
        }
        ${PAGE_INFO}
      }
    }`,
    { ...range, after },
  ).then((d) => d.myAppointments);

export const bookAppointment = (slotId: string) =>
  gql(`mutation Book($slotId: ID!) { bookAppointment(slotId: $slotId) { id } }`, { slotId });

export const cancelAppointment = (id: string, reason: string) =>
  gql(
    `mutation Cancel($id: ID!, $reason: String) { cancelAppointment(id: $id, reason: $reason) { id } }`,
    { id, reason: reason || null },
  );

export const createSlot = (input: NewSlot) =>
  gql(`mutation CreateSlot($input: CreateSlotInput!) { createSlot(input: $input) { id } }`, {
    input,
  });

export const withdrawSlot = (id: string) =>
  gql(`mutation WithdrawSlot($id: ID!) { withdrawSlot(id: $id) { id } }`, { id });
