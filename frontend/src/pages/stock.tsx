import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Dialog, Form, Input, Page, Status, Table, useAction, useData, when } from '../ui';
import type { User } from '../main';

const can = (u: User, p: string) => u.permissions.includes(p);

function Decide({ path, reload }: { path: string; reload: () => void }) {
  const a = useAction();
  const send = (approve: boolean) => a.run(async () => { await api.post(path, { approve }); reload(); });
  return (
    <>
      <span className="flex justify-end gap-2">
        <button className="btn" disabled={a.busy} onClick={() => send(true)}>Approve</button>
        <button className="btn-alt" disabled={a.busy} onClick={() => send(false)}>Decline</button>
      </span>
      <Status error={a.error} />
    </>
  );
}

function Issue({ id, reload }: { id: number; reload: () => void }) {
  const a = useAction();
  return (
    <>
      <button className="btn" disabled={a.busy} onClick={() => a.run(async () => { await api.post(`requests/${id}/issue`); reload(); })}>Issue</button>
      <Status error={a.error} />
    </>
  );
}

const state: Record<string, string> = { PENDING: 'Waiting', APPROVED: 'Approved', DECLINED: 'Declined', ISSUED: 'Issued' };

function RequestTable({ user, rows, reload, empty }: { user: User; rows: any[]; reload: () => void; empty: string }) {
  return (
    <Table label="Part requests" empty={empty} head={['Part', 'Qty', 'Requested by', 'For', 'When', 'Status', '']}
      rows={rows.map((r) => (
        <tr key={r.id}>
          <td><Link to={`/parts/${r.partId}`}>{r.part?.name}</Link></td>
          <td className="num">{r.quantity}</td>
          <td>{r.requester}</td>
          <td>{r.purpose}</td>
          <td className="whitespace-nowrap">{when(r.createdAt)}</td>
          <td>{state[r.status]}</td>
          <td className="text-right">
            {r.status === 'PENDING' && can(user, 'request.decide') && <Decide path={`requests/${r.id}/decision`} reload={reload} />}
            {r.status === 'APPROVED' && can(user, 'request.issue') && <Issue id={r.id} reload={reload} />}
          </td>
        </tr>
      ))} />
  );
}

function AdjustmentTable({ user, rows, reload }: { user: User; rows: any[]; reload: () => void }) {
  return (
    <Table label="Stock adjustments" empty="No adjustments." head={['Part', 'Change', 'Reason', 'Requested by', 'Status', '']}
      rows={rows.map((r) => (
        <tr key={r.id}>
          <td><Link to={`/parts/${r.partId}`}>{r.part?.name}</Link></td>
          <td className="num">{r.delta > 0 ? `+${r.delta}` : r.delta}</td>
          <td>{r.reason}</td>
          <td>{r.requester}</td>
          <td>{state[r.status]}</td>
          <td className="text-right">
            {r.status === 'PENDING' && can(user, 'adjustment.decide') && <Decide path={`adjustments/${r.id}/decision`} reload={reload} />}
          </td>
        </tr>
      ))} />
  );
}

export function Requests({ user }: { user: User }) {
  const requests = useData<any[]>('requests');
  const adjustments = useData<any[]>(user.role === 'TECHNICIAN' ? null : 'adjustments');
  return (
    <Page title="Requests">
      <Status error={requests.error || adjustments.error} />
      <RequestTable user={user} rows={requests.data ?? []} reload={requests.reload} empty="No part requests yet. Open a part to request it." />
      {adjustments.data && (
        <>
          <h2>Stock adjustments</h2>
          <AdjustmentTable user={user} rows={adjustments.data} reload={adjustments.reload} />
        </>
      )}
    </Page>
  );
}

