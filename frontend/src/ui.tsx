import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { api } from './api';

export const when = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never';

export const roleName: Record<string, string> = {
  TECHNICIAN: 'Technician', STOREKEEPER: 'Storekeeper', MANAGER: 'Store Manager', ADMIN: 'System Administrator', AUDITOR: 'Security Auditor',
};

export function useData<T = any>(path: string | null) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    if (!path) return;
    try {
      setData(await api.get<T>(path));
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => { void load(); }, [load]);
  return { data, error, reload: load };
}

/** Runs one action at a time and keeps its outcome on screen. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const run = async (fn: () => Promise<unknown>, success = '') => {
    setBusy(true);
    setError('');
    setDone('');
    try {
      await fn();
      setDone(success);
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}

export function Status({ error, done }: { error?: string; done?: string }) {
  return (
    <div aria-live="polite">
      {error && <p role="alert" className="my-3 border border-alarm bg-paper px-3 py-2 text-alarm">{error}</p>}
      {done && <p className="my-3 border border-good bg-paper px-3 py-2 text-good">{done}</p>}
    </div>
  );
}

export function Page({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = typeof title === 'string' ? `${title} | GuardedParts` : 'GuardedParts'; }, [title]);
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <h1>{title}</h1>
        <div className="ml-auto flex flex-wrap gap-2">{actions}</div>
      </div>
      {children}
    </>
  );
}

export function Table({ head, rows, empty, label }: { head: ReactNode[]; rows: ReactNode; empty: string; label: string }) {
  const none = Array.isArray(rows) && rows.length === 0;
  return (
    <div className="overflow-x-auto border border-line bg-paper" role="region" aria-label={label} tabIndex={0}>
      {none ? (
        <p className="px-3 py-4 text-mute">{empty}</p>
      ) : (
        <table className="w-full border-collapse">
          <thead><tr>{head.map((h, i) => <th key={i} scope="col">{h || <span className="sr-only">Actions</span>}</th>)}</tr></thead>
          <tbody>{rows}</tbody>
        </table>
      )}
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: ReactNode; children: (id: string, hintId?: string) => ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="mb-3">
      <label htmlFor={id} className="mb-1 block text-sm font-bold">{label}</label>
      {children(id, hintId)}
      {hint && <div id={hintId} className="note mt-1">{hint}</div>}
    </div>
  );
}

export type Input = {
  name: string; label: string; type?: string; hint?: ReactNode; options?: [string, string][]; value?: string | number;
  optional?: boolean; autoComplete?: string; min?: number;
};

/** A labelled form built from a field list; values are validated again on the server. */
export function Form({ fields, submit, onSubmit, success, children, reset = true }: {
  fields: Input[]; submit: string; success?: string; children?: ReactNode; reset?: boolean;
  onSubmit: (values: Record<string, string>, form: HTMLFormElement) => Promise<unknown>;
}) {
  const action = useAction();
  async function handle(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const values = Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]));
    if ((await action.run(() => onSubmit(values, form), success)) && reset) form.reset();
  }
  return (
    <form onSubmit={handle} aria-busy={action.busy}>
      {fields.map((f) => (
        <Field key={f.name} label={f.label} hint={f.hint}>
          {(id, hintId) =>
            f.options ? (
              <select id={id} name={f.name} defaultValue={f.value} aria-describedby={hintId}>
                {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : (
              <input id={id} name={f.name} type={f.type ?? 'text'} defaultValue={f.value} required={!f.optional} min={f.min}
                step={f.type === 'number' ? 'any' : undefined} autoComplete={f.autoComplete ?? 'off'} aria-describedby={hintId} />
            )
          }
        </Field>
      ))}
      {children}
      <Status error={action.error} done={action.done} />
      <button className="btn mt-1" disabled={action.busy}>{action.busy ? 'Working…' : submit}</button>
    </form>
  );
}

/** Native dialog: focus is trapped, Escape closes and focus returns to the opener. */
export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose}>
      {open && (
        <>
          <h1 id={id} className="mb-3 !text-[22px]">{title}</h1>
          {children}
          <button type="button" className="btn-alt mt-3" onClick={onClose}>Close</button>
        </>
      )}
    </dialog>
  );
}

export function Passwordhints({ value }: { value: string }) {
  const checks: [string, boolean][] = [
    ['At least 12 characters', value.length >= 12],
    ['Upper and lower case letters', /[a-z]/.test(value) && /[A-Z]/.test(value)],
    ['A number', /\d/.test(value)],
    ['A symbol', /[^A-Za-z0-9]/.test(value)],
  ];
  return (
    <>
      <ul>{checks.map(([l, ok]) => <li key={l} className={ok ? 'text-good' : ''}>{ok ? 'Done: ' : 'Needed: '}{l}</li>)}</ul>
      <p>A sentence of four unrelated words is easy to remember. We also reject passwords found in known breaches.</p>
    </>
  );
}

export function PasswordField({ label, name, meter, autoComplete }: { label: string; name: string; meter?: boolean; autoComplete: string }) {
  const [v, setV] = useState('');
  return (
    <Field label={label} hint={meter ? <Passwordhints value={v} /> : undefined}>
      {(id, hintId) => (
        <input id={id} name={name} type="password" required maxLength={128} autoComplete={autoComplete} aria-describedby={hintId}
          onChange={(e) => setV(e.target.value)} />
      )}
    </Field>
  );
}
