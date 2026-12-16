import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { Field, LoadError, Loading, LoadMore, Notice } from '../components/ui';
import { ApiError } from '../lib/api';
import { createSlot, fetchMyProfile, fetchMySlots, withdrawSlot } from '../lib/operations';
import {
  formatDay,
  formatRange,
  groupByDay,
  localDateKey,
  splitIntoSlots,
  timeZoneName,
  type NewSlot,
} from '../lib/time';
import { usePages } from '../lib/usePages';

const LENGTHS = [10, 15, 20, 30, 45, 60];

export function SchedulePage() {
  const queryClient = useQueryClient();
  const [now] = useState(() => new Date().toISOString());
  const profile = useQuery({ queryKey: ['mine', 'profile'], queryFn: fetchMyProfile });
  const slots = usePages(['mine', 'slots', now], (after) => fetchMySlots(now, after));
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['mine', 'slots'] }),
      queryClient.invalidateQueries({ queryKey: ['slots'] }),
    ]);
  const withdraw = useMutation({ mutationFn: withdrawSlot, onSettled: refresh });

  if (profile.isPending) return <Loading what="your schedule" />;
  if (profile.error) return <LoadError error={profile.error} retry={profile.refetch} />;

  const visible = slots.items.filter((slot) => slot.status !== 'WITHDRAWN');

  return (
    <>
      <title>My schedule</title>
      <h1>My schedule</h1>
      {profile.data.approved ? (
        <AddTimes onAdded={refresh} />
      ) : (
        <Notice>
          <p>
            <strong>Your account is waiting for approval.</strong> Once it is approved, patients can
            find you and you can add open times here.
          </p>
        </Notice>
      )}

      <h2>Upcoming times</h2>
      {withdraw.error && <Notice tone="error">{withdraw.error.message}</Notice>}
      {slots.isPending && <Loading what="times" />}
      {slots.error && <LoadError error={slots.error} retry={slots.refetch} />}
      {slots.isSuccess && visible.length === 0 && !slots.hasNextPage && (
        <p className="empty">
          Nothing on your schedule.
          {profile.data.approved && ' Add open times above so patients can book you.'}
        </p>
      )}
      {groupByDay(visible).map((day) => (
        <section className="day" key={day.key}>
          <h3>{formatDay(day.items[0]?.startsAt ?? day.key)}</h3>
          <ul className="ledger">
            {day.items.map((slot) => (
              <li key={slot.id}>
                <span>{formatRange(slot.startsAt, slot.endsAt)}</span>
                {slot.status === 'BOOKED' ? (
                  <Link to="/appointments">Booked</Link>
                ) : (
                  <>
                    <span className="muted">Open</span>
                    <button
                      className="button-quiet"
                      aria-label={`Remove ${formatRange(slot.startsAt, slot.endsAt)}`}
                      disabled={withdraw.isPending && withdraw.variables === slot.id}
                      onClick={() => withdraw.mutate(slot.id)}
                    >
                      Remove
                    </button>
                  </>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <LoadMore query={slots} label="Show later times" />
    </>
  );
}

interface AddResult {
  added: number;
  overlapping: number;
}

/** Adds slots one by one, carrying on past ones that clash with existing slots. */
async function addAll(slots: NewSlot[]): Promise<AddResult> {
  const result = { added: 0, overlapping: 0 };
  for (const slot of slots) {
    try {
      await createSlot(slot);
      result.added += 1;
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== 'CONFLICT') throw error;
      result.overlapping += 1;
    }
  }
  return result;
}

const count = (n: number) => `${n} ${n === 1 ? 'time' : 'times'}`;

function AddTimes({ onAdded }: { onAdded: () => unknown }) {
  const [today] = useState(() => localDateKey(new Date()));
  const [date, setDate] = useState('');
  const [from, setFrom] = useState('09:00');
  const [until, setUntil] = useState('12:00');
  const [minutes, setMinutes] = useState(30);
  const add = useMutation({ mutationFn: addAll, onSettled: () => onAdded() });

  const slots = splitIntoSlots(date, from, until, minutes);
  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (slots.length > 0) add.mutate(slots);
  };
  // The API names the field at fault; here that can only be the date or start time.
  const badField = add.error instanceof ApiError ? Object.values(add.error.fields)[0] : undefined;

  return (
    <form className="add-times" onSubmit={submit}>
      <h2>Add open times</h2>
      <div className="add-times-fields">
        <Field
          label="Date"
          type="date"
          required
          min={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <Field
          label="From"
          type="time"
          required
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Field
          label="Until"
          type="time"
          required
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
        <div className="field">
          <label htmlFor="minutes">Length of each</label>
          <select id="minutes" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
            {LENGTHS.map((length) => (
              <option key={length} value={length}>
                {length} minutes
              </option>
            ))}
          </select>
        </div>
      </div>
      {date && slots.length === 0 && (
        <p className="field-error">No {minutes}-minute time fits between these hours.</p>
      )}
      {add.error && (
        <Notice tone="error">
          {badField ? `Start time: ${badField.toLowerCase()}.` : add.error.message}
        </Notice>
      )}
      {add.data && (
        <Notice tone={add.data.added > 0 ? 'success' : 'error'}>
          <p>
            {add.data.added > 0 && `Added ${count(add.data.added)}. `}
            {add.data.overlapping > 0 &&
              `Skipped ${count(add.data.overlapping)} that would overlap your schedule.`}
          </p>
        </Notice>
      )}
      <div className="actions">
        <button className="button" disabled={add.isPending || (date !== '' && slots.length === 0)}>
          {add.isPending
            ? 'Adding…'
            : slots.length > 0
              ? `Add ${count(slots.length)}`
              : 'Add times'}
        </button>
        <span className="muted">In your time zone, {timeZoneName()}</span>
      </div>
    </form>
  );
}
