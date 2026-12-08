import { startRegistration } from '@simplewebauthn/browser';
import { useState } from 'react';
import { api } from '../api';
import { Dialog, Form, Page, PasswordField, Status, Table, roleName, useAction, useData, when } from '../ui';
import type { User } from '../main';

const roleOptions = Object.entries(roleName);
const can = (u: User, p: string) => u.permissions.includes(p);

function Act({ label, run, alt }: { label: string; run: () => Promise<unknown>; alt?: boolean }) {
  const a = useAction();
  return (
    <>
      <button className={alt ? 'btn-alt' : 'btn'} disabled={a.busy} onClick={() => a.run(run)}>{label}</button>
      <Status error={a.error} />
    </>
  );
}

export function Roles({ user }: { user: User }) {
  const { data, error, reload } = useData<any[]>('role-requests');
  const [asking, setAsking] = useState(false);
  return (
    <Page title="Role changes" actions={<button className="btn" onClick={() => setAsking(true)}>Request a role</button>}>
      <Status error={error} />
      <p className="note mb-3">You hold the {roleName[user.role]} role. Nobody can approve their own request; privileged roles need the Security Auditor.</p>
      <Table label="Role change requests" empty="No role change requests." head={['For', 'Change', 'Reason', 'Requested by', 'Status', 'Decided by', '']}
        rows={(data ?? []).map((r) => (
          <tr key={r.id}>
            <td>{r.user}</td>
            <td>{roleName[r.fromRole]} to {roleName[r.toRole]}</td>
            <td>{r.reason}</td>
            <td>{r.requester}</td>
            <td>{r.status.toLowerCase()}</td>
            <td>{r.decider ?? ''}</td>
            <td className="text-right">
              {r.canDecide && (
                <span className="flex justify-end gap-2">
                  <Act label="Approve" run={async () => { await api.post(`role-requests/${r.id}/decision`, { approve: true }); await reload(); }} />
                  <Act alt label="Decline" run={async () => { await api.post(`role-requests/${r.id}/decision`, { approve: false }); await reload(); }} />
                </span>
              )}
            </td>
          </tr>
        ))} />
      <Dialog title="Request a role" open={asking} onClose={() => { setAsking(false); void reload(); }}>
        <Form fields={[{ name: 'toRole', label: 'Role', options: roleOptions }, { name: 'reason', label: 'Why do you need it?', hint: 'At least 10 characters.' }]}
          submit="Send request" success="Sent for approval." onSubmit={(v) => api.post('role-requests', v)} />
      </Dialog>
    </Page>
  );
}

