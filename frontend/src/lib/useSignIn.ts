import { useNavigate, useSearchParams } from 'react-router';
import type { AuthPayload } from './operations';
import { setSession } from './session';

/** Stores the new session, then returns to the page that asked for sign-in. */
export function useSignIn() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const next = safePath(params.get('next'));
  return {
    /** Carries the destination over when switching between log in and sign up. */
    search: next ? `?next=${encodeURIComponent(next)}` : '',
    complete: ({ token, expiresAt, user }: AuthPayload) => {
      setSession({ token, expiresAt, role: user.role });
      void navigate(next ?? (user.role === 'DOCTOR' ? '/schedule' : '/'), { replace: true });
    },
  };
}

/** Only paths inside this app, so a crafted link can't send people elsewhere. */
export function safePath(path: string | null): string | null {
  return path && /^\/(?![/\\])/.test(path) ? path : null;
}
