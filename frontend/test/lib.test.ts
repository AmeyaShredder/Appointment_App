import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, gql } from '../src/lib/api';
import { getSession, setSession } from '../src/lib/session';
import { groupByDay, splitIntoSlots } from '../src/lib/time';
import { safePath } from '../src/lib/useSignIn';

describe('splitIntoSlots', () => {
  it('splits a session into back-to-back slots', () => {
    const slots = splitIntoSlots('2030-01-15', '09:00', '10:30', 30);
    expect(slots).toHaveLength(3);
    expect(slots[0]?.startsAt).toBe(new Date('2030-01-15T09:00').toISOString());
    expect(slots[0]?.endsAt).toBe(slots[1]?.startsAt);
    expect(slots[2]?.endsAt).toBe(new Date('2030-01-15T10:30').toISOString());
  });

  it('drops a final part that is too short', () => {
    expect(splitIntoSlots('2030-01-15', '09:00', '10:10', 30)).toHaveLength(2);
  });

  it('returns nothing for missing or reversed times', () => {
    expect(splitIntoSlots('', '09:00', '10:00', 30)).toEqual([]);
    expect(splitIntoSlots('2030-01-15', '10:00', '09:00', 30)).toEqual([]);
  });
});

describe('groupByDay', () => {
  it('groups by local calendar day, keeping order', () => {
    const at = (local: string) => ({ startsAt: new Date(local).toISOString() });
    const days = groupByDay([
      at('2030-01-15T09:00'),
      at('2030-01-15T23:30'),
      at('2030-01-16T00:15'),
    ]);
    expect(days.map((day) => [day.key, day.items.length])).toEqual([
      ['2030-01-15', 2],
      ['2030-01-16', 1],
    ]);
  });
});

describe('safePath', () => {
  it('accepts only paths inside the app', () => {
    expect(safePath('/doctors/1')).toBe('/doctors/1');
    for (const bad of [null, '', 'https://evil.test', '//evil.test', '/\\evil.test']) {
      expect(safePath(bad)).toBeNull();
    }
  });
});

describe('gql', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setSession(null);
  });
  const respond = (body: unknown) => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(() =>
      Promise.resolve(new Response(JSON.stringify(body))),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };
  const signIn = (expiresInMs: number) =>
    setSession({
      token: 'abc',
      expiresAt: new Date(Date.now() + expiresInMs).toISOString(),
      role: 'USER',
    });

  it('sends the token, but not once it has expired', async () => {
    const fetchMock = respond({ data: { ok: true } });
    signIn(60_000);
    await gql('{ ok }');
    expect(fetchMock.mock.calls[0]?.[1].headers).toMatchObject({ authorization: 'Bearer abc' });
    signIn(-1);
    await gql('{ ok }');
    expect(fetchMock.mock.calls[1]?.[1].headers).not.toHaveProperty('authorization');
  });

  it('turns field problems into readable messages by field', async () => {
    respond({
      errors: [
        {
          message: 'phone: must be valid',
          extensions: {
            code: 'BAD_USER_INPUT',
            details: [{ field: 'phone', message: 'must be valid' }],
          },
        },
      ],
    });
    const error = await gql('{ ok }').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).fields).toEqual({ phone: 'Must be valid' });
  });

  it('signs out when the server rejects the token', async () => {
    respond({ errors: [{ message: 'expired', extensions: { code: 'UNAUTHENTICATED' } }] });
    signIn(60_000);
    await expect(gql('{ ok }')).rejects.toThrow('expired');
    expect(getSession()).toBeNull();
  });
});
