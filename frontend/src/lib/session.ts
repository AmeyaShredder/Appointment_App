import { useSyncExternalStore } from 'react';

export interface Session {
  token: string;
  expiresAt: string;
  role: 'USER' | 'DOCTOR';
}

const KEY = 'appointments.session';
const listeners = new Set<() => void>();
let current = read();

function read(): Session | null {
  try {
    const stored = localStorage.getItem(KEY);
    if (!stored) return null;
    const session = JSON.parse(stored) as Session;
    return new Date(session.expiresAt) > new Date() ? session : null;
  } catch {
    return null; // Storage blocked or corrupted: treat as signed out.
  }
}

function notify() {
  listeners.forEach((listener) => listener());
}

/** Null once the token has expired, so callers never send a token known to be dead. */
export function getSession(): Session | null {
  return current && new Date(current.expiresAt) > new Date() ? current : null;
}

export function setSession(session: Session | null): void {
  current = session;
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // Still signed in for this tab; it just won't survive a reload.
  }
  notify();
}

function subscribe(listener: () => void): () => void {
  // Signing out in one tab signs out the others.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== KEY && event.key !== null) return;
    current = read();
    listener();
  };
  listeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useSession(): Session | null {
  return useSyncExternalStore(subscribe, () => current);
}