export function Users({ user }: { user: User }) {
  const { data, error, reload } = useData<any[]>('users');
  const campaign = useData(can(user, 'role.review') ? 'awareness' : null);
  const [target, setTarget] = useState<any>();
  const post = (path: string, body?: unknown) => async () => { await api.post(path, body); await reload(); };
  return (
    <Page title="Users and access">
      <Status error={error} />
      <p className="note mb-3">Each role is reviewed every 90 days. “Stale” means no sign-in for 90 days.</p>
      <Table label="Users" empty="Loading users…" head={['Name', 'Username', 'Role', 'Last sign-in', 'Two-step', 'State', '']}
        rows={(data ?? []).map((u) => {
          const locked = u.lockedUntil && new Date(u.lockedUntil) > new Date();
          return (
            <tr key={u.id}>
              <td>{u.fullName}</td>
              <td>{u.username}</td>
              <td>{roleName[u.role]}{u.reviewDue && <span className="block text-alarm">Review due</span>}</td>
              <td className="whitespace-nowrap">{when(u.lastLoginAt)}</td>
              <td>{u.totpEnabled ? 'On' : 'Not set up'}</td>
              <td>{!u.active ? 'Disabled' : locked ? 'Locked' : u.stale ? 'Stale' : 'Active'}</td>
              <td>
                {u.id !== user.id && (
                  <span className="flex flex-wrap justify-end gap-2">
                    {can(user, 'users.manage') && (
                      <>
                        <button className="btn-alt" onClick={() => setTarget(u)}>Change role</button>
                        {locked && <Act alt label="Unlock" run={post(`users/${u.id}/unlock`)} />}
                        <Act alt label={u.active ? 'Disable' : 'Enable'} run={post(`users/${u.id}/active`, { active: !u.active })} />
                        {!u.active && !u.username.startsWith('erased-') && (
                          <Act alt label="Erase personal data" run={async () => { if (confirm(`Permanently erase ${u.fullName}?`)) await post(`users/${u.id}/erase`)(); }} />
                        )}
                      </>
                    )}
                    {can(user, 'role.review') && u.active && (
                      <>
                        <Act alt label="Confirm role" run={post(`access-reviews/${u.id}`, { keep: true })} />
                        {u.role !== 'TECHNICIAN' && <Act alt label="Revoke role" run={post(`access-reviews/${u.id}`, { keep: false })} />}
                      </>
                    )}
                  </span>
                )}
              </td>
            </tr>
          );
        })} />
      {campaign.data && (
        <>
          <h2>Phishing awareness exercise</h2>
          <p className="mb-2">{campaign.data.clicked} of {campaign.data.sent} practice emails were clicked.</p>
          <Act label="Send practice emails" run={async () => { await api.post('awareness/campaign'); await campaign.reload(); }} />
        </>
      )}
      <Dialog title={`Change role: ${target?.fullName ?? ''}`} open={!!target} onClose={() => setTarget(undefined)}>
        <Form fields={[{ name: 'toRole', label: 'New role', options: roleOptions, value: target?.role }, { name: 'reason', label: 'Reason' }]}
          submit="Send for approval" success="Another person must approve it."
          onSubmit={(v) => api.post('role-requests', { ...v, userId: target.id })} />
      </Dialog>
    </Page>
  );
}

export function Logs() {
  const [category, setCategory] = useState('');
  const [who, setWho] = useState('');
  const [page, setPage] = useState(1);
  const { data, error } = useData(`logs?category=${category}&user=${encodeURIComponent(who)}&page=${page}`);
  const [result, setResult] = useState<any>();
  const check = useAction();
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / 50));
  return (
    <Page title="Audit log" actions={<button className="btn-alt" disabled={check.busy} onClick={() => check.run(async () => setResult(await api.get('logs/verify')))}>Check integrity</button>}>
      <Status error={error || check.error} />
      {result && (result.intact
        ? <Status done={`All ${result.checked} entries are intact.`} />
        : <Status error={`The log was altered. First broken entry: ${result.brokenAt}.`} />)}
      <div className="mb-3 flex flex-wrap gap-2">
        <select className="!w-48" aria-label="Category" value={category} onChange={(e) => { setCategory(e.target.value); setPage(1); }}>
          <option value="">All categories</option>
          {['auth', 'access', 'data', 'admin', 'system', 'backup'].map((c) => <option key={c}>{c}</option>)}
        </select>
        <input className="!w-56" aria-label="Filter by username" placeholder="Username" value={who} onChange={(e) => { setWho(e.target.value); setPage(1); }} />
      </div>
      <Table label="Audit log" empty="No entries match." head={['Time', 'User', 'Category', 'Action', 'Result', 'IP address', 'Detail']}
        rows={(data?.rows ?? []).map((r: any) => (
          <tr key={r.id}>
            <td className="whitespace-nowrap">{when(r.at)}</td>
            <td>{r.username}</td>
            <td>{r.category}</td>
            <td>{r.action}</td>
            <td className={r.result === 'ok' ? '' : 'font-bold text-alarm'}>{r.result}</td>
            <td>{r.ip}</td>
            <td className="note max-w-xs break-all">{r.detail === '{}' ? '' : r.detail}</td>
          </tr>
        ))} />
      <nav className="mt-3 flex items-center gap-3" aria-label="Pages">
        <button className="btn-alt" disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</button>
        <span>Page {page} of {pages}</span>
        <button className="btn-alt" disabled={page >= pages} onClick={() => setPage(page + 1)}>Older</button>
      </nav>
    </Page>
  );
}