function LowStock({ parts }: { parts: any[] }) {
  return (
    <Table label="Parts below reorder level" empty="Every part is above its reorder level." head={['Shelf', 'Part', 'In stock', 'Reorder at', 'Supplier']}
      rows={parts.filter((p) => p.stock <= p.reorderLevel).map((p) => (
        <tr key={p.id}>
          <td><span className="loc">{p.location}</span></td>
          <td><Link to={`/parts/${p.id}`}>{p.name}</Link></td>
          <td className="num font-bold text-alarm">{p.stock}</td>
          <td className="num">{p.reorderLevel}</td>
          <td>{p.supplier?.name}</td>
        </tr>
      ))} />
  );
}

/** A work list: only what is waiting for this person. */
export function Today({ user }: { user: User }) {
  const stock = can(user, 'parts.read');
  const parts = useData<any[]>(stock ? 'parts' : null);
  const requests = useData<any[]>(stock ? 'requests' : null);
  const adjustments = useData<any[]>(can(user, 'adjustment.decide') ? 'adjustments' : null);
  const roles = useData<any[]>('role-requests');
  const alerts = useData<any[]>(can(user, 'alerts.manage') ? 'alerts' : null);
  const waiting = (requests.data ?? []).filter((r) =>
    user.role === 'MANAGER' ? r.status === 'PENDING' : user.role === 'STOREKEEPER' ? r.status === 'APPROVED' : true,
  );
  const open = (alerts.data ?? []).filter((a) => !a.acknowledgedAt);
  const decisions = (roles.data ?? []).filter((r) => r.canDecide);
  const title = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <Page title={title}>
      <Status error={parts.error || requests.error || roles.error || alerts.error} />
      {stock && (
        <>
          <h2>{user.role === 'MANAGER' ? 'Waiting for your approval' : user.role === 'STOREKEEPER' ? 'Approved, ready to issue' : 'Your requests'}</h2>
          <RequestTable user={user} rows={waiting} reload={() => { void requests.reload(); void parts.reload(); }} empty="Nothing waiting." />
          {adjustments.data && (
            <>
              <h2>Adjustments to approve</h2>
              <AdjustmentTable user={user} rows={adjustments.data.filter((a) => a.status === 'PENDING')} reload={() => { void adjustments.reload(); void parts.reload(); }} />
            </>
          )}
          <h2>Below reorder level</h2>
          <LowStock parts={parts.data ?? []} />
        </>
      )}
      {can(user, 'role.decide') && (
        <p className="mt-6"><Link to="/roles">{decisions.length} role change request(s) waiting for you</Link></p>
      )}
      {alerts.data && (
        <>
          <h2>Unacknowledged security alerts</h2>
          <Table label="Open alerts" empty="No open alerts." head={['Time', 'Severity', 'What happened']}
            rows={open.map((a) => (
              <tr key={a.id}><td className="whitespace-nowrap">{when(a.at)}</td><td>{a.severity}</td><td><Link to="/alerts">{a.message}</Link></td></tr>
            ))} />
        </>
      )}
    </Page>
  );
}

const partFields = (p?: any): Input[] => [
  { name: 'partNumber', label: 'Part number', value: p?.partNumber },
  { name: 'name', label: 'Name', value: p?.name },
  { name: 'category', label: 'Category', value: p?.category },
  { name: 'unit', label: 'Unit', value: p?.unit ?? 'piece' },
  { name: 'price', label: 'Unit price (ETB)', type: 'number', min: 0, value: p ? Number(p.price) : undefined },
  { name: 'location', label: 'Shelf', value: p?.location, hint: 'Format A-03-2' },
  { name: 'reorderLevel', label: 'Reorder at', type: 'number', min: 0, value: p?.reorderLevel },
  { name: 'supplier', label: 'Supplier', value: p?.supplier?.name, optional: true },
];
const toPart = (v: Record<string, string>) => ({ ...v, price: Number(v.price), reorderLevel: Number(v.reorderLevel) });

