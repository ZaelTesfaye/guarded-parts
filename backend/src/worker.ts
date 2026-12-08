import 'reflect-metadata';
import type { BackupRun } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { copyFile, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DIR, backupKey, ensureBucket, rebuild, run, store } from './backup-store';
import { Audit, Db, Mailer } from './core';
import { encrypt, sha256 } from './crypto';

const db = new Db();
const audit = new Audit(db, new Mailer());

const HOUR = 3_600_000;
const days = (name: string, fallback: number) => Number(process.env[name] ?? fallback) * 24 * HOUR;
const KEEP_BACKUPS = days('BACKUP_KEEP_DAYS', 14);
const KEEP_LOGS = days('LOG_RETENTION_DAYS', 365);

const pgArgs = () => ['-h', process.env.PGHOST!, '-U', process.env.PGUSER!];

async function backup(job: BackupRun) {
  const work = await mkdtemp(join(tmpdir(), 'bk-'));
  try {
    const data = join(work, 'data');
    const args = [...pgArgs(), '-D', data, '--checkpoint=fast'];
    let parent: BackupRun | null = null;
    let type = job.type;
    if (type === 'incremental') {
      parent = await db.backupRun.findFirst({ where: { status: 'ok', type: { in: ['full', 'incremental'] } }, orderBy: { id: 'desc' } });
      if (parent) args.push(`--incremental=${join(DIR, `${parent.file}.manifest`)}`);
      else type = 'full';
    }
    await run('pg_basebackup', args);
    const tar = join(work, 'backup.tar.gz');
    await run('tar', ['-czf', tar, '-C', data, '.']);
    const sealed = encrypt(await readFile(tar), backupKey()); // encrypted before it leaves this container
    const file = `${new Date().toISOString().replace(/[:.]/g, '-')}-${type}.enc`;
    const offsite = await store({ file, type, parent: parent?.file ?? null, sha256: sha256(sealed) }, sealed);
    await copyFile(join(data, 'backup_manifest'), join(DIR, `${file}.manifest`));
    return { type, parentId: parent?.id ?? null, file, sha256: sha256(sealed), size: sealed.length, offsite, message: offsite ? 'Stored locally and offsite' : 'Stored locally only' };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** Rebuilds the newest backup chain from the offsite copy, starts it and queries it. */
async function restoreTest() {
  const work = await mkdtemp(join(tmpdir(), 'restore-'));
  const out = join(work, 'combined');
  let started = false;
  try {
    const count = await rebuild(work, out);
    await run('chmod', ['700', out]);
    await writeFile(join(out, 'pg_hba.conf'), 'local all all trust\n');
    await run('pg_ctl', ['-D', out, '-w', '-l', join(work, 'pg.log'), '-o', `-p 5499 -k ${work} -c listen_addresses= -c summarize_wal=off`, 'start']);
    started = true;
    const { stdout } = await run('psql', ['-h', work, '-p', '5499', '-U', process.env.PG_SUPERUSER ?? 'postgres', '-d', process.env.PGDATABASE!, '-tAc',
      'SELECT (SELECT count(*) FROM "Part"), (SELECT count(*) FROM "StockEntry"), (SELECT count(*) FROM "AuditLog")']);
    const [parts, entries, logs] = stdout.trim().split('|');
    return { message: `Restored ${count} backup(s): ${parts} parts, ${entries} stock entries, ${logs} log entries` };
  } finally {
    if (started) await run('pg_ctl', ['-D', out, '-m', 'immediate', 'stop']).catch(() => undefined);
    await rm(work, { recursive: true, force: true });
  }
}

async function processQueue() {
  const job = await db.backupRun.findFirst({ where: { status: 'queued' }, orderBy: { id: 'asc' } });
  if (!job) return;
  await db.backupRun.update({ where: { id: job.id }, data: { status: 'running' } });
  try {
    const result = job.type === 'restore-test' ? await restoreTest() : await backup(job);
    await db.backupRun.update({ where: { id: job.id }, data: { ...result, status: 'ok', finishedAt: new Date() } });
    await audit.record({ category: 'backup', action: job.type === 'restore-test' ? 'restore.test' : `backup.${job.type}`, detail: result });
  } catch (e) {
    const message = String((e as { stderr?: string }).stderr || (e as Error).message).slice(0, 500);
    await db.backupRun.update({ where: { id: job.id }, data: { status: 'failed', message, finishedAt: new Date() } });
    await audit.record({ category: 'backup', action: `backup.${job.type}`, result: 'failed', detail: { message } });
    await audit.alert('backup-failure', 'critical', `A ${job.type} job failed (job ${job.id}).`);
  }
}

async function schedule() {
  const due = async (type: string, every: number) => {
    const last = await db.backupRun.findFirst({ where: { type }, orderBy: { id: 'desc' } });
    return !last || Date.now() - last.createdAt.getTime() >= every;
  };
  if (await due('full', 24 * HOUR)) await db.backupRun.create({ data: { type: 'full' } });
  else if (await due('incremental', HOUR)) await db.backupRun.create({ data: { type: 'incremental' } });
  else if (await due('restore-test', 7 * 24 * HOUR)) await db.backupRun.create({ data: { type: 'restore-test' } });
}

/** Overwrite before unlinking. Media end-of-life is covered in docs/backup-and-recovery.md. */
async function shred(path: string) {
  const s = await stat(path).catch(() => null);
  if (!s) return;
  await writeFile(path, randomBytes(s.size));
  await rm(path);
}

async function housekeeping() {
  const newestFull = await db.backupRun.findFirst({ where: { status: 'ok', type: 'full' }, orderBy: { id: 'desc' } });
  const old = await db.backupRun.findMany({
    where: { status: 'ok', file: { not: null }, id: { lt: newestFull?.id ?? 0 }, createdAt: { lt: new Date(Date.now() - KEEP_BACKUPS) } },
  });
  for (const b of old) {
    for (const suffix of ['', '.manifest', '.json']) await shred(join(DIR, `${b.file}${suffix}`));
    await db.backupRun.update({ where: { id: b.id }, data: { status: 'disposed' } });
    await audit.record({ category: 'backup', action: 'backup.disposed', detail: { file: b.file } });
  }
  await db.rateHit.deleteMany({ where: { at: { lt: new Date(Date.now() - 24 * HOUR) }, NOT: { key: { startsWith: 'config:' } } } });
  await db.session.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 7 * 24 * HOUR) } } });
  await db.emailToken.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 24 * HOUR) } } });

  // Log retention: remove the oldest entries and remember where the chain now starts.
  const last = await db.auditLog.findFirst({ where: { at: { lt: new Date(Date.now() - KEEP_LOGS) } }, orderBy: { id: 'desc' } });
  if (last) {
    await db.$transaction([
      db.$executeRaw`SELECT set_config('guardedparts.retention', 'on', true)`,
      db.chainAnchor.upsert({ where: { id: 1 }, create: { id: 1, hash: last.hash }, update: { hash: last.hash } }),
      db.auditLog.deleteMany({ where: { id: { lte: last.id } } }),
    ]);
    await audit.record({ category: 'system', action: 'logs.retention', detail: { upTo: last.id } });
  }

  // Escalate alerts nobody acknowledged within 30 minutes to the administrators.
  const waiting = await db.alert.findMany({ where: { acknowledgedAt: null, escalatedAt: null, at: { lt: new Date(Date.now() - 30 * 60_000) } } });
  for (const a of waiting) {
    await audit.notify(['ADMIN'], `ESCALATION: unacknowledged ${a.severity} alert`, a.message);
    await db.alert.update({ where: { id: a.id }, data: { escalatedAt: new Date() } });
  }
}

async function main() {
  backupKey();
  await db.$connect();
  await db.backupRun.updateMany({ where: { status: 'running' }, data: { status: 'failed', message: 'Worker restarted' } });
  await audit.record({ category: 'system', action: 'worker.startup' });
  await ensureBucket();
  let tick = 0;
  for (;;) {
    try {
      if (tick % 12 === 0) {
        await schedule();
        await housekeeping();
      }
      await processQueue();
    } catch (e) {
      console.error(e);
    }
    tick++;
    await new Promise((r) => setTimeout(r, 5000));
  }
}

void main();
