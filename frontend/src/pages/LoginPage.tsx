import { useMutation } from '@tanstack/react-query';
import { useState, type SubmitEvent } from 'react';
import { Link } from 'react-router';
import { Field, Notice } from '../components/ui';
import { login } from '../lib/operations';
import { useSignIn } from '../lib/useSignIn';

export function LoginPage() {
  const signIn = useSignIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const mutation = useMutation({ mutationFn: login, onSuccess: signIn.complete });

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    mutation.mutate({ email, password });
  };

  return (
    <div className="narrow">
      <title>Log in</title>
      <h1>Log in</h1>
      {signIn.search && !mutation.error && <Notice>Log in to continue.</Notice>}
      {mutation.error && <Notice tone="error">{mutation.error.message}</Notice>}
      <form onSubmit={submit}>
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Field
          label="Password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button className="button" disabled={mutation.isPending}>
          {mutation.isPending ? 'Logging in…' : 'Log in'}
        </button>
      </form>
      <p>
        New here? <Link to={`/signup${signIn.search}`}>Create an account</Link>
      </p>
    </div>
  );
}
