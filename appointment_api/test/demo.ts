/**
 * `npm run demo`: the whole app with made-up sample data on a temporary
 * in-memory database. Needs no setup; everything is gone when it stops.
 * Build the web client first: `npm --prefix ../frontend run build`.
 */
import path from 'node:path';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { connectDatabase, disconnectDatabase, ensureIndexes } from '../src/db.js';
import { createLogger } from '../src/logger.js';

const PASSWORD = 'demo-password';
const DOCTORS = [
  { name: 'Dr Meera Iyer', specialization: 'Cardiology', experienceYears: 14 },
  { name: 'Dr Arjun Rao', specialization: 'Dermatology', experienceYears: 7 },
  { name: 'Dr Sana Sheikh', specialization: 'Pediatrics', experienceYears: 1 },
  { name: 'Dr Vikram Menon', specialization: 'Cardiology', experienceYears: 22 },
];

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
const port = Number(process.env.PORT ?? 4000);
const config = loadConfig({
  NODE_ENV: process.env.NODE_ENV ?? 'development',
  PORT: String(port),
  MONGODB_URI: replSet.getUri('demo'),
  JWT_SECRET: 'demo-only-secret-for-a-throwaway-database',
  DOCTOR_APPROVAL_REQUIRED: process.env.DOCTOR_APPROVAL_REQUIRED ?? 'false',
  LOG_LEVEL: 'warn',
  STATIC_DIR: path.resolve(import.meta.dirname, '../../frontend/dist'),
});
const logger = createLogger(config);
await connectDatabase(config, logger);
const { httpServer, apollo } = await createApp(config, logger);
await ensureIndexes();
await new Promise<void>((resolve) => httpServer.listen(port, resolve));

async function call(query: string, input: unknown, token?: string): Promise<string | undefined> {
  const response = await fetch(`http://localhost:${port}/graphql`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ query, variables: { input } }),
  });
  const body = (await response.json()) as {
    data?: { signup?: { token: string } };
    errors?: { message: string }[];
  };
  if (body.errors) throw new Error(`Seeding failed: ${body.errors[0]?.message}`);
  return body.data?.signup?.token;
}

const SIGNUP = 'mutation ($input: SignupInput!) { signup(input: $input) { token } }';
const CREATE_SLOT = 'mutation ($input: CreateSlotInput!) { createSlot(input: $input) { id } }';

for (const [index, { name, ...doctorProfile }] of DOCTORS.entries()) {
  const token = await call(SIGNUP, {
    email: `doctor${index + 1}@example.com`,
    password: PASSWORD,
    name,
    phone: `+91980000000${index}`,
    role: 'DOCTOR',
    doctorProfile,
  });
  if (!config.doctorApprovalRequired && index < 3) {
    for (let day = 1; day <= 3; day += 1) {
      for (let half = 0; half < 6; half += 1) {
        const startsAt = new Date();
        startsAt.setDate(startsAt.getDate() + day);
        startsAt.setHours(9 + index, half * 30, 0, 0);
        const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
        await call(CREATE_SLOT, { startsAt, endsAt }, token);
      }
    }
  }
}
await call(SIGNUP, {
  email: 'patient@example.com',
  password: PASSWORD,
  name: 'Asha Kulkarni',
  phone: '+919811111111',
  role: 'USER',
});

console.log(`
Demo running at http://localhost:${port}  (sample data, deleted when you stop it)

  Patient  patient@example.com   password: ${PASSWORD}
  Doctor   doctor1@example.com   password: ${PASSWORD}

Press Ctrl+C to stop.`);

process.once('SIGINT', () => {
  void (async () => {
    await apollo.stop();
    await disconnectDatabase();
    await replSet.stop();
    process.exit(0);
  })();
});
