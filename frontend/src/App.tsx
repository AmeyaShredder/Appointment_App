import { useQueryClient } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import type { Role } from './lib/operations';
import { useSession } from './lib/session';
import { AccountPage } from './pages/AccountPage';
import { AppointmentsPage } from './pages/AppointmentsPage';
import { DoctorPage } from './pages/DoctorPage';
import { DoctorsPage } from './pages/DoctorsPage';
import { LoginPage } from './pages/LoginPage';
import { SchedulePage } from './pages/SchedulePage';
import { SignupPage } from './pages/SignupPage';

export function App() {
  const session = useSession();
  const queryClient = useQueryClient();
  const { pathname } = useLocation();

  // One person's data must never show up for the next one on the same browser.
  const token = session?.token;
  useEffect(() => () => queryClient.removeQueries({ queryKey: ['mine'] }), [token, queryClient]);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would treat as a cleanup.
    void window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <Link className="brand" to="/">
          <img src="/favicon.svg" alt="" width="28" height="28" />
          Appointments
        </Link>
        <nav aria-label="Main">
          <NavLink to="/" end>
            Find a doctor
          </NavLink>
          {session?.role === 'DOCTOR' && <NavLink to="/schedule">My schedule</NavLink>}
          {session && <NavLink to="/appointments">My appointments</NavLink>}
          {session ? (
            <NavLink to="/account">Account</NavLink>
          ) : (
            <>
              <NavLink to="/login">Log in</NavLink>
              <NavLink to="/signup">Sign up</NavLink>
            </>
          )}
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<DoctorsPage />} />
          <Route path="/doctors/:id" element={<DoctorPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route
            path="/appointments"
            element={
              <SignedIn>
                <AppointmentsPage />
              </SignedIn>
            }
          />
          <Route
            path="/schedule"
            element={
              <SignedIn role="DOCTOR">
                <SchedulePage />
              </SignedIn>
            }
          />
          <Route
            path="/account"
            element={
              <SignedIn>
                <AccountPage />
              </SignedIn>
            }
          />
          <Route
            path="*"
            element={
              <>
                <title>Page not found</title>
                <h1>Page not found</h1>
                <p>
                  <Link to="/">Find a doctor</Link>
                </p>
              </>
            }
          />
        </Routes>
      </main>
    </>
  );
}

function SignedIn({ role, children }: { role?: Role; children: ReactNode }) {
  const session = useSession();
  const { pathname } = useLocation();
  if (!session) return <Navigate to={`/login?next=${encodeURIComponent(pathname)}`} replace />;
  if (role && session.role !== role) return <Navigate to="/" replace />;
  return children;
}
