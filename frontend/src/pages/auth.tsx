import { startAuthentication } from '@simplewebauthn/browser';
import { ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { Form, PasswordField, Status, useAction } from '../ui';

const SITE_KEY = import.meta.env.VITE_RECAPTCHA_SITE_KEY as string | undefined;

async function captcha(action: string): Promise<string | undefined> {
  if (!SITE_KEY) return undefined;
  const w = window as any;
  if (!w.grecaptcha) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = `https://www.google.com/recaptcha/api.js?render=${encodeURIComponent(SITE_KEY)}`;
      s.onload = resolve;
      s.onerror = reject;
      document.head.append(s);
    });
  }
  await new Promise<void>((r) => w.grecaptcha.ready(r));
  return w.grecaptcha.execute(SITE_KEY, { action });
}

export function Gate({ title, intro, children }: { title: string; intro?: string; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | GuardedParts`; }, [title]);
  return (
    <main className="grid min-h-screen place-items-center p-4">
      <div className="w-full max-w-[400px] border border-t-[6px] border-line border-t-shelf bg-paper p-7">
        <p className="note mb-1">GuardedParts spare parts store</p>
        <h1 className="mb-2">{title}</h1>
        {intro && <p className="mb-4 text-mute">{intro}</p>}
        {children}
      </div>
    </main>
  );
}

export function SignIn({ notice }: { notice?: string }) {
  const go = useNavigate();
  return (
    <Gate title="Sign in">
      <Status done={notice} />
      <Form
        fields={[{ name: 'username', label: 'Username', autoComplete: 'username' }]}
        submit="Continue"
        reset={false}
        onSubmit={async (v) => {
          const r = await api.post('auth/login', v);
          go(r.next === 'code' ? '/code' : '/enroll');
        }}
      >
        <PasswordField label="Password" name="password" autoComplete="current-password" />
      </Form>
      <p className="mt-4 flex flex-wrap gap-4"><Link to="/forgot">Forgot your password?</Link><Link to="/register">Create an account</Link></p>
    </Gate>
  );
}

export function Code({ onDone }: { onDone: () => Promise<void> }) {
  const passkey = useAction();
  return (
    <Gate title="Enter your code" intro="Type the 6 digits from your authenticator app, or one of your backup codes.">
      <Form
        fields={[{ name: 'code', label: 'Code', autoComplete: 'one-time-code' }]}
        submit="Sign in"
        onSubmit={async (v) => {
          await api.post('auth/mfa/verify', v);
          await onDone();
        }}
      />
      <Status error={passkey.error} />
      <button className="btn-alt mt-3" disabled={passkey.busy} onClick={() => passkey.run(async () => {
        const optionsJSON = await api.post('auth/passkey/options');
        await api.post('auth/passkey/verify', await startAuthentication({ optionsJSON }));
        await onDone();
      })}>Use fingerprint or face</button>
      <p className="mt-4"><Link to="/lost">I lost my phone and backup codes</Link></p>
    </Gate>
  );
}

export function Enroll({ onDone }: { onDone: () => Promise<void> }) {
  const [setup, setSetup] = useState<{ qr: string; secret: string }>();
  const [codes, setCodes] = useState<string[]>();
  const action = useAction();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void action.run(async () => setSetup(await api.post('auth/mfa/setup')));
  }, []);

  if (codes)
    return (
      <Gate title="Save your backup codes" intro="Each code signs you in once if you lose your phone. They are shown only now.">
        <ul className="mb-4 grid grid-cols-2 gap-1 text-lg tabular-nums">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
        <button className="btn" onClick={() => void onDone()}>I have saved them</button>
      </Gate>
    );
  return (
    <Gate title="Set up two-step sign-in" intro="Scan this with Google Authenticator or a similar app, then enter the code it shows.">
      <Status error={action.error} />
      {setup && (
        <>
          <img src={setup.qr} alt="QR code for your authenticator app" className="mx-auto mb-2 w-44" />
          <p className="note mb-3 break-all">Cannot scan? Enter this key: {setup.secret}</p>
        </>
      )}
      <Form fields={[{ name: 'code', label: '6-digit code', autoComplete: 'one-time-code' }]} submit="Turn on two-step sign-in"
        onSubmit={async (v) => setCodes((await api.post('auth/mfa/verify', v)).backupCodes)} />
    </Gate>
  );
}

function Message({ title, intro, fields, path, submit, extra, children, body }: {
  title: string; intro: string; path: string; submit: string; children?: ReactNode;
  fields: { name: string; label: string; type?: string; autoComplete?: string; hint?: string; optional?: boolean }[];
  extra?: () => Promise<Record<string, unknown>>; body?: Record<string, unknown>;
}) {
  const [message, setMessage] = useState('');
  return (
    <Gate title={title} intro={intro}>
      {message ? <Status done={message} /> : (
        <Form fields={fields} submit={submit} reset={false} onSubmit={async (v) => {
          if (!v.code) delete v.code;
          setMessage((await api.post(path, { ...v, ...body, ...(await extra?.()) })).message);
        }}>{children}</Form>
      )}
      <p className="mt-4"><Link to="/">Back to sign in</Link></p>
    </Gate>
  );
}

export const Register = () => (
  <Message title="Create an account" intro="New accounts start with the Technician role." path="auth/register" submit="Create account"
    fields={[
      { name: 'fullName', label: 'Full name', autoComplete: 'name' },
      { name: 'username', label: 'Username', autoComplete: 'username', hint: 'Lower case letters, digits, dots or dashes.' },
      { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' },
    ]}
    extra={async () => ({ captcha: await captcha('register') })}>
    <PasswordField label="Password" name="password" meter autoComplete="new-password" />
  </Message>
);

export const Forgot = () => (
  <Message title="Reset your password" intro="We send a one-time link to your confirmed email." path="auth/password/forgot" submit="Send link"
    fields={[{ name: 'email', label: 'Email', type: 'email', autoComplete: 'email' }]} />
);

export const Lost = () => (
  <Message title="Recover two-step sign-in" intro="Confirm your password and we email you a reset link." path="auth/mfa/recover" submit="Send link"
    fields={[{ name: 'username', label: 'Username', autoComplete: 'username' }]}>
    <PasswordField label="Password" name="password" autoComplete="current-password" />
  </Message>
);

const useFragment = () => useState(() => window.location.hash.slice(1))[0];

export function Reset() {
  const token = useFragment();
  return (
    <Message title="Choose a new password" intro="All your signed-in devices will be signed out." path="auth/password/reset" submit="Change password"
      body={{ token }}
      fields={[{ name: 'code', label: 'Authenticator or backup code', optional: true, autoComplete: 'one-time-code', hint: 'Required if two-step sign-in is on.' }]}>
      <PasswordField label="New password" name="password" meter autoComplete="new-password" />
    </Message>
  );
}

export function Verify() {
  const token = useFragment();
  return <Message title="Confirm your email" intro="Press the button to activate your account." path="auth/verify-email" submit="Confirm email" body={{ token }} fields={[]} />;
}

export function MfaReset() {
  const token = useFragment();
  return <Message title="Remove two-step sign-in" intro="You will set it up again at your next sign-in." path="auth/mfa/reset" submit="Remove it" body={{ token }} fields={[]} />;
}

export function Caught() {
  const token = useFragment();
  useEffect(() => { if (token) void api.post('auth/phish-click', { token }).catch(() => {}); }, [token]);
  return (
    <Gate title="This was a practice phishing email">
      <p className="mb-3">Nothing happened to your account. A real attacker would now be asking for your password.</p>
      <ul className="mb-3 list-disc pl-5">
        <li>It rushed you with a threat and a deadline.</li>
        <li>It came from a generic “IT Support Team”.</li>
        <li>It asked you to confirm a password through a link.</li>
      </ul>
      <p>Next time, do not click. Report it to the Security Auditor.</p>
    </Gate>
  );
}