export function Alerts() {
  const alerts = useData<any[]>('alerts');
  const trends = useData('security/trends');
  const rows: any[] = trends.data?.rows ?? [];
  const max = Math.max(1, ...rows.flatMap((x) => [x.failed, x.denied, x.changes]));
  return (
    <Page title="Security alerts">
      <Status error={alerts.error || trends.error} />
      <Table label="Alerts" empty="No alerts." head={['Time', 'Severity', 'Type', 'What happened', 'Handled', '']}
        rows={(alerts.data ?? []).map((a) => (
          <tr key={a.id}>
            <td className="whitespace-nowrap">{when(a.at)}</td>
            <td className={a.severity === 'medium' ? '' : 'font-bold text-alarm'}>{a.severity}</td>
            <td>{a.type}</td>
            <td>{a.message}</td>
            <td>{a.acknowledgedAt ? `by ${a.acknowledgedBy}` : a.escalatedAt ? 'Escalated' : 'Open'}</td>
            <td className="text-right">
              {!a.acknowledgedAt && <Act label="Acknowledge" run={async () => { await api.post(`alerts/${a.id}/acknowledge`); await alerts.reload(); }} />}
            </td>
          </tr>
        ))} />
      <h2>Last 14 days</h2>
      <Table label="Daily security trends" empty="No activity yet." head={['Day', 'Failed sign-ins', 'Access denied', 'Data and admin changes']}
        rows={rows.map((r) => (
          <tr key={r.day}>
            <td className="whitespace-nowrap">{r.day}</td>
            {[r.failed, r.denied, r.changes].map((v, i) => (
              <td key={i}>
                <span className="flex items-center gap-2">
                  <span className="w-10 text-right tabular-nums">{v}</span>
                  <span aria-hidden="true" className={`h-3 ${i < 2 ? 'bg-alarm' : 'bg-action'}`} style={{ width: `${(v / max) * 8}rem` }} />
                </span>
              </td>
            ))}
          </tr>
        ))} />
      <p className="note mt-3">Unacknowledged alerts are escalated to administrators after 30 minutes.</p>
    </Page>
  );
}

export function Backups() {
  const { data, error, reload } = useData<any[]>('backups');
  const queue = (type: string) => async () => { await api.post('backups', { type }); await reload(); };
  return (
    <Page title="Backups" actions={<button className="btn-alt" onClick={() => void reload()}>Refresh</button>}>
      <Status error={error} />
      <p className="note mb-3">Full daily, incremental hourly, restore test weekly. Copies are encrypted; the offsite copy cannot be changed for 30 days.</p>
      <div className="mb-3 flex flex-wrap gap-2">
        <Act label="Back up now (full)" run={queue('full')} />
        <Act alt label="Incremental now" run={queue('incremental')} />
        <Act alt label="Test a restore" run={queue('restore-test')} />
      </div>
      <Table label="Backup runs" empty="No backups yet." head={['Requested', 'Type', 'Status', 'Offsite', 'Size', 'Result', 'By']}
        rows={(data ?? []).map((b) => (
          <tr key={b.id}>
            <td className="whitespace-nowrap">{when(b.createdAt)}</td>
            <td>{b.type}</td>
            <td className={b.status === 'failed' ? 'font-bold text-alarm' : b.status === 'ok' ? 'text-good' : ''}>{b.status}</td>
            <td>{b.type === 'restore-test' ? '' : b.offsite ? 'Yes' : 'No'}</td>
            <td className="num whitespace-nowrap">{b.size ? `${(b.size / 1048576).toFixed(1)} MB` : ''}</td>
            <td className="note">{b.message}</td>
            <td>{b.requestedBy}</td>
          </tr>
        ))} />
    </Page>
  );
}

