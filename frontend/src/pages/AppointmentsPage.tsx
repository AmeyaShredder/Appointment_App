import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { Dialog, LoadError, Loading, LoadMore, Notice } from '../components/ui';
import { cancelAppointment, fetchAppointments, type Appointment } from '../lib/operations';
import { useSession } from '../lib/session';
import { dateParts, formatDay, formatRange, timeZoneName } from '../lib/time';
import { usePages } from '../lib/usePages';

export function AppointmentsPage() {
  const isDoctor = useSession()?.role === 'DOCTOR';
  const justBooked = (useLocation().state as { booked?: boolean } | null)?.booked;
  const queryClient = useQueryClient();
  // Fixed for this visit, so paging always splits upcoming and past at the same moment.
  const [now] = useState(() => new Date().toISOString());
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const [reason, setReason] = useState('');

  const upcoming = usePages(['mine', 'appointments', 'upcoming', now], (after) =>
    fetchAppointments({ from: now }, after),
  );
  const past = usePages(['mine', 'appointments', 'past', now], (after) =>
    fetchAppointments({ to: now, newestFirst: true }, after),
  );
  const cancel = useMutation({
    mutationFn: (appointment: Appointment) => cancelAppointment(appointment.id, reason.trim()),
    onSuccess: () => setCancelling(null),
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['mine'] }),
        queryClient.invalidateQueries({ queryKey: ['slots'] }),
      ]),
  });

  const startCancelling = (appointment: Appointment) => {
    cancel.reset();
    setReason('');
    setCancelling(appointment);
  };

  return (
    <>
      <title>My appointments</title>
      <h1>My appointments</h1>
      {justBooked && !cancel.isSuccess && (
        <Notice tone="success">Your appointment is booked.</Notice>
      )}
      {cancel.isSuccess && <Notice tone="success">The appointment is cancelled.</Notice>}

      <h2>Upcoming</h2>
      {upcoming.isPending && <Loading what="appointments" />}
      {upcoming.error && <LoadError error={upcoming.error} retry={upcoming.refetch} />}
      {upcoming.isSuccess && upcoming.items.length === 0 && (
        <p className="empty">
          {isDoctor ? (
            <>
              You have no upcoming appointments.{' '}
              <Link to="/schedule">Add open times to your schedule</Link>
            </>
          ) : (
            <>
              You have no upcoming appointments. <Link to="/">Find a doctor</Link>
            </>
          )}
        </p>
      )}
      {upcoming.items.length > 0 && (
        <>
          <p className="muted">Times are in your time zone, {timeZoneName()}.</p>
          <ul className="cards">
            {upcoming.items.map((appointment) => (
              <AppointmentCard
                key={appointment.id}
                appointment={appointment}
                isDoctor={isDoctor}
                onCancel={() => startCancelling(appointment)}
              />
            ))}
          </ul>
        </>
      )}
      <LoadMore query={upcoming} label="Show later appointments" />

      {past.error && <LoadError error={past.error} retry={past.refetch} />}
      {past.items.length > 0 && (
        <>
          <h2>Past</h2>
          <ul className="cards">
            {past.items.map((appointment) => (
              <AppointmentCard key={appointment.id} appointment={appointment} isDoctor={isDoctor} />
            ))}
          </ul>
          <LoadMore query={past} label="Show earlier appointments" />
        </>
      )}

      {cancelling && (
        <Dialog title="Cancel this appointment?" onClose={() => setCancelling(null)}>
          <p>
            <strong>{isDoctor ? cancelling.patient.name : cancelling.doctor.name}</strong>
            <br />
            {formatDay(cancelling.startsAt)}, {formatRange(cancelling.startsAt, cancelling.endsAt)}
          </p>
          <p className="muted">
            {isDoctor
              ? 'This time is also removed from your schedule.'
              : 'Someone else will be able to book this time.'}
          </p>
          <div className="field">
            <label htmlFor="reason">Reason (optional)</label>
            <textarea
              id="reason"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
            <p className="field-hint">{isDoctor ? 'The patient' : 'The doctor'} can see this.</p>
          </div>
          {cancel.error && <Notice tone="error">{cancel.error.message}</Notice>}
          <div className="actions">
            <button
              className="button button-danger"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate(cancelling)}
            >
              {cancel.isPending ? 'Cancelling…' : 'Cancel appointment'}
            </button>
            <button className="button-quiet" onClick={() => setCancelling(null)}>
              Keep it
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}

function AppointmentCard({
  appointment,
  isDoctor,
  onCancel,
}: {
  appointment: Appointment;
  isDoctor: boolean;
  onCancel?: () => void;
}) {
  const { day, month, weekday } = dateParts(appointment.startsAt);
  const { patient, doctor } = appointment;
  const cancelled = appointment.status === 'CANCELLED';
  return (
    <li className={cancelled ? 'card card-cancelled' : 'card'}>
      <p className="card-date">
        <span>{weekday}</span>
        <strong>{day}</strong>
        <span>{month}</span>
      </p>
      <div className="card-body">
        <p className="card-time">{formatRange(appointment.startsAt, appointment.endsAt)}</p>
        <p className="card-who">{isDoctor ? patient.name : doctor.name}</p>
        {isDoctor ? (
          <p className="card-contact">
            <a href={`tel:${patient.phone}`}>{patient.phone}</a>
            <a href={`mailto:${patient.email}`}>{patient.email}</a>
          </p>
        ) : (
          <p>{doctor.specialization}</p>
        )}
        {cancelled && (
          <p className="card-status">
            Cancelled by the {appointment.cancelledBy === 'DOCTOR' ? 'doctor' : 'patient'}
            {appointment.cancellationReason && `: ${appointment.cancellationReason}`}
          </p>
        )}
      </div>
      {onCancel && !cancelled && (
        <button className="button-quiet" onClick={onCancel}>
          Cancel
        </button>
      )}
    </li>
  );
}
