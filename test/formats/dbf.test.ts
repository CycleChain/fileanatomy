import { describe, expect, test } from 'bun:test';
import { dbf, dbfMatch } from '../../src/formats/dbf';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);

describe('dbf', () => {
  test('sample: header, three column descriptors, three records (one deleted), end marker', async () => {
    const b = await load('dbf/sample.dbf');
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'Version')?.val).toBe('0x03 (dBASE III, no memo)');
    expect(field(m, 'Version')?.bits).toBeDefined();
    expect(field(m, 'Last update')?.val).toBe('2026-12-11');
    expect(field(m, 'Record count')?.val).toBe('3');
    expect(field(m, 'Header length')?.val).toBe('129 byte');
    expect(field(m, 'Record length')?.val).toBe('24 byte');
    expect(m.fields.filter((f) => f.name === 'Column name').map((f) => f.val)).toEqual(['NAME', 'COUNT', 'DATE']);
    expect(m.fields.filter((f) => f.name === 'Column type').map((f) => f.val)).toEqual(['C (character)', 'N (numeric)', 'D (date)']);
    expect(field(m, 'Header terminator')?.o).toBe(128);
    expect(names(m)).toEqual(['Header', 'Column 1: NAME', 'Column 2: COUNT', 'Column 3: DATE', 'Header terminator', 'Record 1', 'Record 2 (deleted)', 'Record 3', 'End of file']);
    expect(m.fields.filter((f) => f.name === 'Deletion flag').map((f) => f.val)).toEqual(['20 (active)', '2A (deleted)', '20 (active)']);
    expect(m.fields.filter((f) => f.name === 'NAME').map((f) => f.val)).toEqual(['Byte', 'Nibble', 'Word']);
    expect(m.fields.filter((f) => f.name === 'COUNT').map((f) => f.val)).toEqual(['42', '7', '128']);
    expect(m.fields.filter((f) => f.name === 'DATE').map((f) => f.val)).toEqual(['2026-12-11', '2026-01-01', '1983-06-07']);
    expect(field(m, 'End-of-file marker')?.o).toBe(201);
  });

  test('Visual FoxPro preset: typed binary columns and the 263-byte backlink', async () => {
    const b = await load('dbf/presets/vfp.dbf');
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Version')?.val).toBe('0x30 (Visual FoxPro)');
    expect(field(m, 'Language driver')?.val).toBe('0x03 (Windows ANSI, code page 1252)');
    expect(field(m, 'Database backlink')?.n).toBe(263);
    expect(m.fields.filter((f) => f.name === 'ID').map((f) => f.val)).toEqual(['1', '2']);
    expect(field(m, 'PRICE')?.val).toBe('19.9900');
    expect(field(m, 'STAMP')?.val).toBe('2026-12-11 09:30:00');
    expect(field(m, 'CODE')?.val).toBe('AX-100');
  });

  test('dBASE IV memo preset: memo flag, memo block numbers, logicals, decimals', async () => {
    const b = await load('dbf/presets/memo.dbf');
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Version')?.val).toBe('0x8B (dBASE IV, memo)');
    expect(m.fields.filter((f) => f.name === 'NOTES').map((f) => f.val)).toEqual(['block 1', 'no memo', 'block 3']);
    expect(m.fields.filter((f) => f.name === 'ACTIVE').map((f) => f.val)).toEqual(['T (true)', 'F (false)', '? (not set)']);
    expect(m.fields.filter((f) => f.name === 'RATE').map((f) => f.val)).toEqual(['1.50', '12.25', '0.00']);
  });

  test('empty table: header, descriptors and the end marker only', async () => {
    const b = await load('dbf/presets/empty.dbf');
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(names(m)).toEqual(['Header', 'Column 1: ID', 'Column 2: LABEL', 'Header terminator', 'End of file']);
  });

  test('record count is clamped to the file and the cut is reported', async () => {
    const b = (await load('dbf/sample.dbf')).slice();
    new DataView(b.buffer).setUint32(4, 1_000_000, true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'Deletion flag')).toHaveLength(3);
    expect(m.short).toBe(b.length);
  });

  test('appended bytes after the end marker are trailing data', async () => {
    const s = await load('dbf/sample.dbf');
    const b = new Uint8Array(s.length + 5);
    b.set(s);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(m.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('dbf/sample.dbf');
    const bad = (o: number, v: number) => {
      const c = s.slice();
      c[o] = v;
      return dbfMatch(c);
    };
    expect(bad(0, 0x07)).toBe(false); // unknown version
    expect(bad(2, 13)).toBe(false); // month 13
    expect(bad(3, 0)).toBe(false); // day 0
    expect(bad(8, 0x82)).toBe(false); // header length off by one
    expect(bad(10, 0x19)).toBe(false); // record length off by one
    expect(bad(0x2b, 0x5a)).toBe(false); // unknown column type
    expect(dbfMatch(s.subarray(0, 40))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'dbf') continue;
      expect(dbfMatch(await load(f.sample))).toBe(false);
    }
  });

  test('a 0x00 after the terminator counted in the header length still matches and maps as padding', async () => {
    const s = await load('dbf/sample.dbf');
    const b = new Uint8Array(s.length + 1);
    b.set(s.subarray(0, 129));
    b.set(s.subarray(129), 130);
    b[8] = 130;
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Header padding')?.o).toBe(129);
    expect(m.fields.filter((f) => f.name === 'NAME').map((f) => f.val)).toEqual(['Byte', 'Nibble', 'Word']);
    b[129] = 0x20;
    expect(dbfMatch(b)).toBe(false);
    expect(dbfMatch(new Uint8Array(512))).toBe(false);
    expect(dbfMatch(new Uint8Array(512).fill(0xff))).toBe(false);
    expect(dbfMatch(new TextEncoder().encode('NAME,COUNT,DATE\nByte,42,20261211\n'.repeat(20)))).toBe(false);
  });

  test('a zero-length column does not swallow the columns after it; FoxPro 2 gets no dBASE bit layout', async () => {
    const b = (await load('dbf/sample.dbf')).slice();
    b[0x50] = 0; // COUNT length 0
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'DATE').map((f) => [f.o, f.n])).toEqual([[140, 8], [164, 8], [188, 8]]);
    b[0] = 0xf5;
    expect(field(run(dbf, b), 'Version')?.bits).toBeUndefined();
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('dbf/sample.dbf');
    const en = run(dbf, b);
    const tr = run(dbf, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(field(tr, 'Sürüm')).toBeDefined();
    expect(tr.groups.map((g) => g.name)).toContain('Kayıt 2 (silinmiş)');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const s of ['dbf/sample.dbf', 'dbf/presets/vfp.dbf', 'dbf/presets/memo.dbf']) {
      const b = await load(s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(dbf, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(dbf, c), c.length);
    }
  });
});
