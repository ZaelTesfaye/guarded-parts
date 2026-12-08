/** Disaster recovery: rebuild the database directory from the offsite copy. See scripts/restore.sh. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rebuild } from './backup-store';

async function main() {
  const target = process.argv[2];
  if (!target) throw new Error('Usage: node dist/restore.js <empty-directory>');
  const work = await mkdtemp(join(tmpdir(), 'dr-'));
  try {
    const { count, newest } = await rebuild(work, target);
    console.log(`Restored ${count} backup(s) into ${target}, up to ${newest}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

void main().catch((e) => {
  console.error((e as Error).message);
  process.exit(1);
});
