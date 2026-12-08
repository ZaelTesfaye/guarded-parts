import '@fontsource/atkinson-hyperlegible/400.css';
import '@fontsource/atkinson-hyperlegible/700.css';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/barlow-semi-condensed/700.css';
import './index.css';
import { StrictMode, useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, lastRequestAt, setHooks } from './api';
import { Caught, Code, Enroll, Forgot, Lost, MfaReset, Register, Reset, SignIn, Verify } from './pages/auth';
import { Account, Alerts, Backups, Guidance, Logs, Roles, Users } from './pages/security';
import { BinCard, Parts, Reports, Requests, Today } from './pages/stock';
import { Dialog, Form, roleName } from './ui';

export interface User {
  id: number; username: string; fullName: string; email: string; role: string; permissions: string[];
}

const IDLE_MINUTES = 15;

/** Warns two minutes before the idle limit and keeps the server session alive while someone is working. */
function IdleWatch({ onExpire }: { onExpire: () => void }) {
  const [warning, setWarning] = useState(false);
  const active = useRef(Date.now());
  useEffect(() => {
    const touch = () => (active.current = Date.now());
    const events = ['keydown', 'pointerdown', 'scroll'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    const timer = setInterval(() => {
      const idle = (Date.now() - active.current) / 60_000;
      if (idle >= IDLE_MINUTES) onExpire();
      else setWarning(idle >= IDLE_MINUTES - 2);
      if (idle < 1 && Date.now() - lastRequestAt > 4 * 60_000) void api.get('account').catch(() => {});
    }, 15_000);
    return () => {
      clearInterval(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
    };
  }, [onExpire]);
  return (
    <Dialog title="Still there?" open={warning} onClose={() => setWarning(false)}>
      <p className="mb-3">You will be signed out in about two minutes.</p>
      <button className="btn" onClick={() => { active.current = Date.now(); setWarning(false); void api.get('account'); }}>Stay signed in</button>
    </Dialog>
  );
}

function Shell({ user, signOut, reload }: { user: User; signOut: () => void; reload: () => Promise<void> }) {
  const has = (p: string) => user.permissions.includes(p);
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  useEffect(() => { main.current?.focus(); }, [location.pathname]);
  const links: [string, string, boolean][] = [
    ['/', 'Today', true],
    ['/parts', 'Parts', has('parts.read')],
    ['/requests', 'Requests', has('parts.read')],
    ['/reports', 'Reports', has('reports.read')],
    ['/users', 'Users', has('users.read')],
    ['/roles', 'Role changes', true],
    ['/logs', 'Audit log', has('logs.read')],
    ['/alerts', 'Alerts', has('alerts.manage')],
    ['/backups', 'Backups', has('backups.manage')],
    ['/guidance', 'Guidance', true],
  ];
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only">Skip to content</a>
      <header className="flex flex-wrap items-stretch gap-x-1 bg-bar px-4 text-white md:px-6">
        <span className="font-sign py-3 pr-5 text-xl font-bold">GuardedParts</span>
        <nav aria-label="Main" className="flex flex-wrap">
          {links.filter((l) => l[2]).map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'}
              className={({ isActive }) => `border-b-4 px-3 pt-4 pb-2 no-underline max-sm:px-2 max-sm:pt-1 max-sm:pb-1 ${isActive ? 'border-shelf text-white' : 'border-transparent text-[#c9d1d8]'}`}>
              {label}
            </NavLink>
          ))}
        </nav>
        <span className="ml-auto flex items-center gap-4 py-2 text-[13px]">
          <Link to="/account" className="!text-white !no-underline">{user.fullName}, {roleName[user.role]}</Link>
          <button className="cursor-pointer text-[#c9d1d8] underline" onClick={signOut}>Sign out</button>
        </span>
      </header>
      <main id="main" ref={main} tabIndex={-1} className="mx-auto max-w-[1120px] px-4 pt-7 pb-14 !outline-none md:px-6">
        <Routes>
          <Route path="/" element={<Today user={user} />} />
          {has('parts.read') && <Route path="/parts" element={<Parts user={user} />} />}
          {has('parts.read') && <Route path="/parts/:id" element={<BinCard key={location.pathname} user={user} />} />}
          {has('parts.read') && <Route path="/requests" element={<Requests user={user} />} />}
          {has('reports.read') && <Route path="/reports" element={<Reports />} />}
          {has('users.read') && <Route path="/users" element={<Users user={user} />} />}
          <Route path="/roles" element={<Roles user={user} />} />
          {has('logs.read') && <Route path="/logs" element={<Logs />} />}
          {has('alerts.manage') && <Route path="/alerts" element={<Alerts />} />}
          {has('backups.manage') && <Route path="/backups" element={<Backups />} />}
          <Route path="/guidance" element={<Guidance />} />
          <Route path="/account" element={<Account reloadUser={reload} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}

/** Pages reached from an email link or before signing in. */
const OPEN = ['/register', '/forgot', '/lost', '/reset', '/verify', '/mfa-reset', '/caught'];

function App() {
  const [user, setUser] = useState<User | null>();
  const [notice, setNotice] = useState('');
  const [stepUp, setStepUp] = useState<(ok: boolean) => void>();
  const go = useNavigate();
  const { pathname } = useLocation();

  const load = useCallback(async () => {
    try {
      setUser((await api.get('account')).user);
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    setHooks({
      stepUp: () => new Promise<boolean>((resolve) => setStepUp(() => resolve)),
      signedOut: (message) => {
        setUser(null);
        if (message) setNotice(message);
      },
    });
    if (!OPEN.includes(window.location.pathname)) void load();
    else setUser(null);
  }, [load]);

  const enter = async () => { await load(); setNotice(''); go('/'); };
  const signOut = useCallback(async () => {
    await api.post('auth/logout').catch(() => {});
    setUser(null);
    go('/');
  }, [go]);
  const expire = useCallback(() => { setNotice('You were signed out after 15 minutes without activity.'); void signOut(); }, [signOut]);
  const finishStepUp = (ok: boolean) => { stepUp?.(ok); setStepUp(undefined); };

  if (user === undefined) return <p className="p-8" role="status">Loading…</p>;
  return (
    <>
      {user && !OPEN.includes(pathname) ? (
        <>
          <Shell user={user} signOut={() => void signOut()} reload={load} />
          <IdleWatch onExpire={expire} />
        </>
      ) : (
        <Routes>
          <Route path="/code" element={<Code onDone={enter} />} />
          <Route path="/enroll" element={<Enroll onDone={enter} />} />
          <Route path="/register" element={<Register />} />
          <Route path="/forgot" element={<Forgot />} />
          <Route path="/lost" element={<Lost />} />
          <Route path="/reset" element={<Reset />} />
          <Route path="/verify" element={<Verify />} />
          <Route path="/mfa-reset" element={<MfaReset />} />
          <Route path="/caught" element={<Caught />} />
          <Route path="*" element={<SignIn notice={notice} />} />
        </Routes>
      )}
      <Dialog title="Confirm it is you" open={!!stepUp} onClose={() => finishStepUp(false)}>
        <p className="mb-3">This action needs a fresh code from your authenticator app. Wait for a new code if you just used one.</p>
        <Form fields={[{ name: 'code', label: '6-digit code', autoComplete: 'one-time-code' }]} submit="Confirm"
          onSubmit={async (v) => { await api.post('auth/step-up', v); finishStepUp(true); }} />
      </Dialog>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
