import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UserModel } from '../src/models/index.js';
import { errorCode, expectData, signup, startTestApp, type TestApp } from './helpers.js';

const ME = `query { me { id email name role } }`;
const LOGIN = `mutation Login($input: LoginInput!) { login(input: $input) { token expiresAt user { id } } }`;
const SIGNUP = `mutation Signup($input: SignupInput!) { signup(input: $input) { token } }`;

const validPatient = {
  email: 'someone@example.com',
  password: 'correct-horse-battery',
  name: 'Someone',
  phone: '+919876543210',
  role: 'USER',
};

describe('authentication', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ LOGIN_MAX_ATTEMPTS: '3' });
  });
  afterAll(() => app.stop());

  it('signs up a patient and returns a working token', async () => {
    const patient = await signup(app, 'USER');
    const { me } = expectData(
      await app.gql<{ me: { email: string; role: string } }>(ME, {}, patient.token),
    );
    expect(me).toMatchObject({ email: patient.email, role: 'USER' });
  });

  it('stores a bcrypt hash, never the password, and hides it from queries', async () => {
    const patient = await signup(app, 'USER');
    const plain = await UserModel.findById(patient.userId);
    expect(plain?.toObject()).not.toHaveProperty('passwordHash');
    const withHash = await UserModel.findById(patient.userId).select('+passwordHash');
    expect(withHash?.passwordHash).toMatch(/^\$2[aby]\$/);
    expect(withHash?.passwordHash).not.toContain(patient.password);
    // Even a document loaded with the hash must not serialise it.
    expect(JSON.stringify(withHash)).not.toContain('passwordHash');
  });

  it('signs up a doctor with a public profile', async () => {
    await signup(app, 'DOCTOR', {
      name: 'Dr Rao',
      doctorProfile: { specialization: 'Dermatology', experienceYears: 7 },
    });
    const res = await app.gql<{ doctors: { nodes: { name: string; experienceYears: number }[] } }>(
      `query { doctors(specialization: "dermatology") { nodes { name specialization experienceYears } } }`,
    );
    expect(expectData(res).doctors.nodes).toEqual([
      { name: 'Dr Rao', specialization: 'Dermatology', experienceYears: 7 },
    ]);
  });

  it('rejects a duplicate email regardless of case', async () => {
    const first = await signup(app, 'USER');
    const res = await app.gql(SIGNUP, {
      input: { ...validPatient, email: first.email.toUpperCase() },
    });
    expect(errorCode(res)).toBe('CONFLICT');
  });

  it('reports every invalid field', async () => {
    const res = await app.gql(SIGNUP, {
      input: { ...validPatient, email: 'not-an-email', password: 'short', phone: '123' },
    });
    expect(errorCode(res)).toBe('BAD_USER_INPUT');
    const fields = res.errors?.[0]?.extensions?.details?.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['email', 'password', 'phone']));
  });

  it('requires a profile for doctors and forbids one for patients', async () => {
    const doctor = await app.gql(SIGNUP, {
      input: { ...validPatient, email: 'd@example.com', role: 'DOCTOR' },
    });
    expect(errorCode(doctor)).toBe('BAD_USER_INPUT');
    const patient = await app.gql(SIGNUP, {
      input: {
        ...validPatient,
        email: 'p@example.com',
        doctorProfile: { specialization: 'X-ray', experienceYears: 1 },
      },
    });
    expect(errorCode(patient)).toBe('BAD_USER_INPUT');
    // Neither failed signup may leave a half-created account behind.
    expect(
      await UserModel.countDocuments({ email: { $in: ['d@example.com', 'p@example.com'] } }),
    ).toBe(0);
  });

  it('logs in with the right password and rejects the wrong one', async () => {
    const user = await signup(app, 'USER');
    const ok = expectData(
      await app.gql<{ login: { token: string; expiresAt: string } }>(LOGIN, {
        input: { email: user.email, password: user.password },
      }),
    );
    expect(ok.login.token).toBeTruthy();
    expect(new Date(ok.login.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const wrong = await app.gql(LOGIN, {
      input: { email: user.email, password: 'nope-nope-nope' },
    });
    expect(errorCode(wrong)).toBe('UNAUTHENTICATED');
    const unknown = await app.gql(LOGIN, {
      input: { email: 'ghost@example.com', password: 'whatever1' },
    });
    expect(unknown.errors?.[0]?.message).toBe(wrong.errors?.[0]?.message);
  });

  it('locks sign-in after repeated failures, even with the right password', async () => {
    const user = await signup(app, 'USER');
    for (let i = 0; i < 3; i += 1) {
      const res = await app.gql(LOGIN, {
        input: { email: user.email, password: 'wrong-password' },
      });
      expect(errorCode(res)).toBe('UNAUTHENTICATED');
    }
    const locked = await app.gql(LOGIN, { input: { email: user.email, password: user.password } });
    expect(errorCode(locked)).toBe('TOO_MANY_REQUESTS');
  });

  it('does not let parallel guesses slip past the lock', async () => {
    const user = await signup(app, 'USER');
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        app.gql(LOGIN, { input: { email: user.email, password: 'wrong-password' } }),
      ),
    );
    expect(results.filter((r) => errorCode(r) === 'UNAUTHENTICATED').length).toBe(3);
    expect(results.filter((r) => errorCode(r) === 'TOO_MANY_REQUESTS').length).toBe(7);
  });

  it('returns null for me without a token, and an error for a bad one', async () => {
    expect(expectData(await app.gql<{ me: null }>(ME)).me).toBeNull();
    expect(errorCode(await app.gql(ME, {}, 'not-a-real-token'))).toBe('UNAUTHENTICATED');
  });

  it('revokes all tokens with logoutEverywhere', async () => {
    const user = await signup(app, 'USER');
    expectData(await app.gql(`mutation { logoutEverywhere }`, {}, user.token));
    expect(errorCode(await app.gql(ME, {}, user.token))).toBe('UNAUTHENTICATED');
  });
});

describe('per-IP limit on sign-in and sign-up', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ AUTH_MAX_PER_IP: '4' });
  });
  afterAll(() => app.stop());

  it('applies across different emails', async () => {
    for (let i = 0; i < 4; i += 1) {
      const res = await app.gql(LOGIN, {
        input: { email: `someone${i}@example.com`, password: 'wrong-password' },
      });
      expect(errorCode(res)).toBe('UNAUTHENTICATED');
    }
    expect(errorCode(await app.gql(SIGNUP, { input: validPatient }))).toBe('TOO_MANY_REQUESTS');
  });
});
