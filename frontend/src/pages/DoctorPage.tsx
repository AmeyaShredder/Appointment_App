import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Dialog, LoadError, Loading, LoadMore, Notice } from '../components/ui';
import { bookAppointment, fetchAvailableSlots, fetchDoctor, type Slot } from '../lib/operations';
import { useSession } from '../lib/session';
import { experience } from '../lib/text';
import { formatDay, formatRange, formatTime, groupByDay, timeZoneName } from '../lib/time';
import { usePages } from '../lib/usePages';

export function DoctorPage() {
  const { id = '' } = useParams();
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState<Slot | null>(null);

  const doctor = useQuery({ queryKey: ['doctor', id], queryFn: () => fetchDoctor(id) });
  const slots = usePages(['slots', id], (after) => fetchAvailableSlots(id, after));
  const booking = useMutation({
    mutationFn: (slot: Slot) => bookAppointment(slot.id),
    onSuccess: () => navigate('/appointments', { state: { booked: true } }),
    // After a failure too: the time was probably just taken, so refresh the list.
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['slots', id] }),
        queryClient.invalidateQueries({ queryKey: ['mine'] }),
      ]),
  });

  if (doctor.isPending) return <Loading what="doctor" />;
  if (doctor.error) return <LoadError error={doctor.error} retry={doctor.refetch} />;
  if (!doctor.data) {
    return (
      <>
        <title>Doctor not found</title>
        <h1>Doctor not found</h1>
        <p>
          They may no longer be listed. <Link to="/">Find another doctor</Link>
        </p>
      </>
    );
  }

  const choose = (slot: Slot) => {
    if (!session) {
      void navigate(`/login?next=${encodeURIComponent(`/doctors/${id}`)}`);
      return;
    }
    booking.reset();
    setChosen(slot);
  };

  return (
    <>
      <title>{doctor.data.name}</title>
      <div>
        <h1>{doctor.data.name}</h1>
        <p className="lead">{doctor.data.specialization}</p>
        <p className="muted">{experience(doctor.data.experienceYears)}</p>
      </div>

      <h2>Open times</h2>
      {session?.role === 'DOCTOR' && (
        <Notice>You are signed in as a doctor. Only patients can book appointments.</Notice>
      )}
      {slots.isPending && <Loading what="open times" />}
      {slots.error && <LoadError error={slots.error} retry={slots.refetch} />}
      {slots.isSuccess && slots.items.length === 0 && (
        <p className="empty">
          {doctor.data.name} has no open times right now. <Link to="/">Find another doctor</Link>
        </p>
      )}
      {slots.items.length > 0 && (
        <p className="muted">Times are in your time zone, {timeZoneName()}.</p>
      )}
      {groupByDay(slots.items).map((day) => (
        <section className="day" key={day.key}>
          <h3>{formatDay(day.items[0]?.startsAt ?? day.key)}</h3>
          <ul className="times">
            {day.items.map((slot) => (
              <li key={slot.id}>
                <button
                  className="time"
                  disabled={session?.role === 'DOCTOR'}
                  aria-label={`Book ${formatRange(slot.startsAt, slot.endsAt)}`}
                  onClick={() => choose(slot)}
                >
                  {formatTime(slot.startsAt)}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
      <LoadMore query={slots} label="Show later times" />

      {chosen && (
        <Dialog title="Book this appointment?" onClose={() => setChosen(null)}>
          <p>
            <strong>{doctor.data.name}</strong>
            <br />
            {formatDay(chosen.startsAt)}
            <br />
            {formatRange(chosen.startsAt, chosen.endsAt)}
          </p>
          {booking.error && <Notice tone="error">{booking.error.message}</Notice>}
          <div className="actions">
            <button
              className="button"
              disabled={booking.isPending}
              onClick={() => booking.mutate(chosen)}
            >
              {booking.isPending ? 'Booking…' : 'Book appointment'}
            </button>
            <button className="button-quiet" onClick={() => setChosen(null)}>
              Choose another time
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
