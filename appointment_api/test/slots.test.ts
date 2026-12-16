import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DoctorModel, UserModel } from '../src/models/index.js';
import {
  CREATE_SLOT,
  createSlot,
  errorCode,
  expectData,
  hoursFromNow,
  signup,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './helpers.js';

const slotInput = (startsInHours: number, minutes = 30) => {
  const startsAt = hoursFromNow(startsInHours);
  return {
    input: {
      startsAt: startsAt.toISOString(),
      endsAt: new Date(startsAt.getTime() + minutes * 60_000).toISOString(),
    },
  };
};

const AVAILABLE = `query Available($doctorId: ID, $first: Int, $after: String) {
  availableSlots(doctorId: $doctorId, first: $first, after: $after) {
    nodes { id startsAt }
    pageInfo { hasNextPage endCursor }
  }
}`;

type AvailablePage = {
  availableSlots: {
    nodes: { id: string; startsAt: string }[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

describe('slots', () => {
  let app: TestApp;
  let doctor: SignedUp;
  let patient: SignedUp;

  beforeAll(async () => {
    app = await startTestApp();
    doctor = await signup(app, 'DOCTOR', { name: 'Dr Mehta' });
    patient = await signup(app, 'USER');
  });
  afterAll(() => app.stop());

  it('lets a doctor publish a slot', async () => {
    const res = await app.gql<{ createSlot: { status: string; doctor: { name: string } } }>(
      CREATE_SLOT,
      slotInput(24),
      doctor.token,
    );
    expect(expectData(res).createSlot).toMatchObject({
      status: 'AVAILABLE',
      doctor: { name: 'Dr Mehta' },
    });
  });

  it('only allows signed-in doctors to create slots', async () => {
    expect(errorCode(await app.gql(CREATE_SLOT, slotInput(30), patient.token))).toBe('FORBIDDEN');
    expect(errorCode(await app.gql(CREATE_SLOT, slotInput(30)))).toBe('UNAUTHENTICATED');
  });

  it.each([
    ['in the past', slotInput(-2), 'startsAt'],
    ['ending before it starts', slotInput(40, -30), 'endsAt'],
    ['too short', slotInput(40, 5), 'endsAt'],
    ['too long', slotInput(40, 9 * 60), 'endsAt'],
    ['too far ahead', slotInput(24 * 400), 'startsAt'],
  ])('rejects a slot %s', async (_label, variables, field) => {
    const res = await app.gql(CREATE_SLOT, variables, doctor.token);
    expect(errorCode(res)).toBe('BAD_USER_INPUT');
    expect(res.errors?.[0]?.extensions?.details?.[0]?.field).toBe(field);
  });

  it('rejects overlapping slots but allows back-to-back ones', async () => {
    const start = hoursFromNow(100);
    const at = (offsetMinutes: number, minutes: number) => ({
      input: {
        startsAt: new Date(start.getTime() + offsetMinutes * 60_000).toISOString(),
        endsAt: new Date(start.getTime() + (offsetMinutes + minutes) * 60_000).toISOString(),
      },
    });
    expectData(await app.gql(CREATE_SLOT, at(0, 30), doctor.token));
    expect(errorCode(await app.gql(CREATE_SLOT, at(15, 30), doctor.token))).toBe('CONFLICT');
    expectData(await app.gql(CREATE_SLOT, at(30, 30), doctor.token));
  });

  it('accepts only one of several overlapping slots created at the same moment', async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () => app.gql(CREATE_SLOT, slotInput(200), doctor.token)),
    );
    expect(results.filter((r) => !r.errors).length).toBe(1);
    expect(results.filter((r) => errorCode(r) === 'CONFLICT').length).toBe(4);
  });

  it('pages through available slots in time order without gaps or repeats', async () => {
    const other = await signup(app, 'DOCTOR');
    const created = [];
    for (const hours of [55, 51, 53, 52, 54])
      created.push(await createSlot(app, other.token, hours));

    const doctorId = await doctorIdOf(other);
    const seen: { id: string; startsAt: string }[] = [];
    let after: string | null = null;
    let pages = 0;
    do {
      const page: AvailablePage['availableSlots'] = expectData(
        await app.gql<AvailablePage>(AVAILABLE, { doctorId, first: 2, after }),
      ).availableSlots;
      seen.push(...page.nodes);
      after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
      pages += 1;
    } while (after);

    expect(pages).toBe(3);
    expect(seen.map((s) => s.id).sort()).toEqual([...created].sort());
    const times = seen.map((s) => new Date(s.startsAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => a - b));
  });

  it('lets a doctor withdraw their own unbooked slot', async () => {
    const slotId = await createSlot(app, doctor.token, 300);
    const WITHDRAW = `mutation W($id: ID!) { withdrawSlot(id: $id) { id status } }`;

    const stranger = await signup(app, 'DOCTOR');
    expect(errorCode(await app.gql(WITHDRAW, { id: slotId }, stranger.token))).toBe('NOT_FOUND');

    const res = await app.gql<{ withdrawSlot: { status: string } }>(
      WITHDRAW,
      { id: slotId },
      doctor.token,
    );
    expect(expectData(res).withdrawSlot.status).toBe('WITHDRAWN');
    expect(errorCode(await app.gql(WITHDRAW, { id: slotId }, doctor.token))).toBe('CONFLICT');

    const available = expectData(await app.gql<AvailablePage>(AVAILABLE, { first: 100 }));
    expect(available.availableSlots.nodes.map((s) => s.id)).not.toContain(slotId);
  });

  it('shows a doctor their own schedule', async () => {
    const res = await app.gql<{ mySlots: { nodes: unknown[] } }>(
      `query { mySlots(first: 100) { nodes { id status } } }`,
      {},
      doctor.token,
    );
    expect(expectData(res).mySlots.nodes.length).toBeGreaterThan(0);
    expect(errorCode(await app.gql(`query { mySlots { nodes { id } } }`, {}, patient.token))).toBe(
      'FORBIDDEN',
    );
  });

  it('rejects malformed ids and cursors', async () => {
    expect(errorCode(await app.gql(AVAILABLE, { doctorId: 'abc' }))).toBe('BAD_USER_INPUT');
    expect(errorCode(await app.gql(AVAILABLE, { after: 'garbage' }))).toBe('BAD_USER_INPUT');
  });

  async function doctorIdOf(user: SignedUp): Promise<string> {
    const res = await app.gql<{ mySlots: { nodes: { doctor: { id: string } }[] } }>(
      `query { mySlots(first: 1) { nodes { doctor { id } } } }`,
      {},
      user.token,
    );
    const id = expectData(res).mySlots.nodes[0]?.doctor.id;
    if (!id) throw new Error('doctor has no slots');
    return id;
  }
});

describe('doctor approval', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ DOCTOR_APPROVAL_REQUIRED: 'true' });
  });
  afterAll(() => app.stop());

  it('keeps a new doctor unlisted and unable to publish until approved', async () => {
    const doctor = await signup(app, 'DOCTOR');
    const listed = async () =>
      expectData(
        await app.gql<{ doctors: { nodes: { id: string }[] }; specializations: string[] }>(
          '{ doctors { nodes { id } } specializations }',
        ),
      );
    const profile = async () =>
      expectData(
        await app.gql<{ myDoctorProfile: { approved: boolean; doctor: { id: string } } }>(
          '{ myDoctorProfile { approved doctor { id } } }',
          {},
          doctor.token,
        ),
      ).myDoctorProfile;

    expect((await profile()).approved).toBe(false);
    expect(await listed()).toEqual({ doctors: { nodes: [] }, specializations: [] });
    const byId = await app.gql<{ doctor: null }>('query ($id: ID!) { doctor(id: $id) { id } }', {
      id: (await profile()).doctor.id,
    });
    expect(expectData(byId).doctor).toBeNull();
    expect(errorCode(await app.gql(CREATE_SLOT, slotInput(24), doctor.token))).toBe('FORBIDDEN');

    const user = await UserModel.findOne({ email: doctor.email });
    await DoctorModel.updateOne({ userId: user?._id }, { $set: { approved: true } });

    expect((await profile()).approved).toBe(true);
    expect((await listed()).specializations).toEqual(['Cardiology']);
    expectData(await app.gql(CREATE_SLOT, slotInput(24), doctor.token));
  });
});
