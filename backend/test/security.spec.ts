import { chainHash, decrypt, encrypt, firstBroken } from '../src/crypto';
import { can, passwordProblems, roleDecisionError } from '../src/policy';
import { csvCell, sniff } from '../src/stock';

beforeAll(() => {
  process.env.HMAC_KEY = Buffer.alloc(32, 1).toString('base64');
});

describe('password policy', () => {
  it('accepts a long mixed password', () => expect(passwordProblems('Tr7!vexed-Otter-lamp')).toEqual([]));
  it.each(['short1!A', 'alllowercase-123', 'MyPassword-2026!'])('rejects %s', (p) => expect(passwordProblems(p).length).toBeGreaterThan(0));
  it('rejects personal details', () => expect(passwordProblems('Samuel-2026-xyz!', ['samuel']).length).toBe(1));
});

describe('role based access', () => {
  it('keeps least privilege', () => {
    expect(can('TECHNICIAN', 'stock.move')).toBe(false);
    expect(can('ADMIN', 'stock.move')).toBe(false);
    expect(can('ADMIN', 'logs.read')).toBe(false);
    expect(can('AUDITOR', 'parts.write')).toBe(false);
    expect(can('STOREKEEPER', 'adjustment.decide')).toBe(false);
  });
  const req = { userId: 5, requesterId: 5, fromRole: 'TECHNICIAN' as const, toRole: 'MANAGER' as const };
  it('blocks self approval', () => expect(roleDecisionError({ id: 5, role: 'AUDITOR' }, req)).toMatch(/cannot decide/));
  it('needs an auditor for privileged roles', () => expect(roleDecisionError({ id: 1, role: 'ADMIN' }, req)).toMatch(/Auditor/));
  it('lets the auditor approve', () => expect(roleDecisionError({ id: 2, role: 'AUDITOR' }, req)).toBeNull());
});

describe('tamper evidence and encryption', () => {
  const fields = (r: { v: string }) => [r.v];
  const build = () => {
    let prev = '';
    return ['a', 'b', 'c'].map((v) => {
      const row = { v, prevHash: prev, hash: chainHash(prev, [v]) };
      prev = row.hash;
      return row;
    });
  };
  it('accepts an intact chain', () => expect(firstBroken(build(), fields)).toBe(-1));
  it('detects an edit', () => {
    const rows = build();
    rows[1].v = 'x';
    expect(firstBroken(rows, fields)).toBe(1);
  });
  it('detects a deletion', () => {
    const rows = build();
    rows.splice(1, 1);
    expect(firstBroken(rows, fields)).toBe(1);
  });
  it('rejects altered ciphertext', () => {
    const k = Buffer.alloc(32, 2);
    const c = encrypt(Buffer.from('secret'), k);
    expect(decrypt(c, k).toString()).toBe('secret');
    c[c.length - 1] ^= 1;
    expect(() => decrypt(c, k)).toThrow();
  });
});

describe('input and output handling', () => {
  it('checks upload content, not names', () => {
    expect(sniff(Buffer.from('%PDF-1.7'))?.ext).toBe('pdf');
    expect(sniff(Buffer.from('<html><script>'))).toBeNull();
  });
  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe('"\'=HYPERLINK(""x"")"');
    expect(csvCell(-3)).toBe('"-3"');
  });
});
