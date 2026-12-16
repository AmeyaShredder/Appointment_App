export const typeDefs = /* GraphQL */ `
  "An ISO 8601 date-time string, e.g. 2026-12-01T09:30:00.000Z"
  scalar DateTime

  enum Role {
    "A patient"
    USER
    DOCTOR
  }

  enum SlotStatus {
    AVAILABLE
    BOOKED
    "Taken off the schedule by the doctor"
    WITHDRAWN
  }

  enum AppointmentStatus {
    BOOKED
    CANCELLED
  }

  type PageInfo {
    hasNextPage: Boolean!
    "Pass as \`after\` to fetch the next page"
    endCursor: String
  }

  """
  A registered account. Only reachable as yourself (\`me\`) or as the patient on
  an appointment you are part of, so contact details are never public.
  """
  type User {
    id: ID!
    email: String!
    name: String!
    phone: String!
    role: Role!
    createdAt: DateTime!
  }

  "Public doctor profile. Contains no contact details."
  type Doctor {
    id: ID!
    name: String!
    specialization: String!
    experienceYears: Int!
  }

  "A doctor's own view of their profile"
  type DoctorProfile {
    doctor: Doctor!
    "Until approved, you are not listed and can't create slots"
    approved: Boolean!
  }

  type Slot {
    id: ID!
    doctor: Doctor!
    startsAt: DateTime!
    endsAt: DateTime!
    status: SlotStatus!
  }

  type Appointment {
    id: ID!
    patient: User!
    doctor: Doctor!
    slot: Slot!
    startsAt: DateTime!
    endsAt: DateTime!
    status: AppointmentStatus!
    createdAt: DateTime!
    cancelledAt: DateTime
    cancelledBy: Role
    cancellationReason: String
  }

  type DoctorConnection {
    nodes: [Doctor!]!
    pageInfo: PageInfo!
  }

  type SlotConnection {
    nodes: [Slot!]!
    pageInfo: PageInfo!
  }

  type AppointmentConnection {
    nodes: [Appointment!]!
    pageInfo: PageInfo!
  }

  type AuthPayload {
    "Send as \`Authorization: Bearer <token>\`"
    token: String!
    expiresAt: DateTime!
    user: User!
  }

  input DoctorProfileInput {
    specialization: String!
    experienceYears: Int!
  }

  input SignupInput {
    email: String!
    "8 or more characters"
    password: String!
    name: String!
    "International format, e.g. +919876543210"
    phone: String!
    role: Role!
    "Required when role is DOCTOR, not allowed otherwise"
    doctorProfile: DoctorProfileInput
  }

  input LoginInput {
    email: String!
    password: String!
  }

  input CreateSlotInput {
    startsAt: DateTime!
    "10 minutes to 8 hours after startsAt"
    endsAt: DateTime!
  }

  type Query {
    "The signed-in user, or null when no token is sent"
    me: User
    doctors(specialization: String, first: Int = 20, after: String): DoctorConnection!
    doctor(id: ID!): Doctor
    "Specializations of the listed doctors, A to Z"
    specializations: [String!]!
    "DOCTOR only"
    myDoctorProfile: DoctorProfile!
    "Bookable slots in the future, soonest first"
    availableSlots(
      doctorId: ID
      from: DateTime
      to: DateTime
      first: Int = 20
      after: String
    ): SlotConnection!
    "DOCTOR only: your own schedule"
    mySlots(
      status: SlotStatus
      from: DateTime
      to: DateTime
      first: Int = 20
      after: String
    ): SlotConnection!
    "Patients get the appointments they booked; doctors get the ones booked with them"
    myAppointments(
      status: AppointmentStatus
      from: DateTime
      to: DateTime
      newestFirst: Boolean = false
      first: Int = 20
      after: String
    ): AppointmentConnection!
  }

  type Mutation {
    signup(input: SignupInput!): AuthPayload!
    login(input: LoginInput!): AuthPayload!
    "Revokes every token issued to you, on all devices"
    logoutEverywhere: Boolean!
    "DOCTOR only"
    createSlot(input: CreateSlotInput!): Slot!
    "DOCTOR only: remove an unbooked slot from your schedule"
    withdrawSlot(id: ID!): Slot!
    "USER only"
    bookAppointment(slotId: ID!): Appointment!
    "The patient or the doctor on the appointment; only before it starts"
    cancelAppointment(id: ID!, reason: String): Appointment!
  }
`;