export function Account({ reloadUser }: { reloadUser: () => Promise<void> }) {
  const { data, error, reload } = useData('account');
  const [codes, setCodes] = useState<string[]>();
  const key = useAction();
  if (!data) return <Page title="Your account"><Status error={error} /></Page>;
  return (
    <Page title="Your account">
      <p>{data.user.username}, {data.user.email}, {roleName[data.user.role]}</p>
      <div className="grid gap-x-12 md:grid-cols-2">
        <section>
          <h2>Profile</h2>
          <Form fields={[{ name: 'fullName', label: 'Full name', value: data.user.fullName }]} submit="Save name" success="Saved." reset={false}
            onSubmit={async (v) => { await api.put('account/profile', v); await reloadUser(); }} />
          <h2>Password</h2>
          <Form fields={[]} submit="Change password" success="Password changed. Other devices were signed out." onSubmit={(v) => api.put('account/password', v)}>
            <PasswordField label="Current password" name="current" autoComplete="current-password" />
            <PasswordField label="New password" name="next" meter autoComplete="new-password" />
          </Form>
        </section>
        <section>
          <h2>Fingerprint or face</h2>
          <p className="mb-2">{data.passkeys.length ? `${data.passkeys.length} device(s) set up.` : 'Not set up.'} Your authenticator app always works as a fallback.</p>
          <button className="btn-alt" disabled={key.busy} onClick={() => key.run(async () => {
            const optionsJSON = await api.post('auth/passkey/register-options');
            await api.post('auth/passkey/register', await startRegistration({ optionsJSON }));
            await reload();
          }, 'Device added.')}>Add this device</button>
          <Status error={key.error} done={key.done} />
          <h2>Backup codes</h2>
          <p className="mb-2">{data.codesLeft} unused codes left.</p>
          <Act alt label="Make new codes" run={async () => { setCodes((await api.post('auth/mfa/backup-codes')).backupCodes); await reload(); }} />
          {codes && <ul className="mt-2 grid grid-cols-2 gap-1 tabular-nums">{codes.map((c) => <li key={c}>{c}</li>)}</ul>}
        </section>
      </div>
      <h2>Where you are signed in</h2>
      <Table label="Active sessions" empty="No sessions." head={['Device', 'IP address', 'Last active', '']}
        rows={data.sessions.map((s: any) => (
          <tr key={s.id}>
            <td className="note max-w-md truncate">{s.userAgent}</td>
            <td>{s.ip}</td>
            <td className="whitespace-nowrap">{when(s.lastSeenAt)}</td>
            <td className="text-right">
              {s.id === data.currentSession ? 'This device' : <Act alt label="Sign out" run={async () => { await api.del(`account/sessions/${s.id}`); await reload(); }} />}
            </td>
          </tr>
        ))} />
    </Page>
  );
}

const guidance: [string, string[]][] = [
  ['Phishing', ['Be wary of urgency, threats and unexpected links.', 'Check the sender and the address before typing a password.', 'GuardedParts never asks for your password or code by email.']],
  ['Passwords', ['Use a long passphrase you use nowhere else.', 'A password manager is safer than a notebook or a shared file.', 'Never share an account; every action is recorded against it.']],
  ['Two-step sign-in', ['Never read a code out to anyone.', 'Keep backup codes somewhere offline.', 'Report a lost phone the same day.']],
  ['Reporting an incident', ['Tell the Security Auditor at once if you clicked a bad link, lost a device or saw stock records you did not expect.', 'Do not delete emails or try to investigate yourself.', 'Reporting your own mistake quickly is always the right call.']],
  ['Acceptable use', ['Use GuardedParts only for store work.', 'Look up and export only what your task needs.', 'Sign out on shared computers.']],
];

export const Guidance = () => (
  <Page title="Security guidance">
    <div className="max-w-2xl">
      {guidance.map(([title, items]) => (
        <section key={title}>
          <h2>{title}</h2>
          <ul className="list-disc pl-5">{items.map((i) => <li key={i} className="mb-1">{i}</li>)}</ul>
        </section>
      ))}
    </div>
  </Page>
);
