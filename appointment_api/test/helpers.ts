import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import { inject } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { connectDatabase } from '../src/db.js';
import { createLogger } from '../src/logger.js';

export interface GqlError {
  message: string;
  extensions?: { code?: string; details?: { field: string; message: string }[] };
}

export interface GqlResponse<T> {
  data?: T | null;
  errors?: GqlError[];
}

export interface TestApp {
  gql<T>(
    query: string,
    variables?: Record<string, unknown>,
    token?: string,
  ): Promise<GqlResponse<T>>;
  http: ReturnType<typeof request>;
  stop(): Promise<void>;
}

/** Boots the real app against a fresh, uniquely named database. */
export async function startTestApp(env: Record<string, string> = {}): Promise<TestApp> {
  const config = loadConfig({
    NODE_ENV: 'test',
    MONGODB_URI: inject('mongoUri'),
    JWT_SECRET: 'test-secret-that-is-long-enough-for-validation',
    BCRYPT_ROUNDS: '4',
    LOG_LEVEL: 'silent',
    RATE_LIMIT_PER_MINUTE: '10000',
    AUTH_MAX_PER_IP: '10000',
    DOCTOR_APPROVAL_REQUIRED: 'false',
    ...env,
  });
  const logger = createLogger(config);
  await connectDatabase(config, logger, { dbName: `test_${randomUUID().replaceAll('-', '')}` });

  const { httpServer, apollo } = await createApp(config, logger);
  // Create collections and indexes up front (the partial unique index matters for tests).
  for (const model of Object.values(mongoose.models)) {
    await model.createCollection();
    await model.init();
  }
  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const http = request(httpServer);

  return {
    http,
    async gql<T>(query: string, variables?: Record<string, unknown>, token?: string) {
      let req = http.post('/graphql').set('content-type', 'application/json');
      if (token) req = req.set('authorization', `Bearer ${token}`);
      const res = await req.send({ query, variables });
      return res.body as GqlResponse<T>;
    },
    async stop() {
      await apollo.stop();
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
}

export function errorCode(res: GqlResponse<unknown>): string | undefined {
  return res.errors?.[0]?.extensions?.code;
}

export function expectData<T>(res: GqlResponse<T>): T {
  if (res.errors?.length || !res.data) {
    throw new Error(`Expected data, got errors: ${JSON.stringify(res.errors)}`);
  }
  return res.data;
}

export const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);

let counter = 0;

export interface SignedUp {
  token: string;
  userId: string;
  email: string;
  password: string;
}

export async function signup(
  app: TestApp,
  role: 'USER' | 'DOCTOR',
  overrides: Record<string, unknown> = {},
): Promise<SignedUp> {
  counter += 1;
  const input = {
    email: `${role.toLowerCase()}${counter}-${Date.now()}@example.com`,
    password: 'correct-horse-battery',
    name: `${role === 'DOCTOR' ? 'Dr' : 'Patient'} ${counter}`,
    phone: '+919876543210',
    role,
    ...(role === 'DOCTOR'
      ? { doctorProfile: { specialization: 'Cardiology', experienceYears: 10 } }
      : {}),
    ...overrides,
  };
  const res = await app.gql<{ signup: { token: string; user: { id: string } } }>(
    `mutation Signup($input: SignupInput!) { signup(input: $input) { token user { id } } }`,
    { input },
  );
  const { signup: payload } = expectData(res);
  return {
    token: payload.token,
    userId: payload.user.id,
    email: input.email,
    password: input.password,
  };
}

export const CREATE_SLOT = /* GraphQL */ `
  mutation CreateSlot($input: CreateSlotInput!) {
    createSlot(input: $input) {
      id
      status
      startsAt
      endsAt
      doctor {
        id
        name
      }
    }
  }
`;

export async function createSlot(
  app: TestApp,
  doctorToken: string,
  startsInHours: number,
  durationMinutes = 30,
): Promise<string> {
  const startsAt = hoursFromNow(startsInHours);
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60_000);
  const res = await app.gql<{ createSlot: { id: string } }>(
    CREATE_SLOT,
    { input: { startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString() } },
    doctorToken,
  );
  return expectData(res).createSlot.id;
}

export const BOOK = /* GraphQL */ `
  mutation Book($slotId: ID!) {
    bookAppointment(slotId: $slotId) {
      id
      status
      patient {
        id
        email
      }
      doctor {
        id
        name
      }
      slot {
        id
        status
      }
    }
  }
`;
