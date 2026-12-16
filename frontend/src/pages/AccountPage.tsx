import { useMutation, useQuery } from '@tanstack/react-query';
import { LoadError, Loading, Notice } from '../components/ui';
import { fetchMe, logoutEverywhere } from '../lib/operations';
import { setSession } from '../lib/session';

/** A full page load also clears everything this person's session left in memory. */
function logOut() {
  setSession(null);
  window.location.assign('/');
}

export function AccountPage() {
  const me = useQuery({ queryKey: ['mine', 'me'], queryFn: fetchMe });
  const everywhere = useMutation({
    mutationFn: logoutEverywhere,
    onSuccess: logOut,
  });

  return (
    <div className="narrow">
      <title>Account</title>
      <h1>Account</h1>
      {me.isPending && <Loading what="your details" />}
      {me.error && <LoadError error={me.error} retry={me.refetch} />}
      {me.data && (
        <dl className="details">
          <dt>Name</dt>
          <dd>{me.data.name}</dd>
          <dt>Email</dt>
          <dd>{me.data.email}</dd>
          <dt>Phone</dt>
          <dd>{me.data.phone}</dd>
          <dt>Account type</dt>
          <dd>{me.data.role === 'DOCTOR' ? 'Doctor' : 'Patient'}</dd>
        </dl>
      )}
      {everywhere.error && <Notice tone="error">{everywhere.error.message}</Notice>}
      <div className="actions">
        <button className="button" onClick={logOut}>
          Log out
        </button>
        <button
          className="button-quiet"
          disabled={everywhere.isPending}
          onClick={() => everywhere.mutate()}
        >
          Log out on all devices
        </button>
      </div>
    </div>
  );
}