export function Parts({ user }: { user: User }) {
  const { data, error } = useData<any[]>('parts');
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const go = useNavigate();
  const found = (data ?? []).filter((p) => `${p.name} ${p.partNumber} ${p.location}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Page title="Parts" actions={can(user, 'parts.write') && <button className="btn" onClick={() => setAdding(true)}>Add part</button>}>
      <Status error={error} />
      <input className="mb-3 max-w-md" aria-label="Search parts" placeholder="Search by name, part number or shelf" value={q} onChange={(e) => setQ(e.target.value)} />
      <Table label="Parts" empty={data ? 'No part matches that search.' : 'Loading parts…'} head={['Shelf', 'Part number', 'Name', 'In stock', 'Unit']}
        rows={found.map((p) => (
          <tr key={p.id}>
            <td><span className="loc">{p.location}</span></td>
            <td className="whitespace-nowrap">{p.partNumber}</td>
            <td><Link to={`/parts/${p.id}`}>{p.name}</Link></td>
            <td className={`num ${p.stock <= p.reorderLevel ? 'font-bold text-alarm' : ''}`}>{p.stock}{p.stock === 0 ? ', out' : p.stock <= p.reorderLevel ? ', low' : ''}</td>
            <td>{p.unit}</td>
          </tr>
        ))} />
      <Dialog title="Add part" open={adding} onClose={() => setAdding(false)}>
        <Form fields={partFields()} submit="Add part" onSubmit={async (v) => go(`/parts/${(await api.post('parts', toPart(v))).id}`)} />
      </Dialog>
    </Page>
  );
}

const kinds: Record<string, string> = { RECEIVE: 'Received', ISSUE: 'Issued', RETURN: 'Returned', ADJUST: 'Count correction' };

export function BinCard({ user }: { user: User }) {
  const { id } = useParams();
  const { data, error, reload } = useData(`parts/${id}`);
  const [open, setOpen] = useState<'' | 'RECEIVE' | 'RETURN' | 'adjust' | 'request' | 'edit' | 'file'>('');
  const file = useAction();
  if (!data) return <Page title="Bin card"><Status error={error} /><p>{error ? '' : 'Loading…'}</p></Page>;
  const { part, entries } = data;
  const close = () => { setOpen(''); void reload(); };
  const low = part.stock <= part.reorderLevel;
  const quantity: Input = { name: 'quantity', label: 'Quantity', type: 'number', min: 1 };
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-5">
        <span className="loc !px-4 !py-1.5 !text-[34px]">{part.location}</span>
        <div>
          <h1>{part.name}</h1>
          <p className="note">{part.partNumber}{part.supplier ? `, ${part.supplier.name}` : ''}</p>
        </div>
        <div className="ml-auto text-right">
          <p className={`font-sign text-[44px] font-bold leading-none tabular-nums ${low ? 'text-alarm' : ''}`}>{part.stock}</p>
          <p className="note">in stock, reorder at {part.reorderLevel}</p>
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        {can(user, 'request.create') && <button className="btn" onClick={() => setOpen('request')}>Request this part</button>}
        {can(user, 'stock.move') && <button className="btn" onClick={() => setOpen('RECEIVE')}>Receive stock</button>}
        {can(user, 'stock.move') && <button className="btn-alt" onClick={() => setOpen('RETURN')}>Return</button>}
        {can(user, 'adjustment.request') && <button className="btn-alt" onClick={() => setOpen('adjust')}>Request adjustment</button>}
        {can(user, 'parts.write') && <button className="btn-alt" onClick={() => setOpen('edit')}>Edit details</button>}
        {can(user, 'parts.write') && <button className="btn-alt" onClick={() => setOpen('file')}>Attach datasheet</button>}
        {part.fileName && <button className="btn-alt" onClick={() => file.run(() => api.download(`parts/${id}/file`, part.fileName))}>Download datasheet</button>}
      </div>
      <Status error={error || file.error} />
      <Table label="Stock history" empty="No stock has moved yet." head={['Date', 'What happened', 'Reference', 'In', 'Out', 'Balance', 'By', 'Record']}
        rows={entries.map((e: any) => (
          <tr key={e.id}>
            <td className="whitespace-nowrap">{when(e.at)}</td>
            <td>{kinds[e.kind]}: {e.note}</td>
            <td className="whitespace-nowrap">{e.reference}</td>
            <td className="num border-l border-line">{e.delta > 0 ? e.delta : ''}</td>
            <td className="num border-l border-line">{e.delta < 0 ? -e.delta : ''}</td>
            <td className="num font-sign border-l border-line text-xl font-bold">{e.balance}</td>
            <td>{e.username}</td>
            <td className={e.verified ? 'text-good' : 'font-bold text-alarm'}>{e.verified ? 'Verified' : 'Seal broken'}</td>
          </tr>
        ))} />
      <p className="note mt-2">Entries cannot be edited or deleted. To fix a mistake, request an adjustment.</p>

      <Dialog title="Request this part" open={open === 'request'} onClose={close}>
        <Form fields={[quantity, { name: 'purpose', label: 'What is it for?' }]} submit="Send request" success="Request sent to the Store Manager."
          onSubmit={(v) => api.post('requests', { partId: part.id, quantity: Number(v.quantity), purpose: v.purpose })} />
      </Dialog>
      <Dialog title={open === 'RETURN' ? 'Return to stock' : 'Receive stock'} open={open === 'RECEIVE' || open === 'RETURN'} onClose={close}>
        <Form fields={[quantity, { name: 'note', label: 'Note' }, { name: 'reference', label: 'Reference', optional: true }]}
          submit={open === 'RETURN' ? 'Record return' : 'Record receipt'} success="Recorded on the bin card."
          onSubmit={(v) => api.post(`parts/${id}/movements`, { ...v, kind: open, quantity: Number(v.quantity) })} />
      </Dialog>
      <Dialog title="Request adjustment" open={open === 'adjust'} onClose={close}>
        <Form fields={[{ name: 'delta', label: 'Change', type: 'number', hint: 'Use a minus sign to reduce stock.' }, { name: 'reason', label: 'Reason' }]}
          submit="Send for approval" success="Sent to the Store Manager."
          onSubmit={(v) => api.post('adjustments', { partId: part.id, delta: Number(v.delta), reason: v.reason })} />
      </Dialog>
      <Dialog title="Edit details" open={open === 'edit'} onClose={close}>
        <Form fields={partFields(part)} submit="Save changes" success="Saved." reset={false} onSubmit={(v) => api.put(`parts/${id}`, toPart(v))} />
      </Dialog>
      <Dialog title="Attach datasheet" open={open === 'file'} onClose={close}>
        <Form fields={[{ name: 'file', label: 'PNG, JPEG or PDF, up to 2 MB', type: 'file' }]} submit="Upload" success="Uploaded."
          onSubmit={(_, form) => api.post(`parts/${id}/file`, new FormData(form))} />
      </Dialog>
    </>
  );
}

export function Reports() {
  const parts = useData<any[]>('parts');
  const a = useAction();
  const value = (parts.data ?? []).reduce((s, p) => s + Number(p.price) * p.stock, 0);
  return (
    <Page title="Reports">
      <Status error={parts.error || a.error} />
      <p className="mb-4">Stock on hand is worth <b>ETB {value.toLocaleString('en-GB', { maximumFractionDigits: 2 })}</b>. Every export is written to the audit log.</p>
      <div className="mb-2 flex flex-wrap gap-2">
        <button className="btn" onClick={() => a.run(() => api.download('reports/stock.csv?kind=stock', 'stock.csv'))}>Export stock list</button>
        <button className="btn-alt" onClick={() => a.run(() => api.download('reports/stock.csv?kind=movements', 'movements.csv'))}>Export movement history</button>
      </div>
      <h2>Below reorder level</h2>
      <LowStock parts={parts.data ?? []} />
    </Page>
  );
}
