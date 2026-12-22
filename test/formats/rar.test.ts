import { describe, expect, test } from 'bun:test';
import { rar, rarEntries, rarMatch } from '../../src/formats/rar';
import { archiveEntries } from '../../src/core/archive';
import { crc32js } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('rar', () => {
  test('sample: RAR 5 signature, main header, file headers with data, end block', async () => {
    const b = await load('rar/sample.rar');
    expect(rarMatch(b)).toBe(true);
    const m = run(rar, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Signature', 'Main archive header', 'File header', 'File header', 'File header', 'End of archive']);
    expect(m.fields.filter((f) => f.name === 'Header CRC').every((f) => String(f.val).endsWith('valid'))).toBe(true);
    expect(field(m, 'Compression')?.val).toBe('v0, store, dict 128 KB');
    expect(field(m, 'Attributes')?.val).toBe('0x41ED · 040755');
    expect(m.fields.filter((f) => f.name === 'File data').map((f) => f.n)).toEqual([22, 25]);
  });

  test('contents: folders, names and sizes', async () => {
    const b = await load('rar/sample.rar');
    expect(archiveEntries('RAR', b)).toEqual(rarEntries(b));
    expect(rarEntries(b).map((e) => [e.path, e.size, e.dir])).toEqual([
      ['docs', 0, true],
      ['docs/notes.md', 22, false],
      ['hello.txt', 25, false],
    ]);
  });

  test('a bad header CRC and a RAR 4 archive', async () => {
    const b = (await load('rar/sample.rar')).slice();
    b[35] ^= 1;
    expect(run(rar, b).fields.filter((f) => f.name === 'Header CRC')[1]?.val).toMatch(/mismatch$/);
    // RAR 4: marker, main header (0x73), one stored file header (0x74), end (0x7b)
    const name = new TextEncoder().encode('a.txt');
    const fh = new Uint8Array(32 + name.length);
    const dv = new DataView(fh.buffer);
    fh[2] = 0x74;
    dv.setUint16(3, 0x8000, true);
    dv.setUint16(5, fh.length, true);
    dv.setUint32(7, 2, true);
    dv.setUint32(11, 2, true);
    fh[25] = 0x30;
    dv.setUint16(26, name.length, true);
    fh.set(name, 32);
    const r4 = new Uint8Array([...new TextEncoder().encode('Rar!'), 0x1a, 0x07, 0x00, 0, 0, 0x73, 0, 0, 13, 0, 0, 0, 0, 0, 0, 0, ...fh, 0x68, 0x69, 0, 0, 0x7b, 0, 0x40, 7, 0]);
    expect(rarMatch(r4)).toBe(true);
    const m = run(rar, r4);
    expectCoverage(m, r4.length);
    expect(field(m, 'Name')?.val).toBe('a.txt');
    expect(rarEntries(r4).map((e) => [e.path, e.size])).toEqual([['a.txt', 2]]);
  });

  test('matcher: RAR only', async () => {
    for (const f of FORMATS) if (f.key !== 'rar') expect(rarMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('rar/sample.rar');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(rar, b.subarray(0, n)), n);
    for (const c of mutations(b, 500)) {
      expectCoverage(run(rar, c), c.length);
      rarEntries(c);
    }
  });

  test('RAR 4: a header CRC that fails is damage; after encrypted headers nothing is read', async () => {
    const b = await load('rar/presets/rar4.rar');
    const check = (x: Uint8Array) => diagnose(parse(x), x, translator('en'));
    expect(check(b).status).toBe('healthy');
    const c = b.slice();
    c[96] ^= 1;
    expect(check(c)).toMatchObject({ status: 'broken', findings: [{ why: 'chk' }] });
    const main = [0, 0, 0x73, 0x80, 0, 13, 0, 0, 0, 0, 0, 0, 0];
    const sum = crc32js(new Uint8Array(main), 2, 13);
    main[0] = sum & 255;
    main[1] = (sum >> 8) & 255;
    const enc = new Uint8Array([...new TextEncoder().encode('Rar!'), 0x1a, 0x07, 0x00, ...main, ...Array.from({ length: 90 }, (_, i) => (i * 73 + 41) & 255)]);
    const m = run(rar, enc);
    expectCoverage(m, enc.length);
    expect(check(enc).status).toBe('healthy');
    expect(field(m, 'Unread data')).toMatchObject({ o: 20, n: 90 });
    expect(rarEntries(enc)).toEqual([]);
  });
});
