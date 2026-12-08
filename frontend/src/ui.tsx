import { Check, CircleAlert, CircleCheck, Search, X } from 'lucide-react';
import { FormEvent, ReactNode, useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from './api';

export const when = (v: string | null | undefined) =>
  v ? new Date(v).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'Never';

export const money = (v: number) => `ETB ${v.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;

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
      {error && (
        <p role="alert" className="my-3 flex items-start gap-2.5 rounded-control bg-bad-soft px-3.5 py-2.5 font-medium text-bad">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{error}
        </p>
      )}
      {done && (
        <p className="my-3 flex items-start gap-2.5 rounded-control bg-good-soft px-3.5 py-2.5 font-medium text-good">
          <CircleCheck aria-hidden="true" className="mt-0.5 size-4 shrink-0" />{done}
        </p>
      )}
    </div>
  );
}

export function Page({ title, intro, actions, children }: { title: string; intro?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => { document.title = `${title} | GuardedParts`; }, [title]);
  return (
    <>
      <div className="mb-6 flex flex-wrap items-end gap-4">
        <div>
          <h1>{title}</h1>
          {intro && <p className="mt-1 text-mute">{intro}</p>}
        </div>
        <div className="ml-auto flex flex-wrap gap-2">{actions}</div>
      </div>
      {children}
    </>
  );
}

export function Card({ title, aside, children, className = '', flush }: {
  title?: string; aside?: ReactNode; children: ReactNode; className?: string; flush?: boolean;
}) {
  return (
    <section className={`card min-w-0 ${className}`}>
      {title && (
        <header className="flex flex-wrap items-center gap-3 px-5 pt-4 pb-3">
          <h2>{title}</h2>
          <div className="ml-auto text-[13px] text-mute">{aside}</div>
        </header>
      )}
      <div className={flush ? '' : `px-5 pb-5 ${title ? '' : 'pt-5'}`}>{children}</div>
    </section>
  );
}

export type Tone = 'neutral' | 'brand' | 'good' | 'warn' | 'bad';
const tones: Record<Tone, string> = {
  neutral: 'bg-raised text-mute ring-1 ring-inset ring-line',
  brand: 'bg-brand-soft text-brand',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
};

export function Badge({ tone = 'neutral', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap ${tones[tone]}`}>
      {icon && <span aria-hidden="true" className="*:size-3.5">{icon}</span>}
      {children}
    </span>
  );
}

export function Stat({ label, value, note, icon, tone = 'brand', to }: {
  label: string; value: ReactNode; note?: ReactNode; icon: ReactNode; tone?: Tone; to?: string;
}) {
  const body = (
    <>
      <span aria-hidden="true" className={`grid size-10 place-items-center rounded-xl *:size-5 ${tones[tone]}`}>{icon}</span>
      <span className="mt-4 block text-[13px] text-mute">{label}</span>
      <span className="nums block text-xl leading-tight sm:text-[1.7rem] font-semibold tracking-tight">{value}</span>
      {note && <span className="mt-0.5 block text-xs text-mute">{note}</span>}
    </>
  );
  return to
    ? <Link to={to} className="card block p-5 text-ink no-underline transition-colors hover:border-brand">{body}</Link>
    : <div className="card p-5">{body}</div>;
}

export const Stats = ({ children }: { children: ReactNode }) =>
  <div className="mb-5 grid grid-cols-2 gap-3 sm:gap-5 xl:grid-cols-4">{children}</div>;

