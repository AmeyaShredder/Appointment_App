/** All times arrive from the API in UTC and are shown in the viewer's own time zone. */

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const longDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
});
const longDayWithYear = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short' });
const weekdayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

export const formatTime = (iso: string) => timeFormat.format(new Date(iso));
export const formatRange = (startsAt: string, endsAt: string) =>
  `${formatTime(startsAt)} to ${formatTime(endsAt)}`;

export function formatDay(iso: string, now = new Date()): string {
  const date = new Date(iso);
  return (date.getFullYear() === now.getFullYear() ? longDay : longDayWithYear).format(date);
}

export function dateParts(iso: string) {
  const date = new Date(iso);
  return {
    day: String(date.getDate()),
    month: monthFormat.format(date),
    weekday: weekdayFormat.format(date),
  };
}

export const timeZoneName = () =>
  Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll('_', ' ');

/** Local calendar date as YYYY-MM-DD, the format of <input type="date">. */
export function localDateKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Groups items that are already in time order by local calendar day. */
export function groupByDay<T extends { startsAt: string }>(
  items: T[],
): { key: string; items: T[] }[] {
  const days: { key: string; items: T[] }[] = [];
  for (const item of items) {
    const key = localDateKey(new Date(item.startsAt));
    const last = days.at(-1);
    if (last?.key === key) last.items.push(item);
    else days.push({ key, items: [item] });
  }
  return days;
}

export interface NewSlot {
  startsAt: string;
  endsAt: string;
}

/** Splits a working session into back-to-back slots, dropping a final part that is too short. */
export function splitIntoSlots(
  date: string,
  from: string,
  until: string,
  minutes: number,
): NewSlot[] {
  const start = new Date(`${date}T${from}`).getTime();
  const end = new Date(`${date}T${until}`).getTime();
  const length = minutes * 60_000;
  if (Number.isNaN(start) || Number.isNaN(end) || !(length > 0)) return [];
  const slots: NewSlot[] = [];
  for (let at = start; at + length <= end; at += length) {
    slots.push({
      startsAt: new Date(at).toISOString(),
      endsAt: new Date(at + length).toISOString(),
    });
  }
  return slots;
}
