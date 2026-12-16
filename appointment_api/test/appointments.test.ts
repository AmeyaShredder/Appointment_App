import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppointmentModel, SlotModel } from '../src/models/index.js';
import {
  BOOK,
  createSlot,
  errorCode,
  expectData,
  signup,
  startTestApp,
  type SignedUp,
  type TestApp,
} from './helpers.js';

const CANCEL = `mutation Cancel($id: ID!, $reason: String) {
  cancelAppointment(id: $id, reason: $reason) { id status cancelledBy cancellationReason slot { id status } }
}`;

const MINE = `query { myAppointments(first: 100) { nodes { id status patient { id } doctor { name } } } }`;

type Booked = {
  bookAppointment: {
    id: string;
    status: string;
    patient: { id: string; email: string };
    doctor: { name: string };
    slot: { id: string; status: string };
  };
};
type Cancelled = {
  cancelAppointment: {
    status: string;
    cancelledBy: string;
    cancellationReason: string | null;
    slot: { status: string };
  };
};
type Mine = { myAppointments: { nodes: { id: string; patient: { id: string } }[] } };

describe('appointments', () => {
  let app: TestApp;
  let doctor: SignedUp;
  let alice: SignedUp;
  let bob: SignedUp;

  beforeAll(async () => {
    app = await startTestApp();
    doctor = await signup(app, 'DOCTOR', { name: 'Dr Iyer' });
    alice = await signup(app, 'USER');
    bob = await signup(app, 'USER');
  });
  afterAll(() => app.stop());

  const book = (slotId: string, token: string) => app.gql<Booked>(BOOK, { slotId }, token);

  it('books a slot and links patient, doctor and slot', async () => {
    const slotId = await createSlot(app, doctor.token, 10);
    const { bookAppointment } = expectData(await book(slotId, alice.token));
    expect(bookAppointment).toMatchObject({
      status: 'BOOKED',
      patient: { id: alice.userId, email: alice.email },
      doctor: { name: 'Dr Iyer' },
      slot: { id: slotId, status: 'BOOKED' },
    });
  });

  it('does not let a second patient book a taken slot', async () => {
    const slotId = await createSlot(app, doctor.token, 11);
    expectData(await book(slotId, alice.token));
    expect(errorCode(await book(slotId, bob.token))).toBe('CONFLICT');
  });

  it('lets exactly one of many simultaneous bookings for one slot succeed', async () => {
    const slotId = await createSlot(app, doctor.token, 12);
    const patients = await Promise.all(Array.from({ length: 6 }, () => signup(app, 'USER')));

    const results = await Promise.all(patients.map((p) => book(slotId, p.token)));

    expect(results.filter((r) => !r.errors).length).toBe(1);
    expect(results.filter((r) => errorCode(r) === 'CONFLICT').length).toBe(5);
    expect(await AppointmentModel.countDocuments({ slotId, status: 'BOOKED' })).toBe(1);
  });

  it('stops a patient booking two appointments at the same time', async () => {
    const otherDoctor = await signup(app, 'DOCTOR');
    const first = await createSlot(app, doctor.token, 20);
    const clashing = await createSlot(app, otherDoctor.token, 20.25);
    expectData(await book(first, bob.token));
    expect(errorCode(await book(clashing, bob.token))).toBe('CONFLICT');
    // The failed booking must not leave the second slot marked as booked.
    expect((await SlotModel.findById(clashing))?.status).toBe('AVAILABLE');
  });

  it('only lets patients book', async () => {
    const slotId = await createSlot(app, doctor.token, 13);
    expect(errorCode(await book(slotId, doctor.token))).toBe('FORBIDDEN');
    expect(errorCode(await app.gql(BOOK, { slotId }))).toBe('UNAUTHENTICATED');
  });

  it('rejects bad and unknown slot ids', async () => {
    expect(errorCode(await book('not-an-id', alice.token))).toBe('BAD_USER_INPUT');
    expect(errorCode(await book('0123456789abcdef01234567', alice.token))).toBe('NOT_FOUND');
  });

  it('shows patients their bookings and doctors the bookings made with them', async () => {
    const carol = await signup(app, 'USER');
    const slotId = await createSlot(app, doctor.token, 14);
    const { bookAppointment } = expectData(await book(slotId, carol.token));

    const carolsView = expectData(await app.gql<Mine>(MINE, {}, carol.token)).myAppointments.nodes;
    expect(carolsView.map((a) => a.id)).toEqual([bookAppointment.id]);

    const doctorsView = expectData(await app.gql<Mine>(MINE, {}, doctor.token)).myAppointments
      .nodes;
    expect(doctorsView.map((a) => a.id)).toContain(bookAppointment.id);

    const stranger = await signup(app, 'USER');
    expect(expectData(await app.gql<Mine>(MINE, {}, stranger.token)).myAppointments.nodes).toEqual(
      [],
    );
  });

  it('pages through appointments in either direction', async () => {
    const dave = await signup(app, 'USER');
    const ids: string[] = [];
    for (const hours of [50, 51, 52]) {
      const slotId = await createSlot(app, doctor.token, hours);
      ids.push(expectData(await book(slotId, dave.token)).bookAppointment.id);
    }
    type Page = {
      myAppointments: { nodes: { id: string }[]; pageInfo: { endCursor: string | null } };
    };
    const read = async (newestFirst: boolean) => {
      const seen: string[] = [];
      let after: string | null = null;
      for (let page = 0; page < 2; page += 1) {
        const { myAppointments }: Page = expectData(
          await app.gql<Page>(
            `query ($after: String, $newestFirst: Boolean) {
              myAppointments(first: 2, after: $after, newestFirst: $newestFirst) {
                nodes { id } pageInfo { endCursor }
              }
            }`,
            { after, newestFirst },
            dave.token,
          ),
        );
        seen.push(...myAppointments.nodes.map((a) => a.id));
        after = myAppointments.pageInfo.endCursor;
      }
      return seen;
    };
    expect(await read(false)).toEqual(ids);
    expect(await read(true)).toEqual([...ids].reverse());
  });

  it('reopens the slot when a patient cancels', async () => {
    const slotId = await createSlot(app, doctor.token, 15);
    const { bookAppointment } = expectData(await book(slotId, alice.token));

    const res = await app.gql<Cancelled>(
      CANCEL,
      { id: bookAppointment.id, reason: 'Feeling better' },
      alice.token,
    );
    expect(expectData(res).cancelAppointment).toMatchObject({
      status: 'CANCELLED',
      cancelledBy: 'USER',
      cancellationReason: 'Feeling better',
      slot: { status: 'AVAILABLE' },
    });

    // Someone else can now take it.
    expectData(await book(slotId, bob.token));
  });

  it('withdraws the slot when the doctor cancels', async () => {
    const slotId = await createSlot(app, doctor.token, 16);
    const { bookAppointment } = expectData(await book(slotId, alice.token));
    const res = await app.gql<Cancelled>(CANCEL, { id: bookAppointment.id }, doctor.token);
    expect(expectData(res).cancelAppointment).toMatchObject({
      cancelledBy: 'DOCTOR',
      slot: { status: 'WITHDRAWN' },
    });
  });

  it('hides other people’s appointments and refuses to cancel twice', async () => {
    const slotId = await createSlot(app, doctor.token, 17);
    const { bookAppointment } = expectData(await book(slotId, alice.token));

    const otherDoctor = await signup(app, 'DOCTOR');
    expect(errorCode(await app.gql(CANCEL, { id: bookAppointment.id }, bob.token))).toBe(
      'NOT_FOUND',
    );
    expect(errorCode(await app.gql(CANCEL, { id: bookAppointment.id }, otherDoctor.token))).toBe(
      'NOT_FOUND',
    );

    expectData(await app.gql(CANCEL, { id: bookAppointment.id }, alice.token));
    expect(errorCode(await app.gql(CANCEL, { id: bookAppointment.id }, alice.token))).toBe(
      'CONFLICT',
    );
  });
});