export function Avatar({ name, size = 'md' }: { name: string; size?: 'sm' | 'md' | 'lg' }) {
  const initials = name.split(/[ .]+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const box = size === 'sm' ? 'size-7 text-[11px]' : size === 'lg' ? 'size-14 text-lg' : 'size-9 text-xs';
  return (
    <span aria-hidden="true" className={`grid shrink-0 place-items-center rounded-full font-bold text-white ${box}`}
      style={{ background: `hsl(${hue} 55% 28%)` }}>{initials}</span>
  );
}

export function Empty({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-10 text-center text-mute">
      <span aria-hidden="true" className="grid size-11 place-items-center rounded-full bg-raised *:size-5">{icon ?? <Check />}</span>
      <p className="max-w-xs">{children}</p>
    </div>
  );
}

export type Column = string | { label: string; className: string };

export function Table({ head, rows, empty, label }: { head: Column[]; rows: ReactNode[]; empty: string; label: string }) {
  if (rows.length === 0) return <Empty>{empty}</Empty>;
  return (
    <div className="overflow-x-auto rounded-b-card" role="region" aria-label={label} tabIndex={0}>
      <table className="data-table">
        <thead>
          <tr>
            {head.map((h, i) => {
              const c = typeof h === 'string' ? { label: h, className: '' } : h;
              return <th key={i} scope="col" className={c.className}>{c.label || <span className="sr-only">Actions</span>}</th>;
            })}
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, options, label }: {
  value: T; onChange: (v: T) => void; options: [T, string, number?][]; label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-control border border-line bg-surface p-1">
      {options.map(([v, text, count]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}
          className={`flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap transition-colors ${value === v ? 'bg-brand text-on-brand' : 'text-mute hover:text-ink'}`}>
          {text}
          {count !== undefined && <span className={`nums ${value === v ? '' : 'opacity-90'}`}>{count}</span>}
        </button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, label, placeholder }: { value: string; onChange: (v: string) => void; label: string; placeholder: string }) {
  return (
    <div className="relative w-full max-w-sm">
      <Search aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-mute" />
      <input className="!pl-10" type="search" aria-label={label} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Field({ label, hint, aside, children }: {
  label: string; hint?: ReactNode; aside?: ReactNode; children: (id: string, hintId?: string) => ReactNode;
}) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="mb-4">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] font-semibold">{label}</label>
        {aside}
      </div>
      {children(id, hintId)}
      {hint && <div id={hintId} className="mt-1.5 text-xs text-mute">{hint}</div>}
    </div>
  );
}

export type Input = {
  name: string; label: string; type?: string; hint?: ReactNode; options?: [string, string][]; value?: string | number;
  optional?: boolean; autoComplete?: string; min?: number; code?: boolean; placeholder?: string;
};

/** A labelled form built from a field list; values are validated again on the server. */
export function Form({ fields, submit, onSubmit, success, children, reset = true, wide }: {
  fields: Input[]; submit: string; success?: string; children?: ReactNode; reset?: boolean; wide?: boolean;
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
      <div className={fields.length > 5 ? 'grid gap-x-4 sm:grid-cols-2' : undefined}>
      {fields.map((f) => (
        <Field key={f.name} label={f.label} hint={f.hint}>
          {(id, hintId) =>
            f.options ? (
              <select id={id} name={f.name} defaultValue={f.value} aria-describedby={hintId}>
                {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : (
              <input id={id} name={f.name} type={f.type ?? 'text'} defaultValue={f.value} required={!f.optional} min={f.min}
                placeholder={f.placeholder} step={f.type === 'number' ? 'any' : undefined} autoComplete={f.autoComplete ?? 'off'}
                aria-describedby={hintId} className={f.code ? 'nums !py-3 text-center !text-2xl font-semibold tracking-[0.35em]' : undefined} />
            )
          }
        </Field>
      ))}
      </div>
      {children}
      <Status error={action.error} done={action.done} />
      <button className={`btn mt-1 ${wide ? 'w-full !py-3' : ''}`} disabled={action.busy}>{action.busy ? 'Working…' : submit}</button>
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
        <div className="p-6">
          <div className="mb-4 flex items-start gap-3">
            <h2 id={id} className="!text-lg">{title}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="ml-auto grid size-8 place-items-center rounded-lg text-mute hover:bg-raised hover:text-ink">
              <X aria-hidden="true" className="size-4" />
            </button>
          </div>
          {children}
        </div>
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
  const score = checks.filter(([, ok]) => ok).length;
  const colour = score === 4 ? 'bg-good' : score >= 2 ? 'bg-amber' : 'bg-bad';
  return (
    <>
      <div aria-hidden="true" className="mb-2 grid grid-cols-4 gap-1.5">
        {checks.map((_, i) => <span key={i} className={`h-1.5 rounded-full ${value && i < score ? colour : 'bg-line'}`} />)}
      </div>
      <ul className="grid gap-x-4 sm:grid-cols-2">
        {checks.map(([l, ok]) => (
          <li key={l} className={`flex items-center gap-1.5 ${ok ? 'text-good' : ''}`}>
            {ok ? <Check aria-hidden="true" className="size-3.5" /> : <span aria-hidden="true" className="mx-1 size-1.5 rounded-full bg-edge" />}
            <span><span className="sr-only">{ok ? 'Done: ' : 'Needed: '}</span>{l}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5">Four unrelated words are easy to remember. Passwords found in known breaches are refused.</p>
    </>
  );
}

export function PasswordField({ label, name, meter, autoComplete }: { label: string; name: string; meter?: boolean; autoComplete: string }) {
  const [v, setV] = useState('');
  const [show, setShow] = useState(false);
  return (
    <Field label={label} hint={meter ? <Passwordhints value={v} /> : undefined}
      aside={<button type="button" className="text-xs font-semibold text-brand" aria-pressed={show} onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'}</button>}>
      {(id, hintId) => (
        <input id={id} name={name} type={show ? 'text' : 'password'} required maxLength={128} autoComplete={autoComplete} aria-describedby={hintId}
          onChange={(e) => setV(e.target.value)} />
      )}
    </Field>
  );
}
