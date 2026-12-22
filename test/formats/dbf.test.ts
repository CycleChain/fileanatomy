import { describe, expect, test } from 'bun:test';
import { dbf, dbfMatch } from '../../src/formats/dbf';
import { translator } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** A table of made-up bytes: columns as [name bytes, type, length, flags], then the records without their deletion flag. */
function table(ver: number, lang: number, cols: [number[] | string, string, number, number?][], recs: number[][], date = [126, 12, 11]) {
  const vfp = ver >= 0x30 && ver <= 0x32;
  const hl = 33 + 32 * cols.length + (vfp ? 263 : 0);
  const rl = 1 + cols.reduce((n, c) => n + c[2], 0);
  const b = new Uint8Array(hl + rl * recs.length + 1);
  const v = new DataView(b.buffer);
  b.set([ver, ...date]);
  v.setUint32(4, recs.length, true);
  v.setUint16(8, hl, true);
  v.setUint16(10, rl, true);
  b[29] = lang;
  cols.forEach(([name, type, len, flags = 0], i) => {
    const o = 32 + 32 * i;
    b.set(typeof name === 'string' ? new TextEncoder().encode(name) : name, o);
    b[o + 11] = type.charCodeAt(0);
    b[o + 16] = len;
    b[o + 18] = flags;
  });
  b[32 + 32 * cols.length] = 0x0d;
  recs.forEach((r, i) => b.set([0x20, ...r], hl + rl * i));
  b[b.length - 1] = 0x1a;
  return b;
}
const chars = (s: string) => [...s].map((c) => c.charCodeAt(0));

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

  test('text is decoded with the code page the header names', () => {
    const say = (lang: number, bytes: number[], ver = 0x30) => {
      const f = field(run(dbf, table(ver, lang, [['T', 'C', bytes.length]], [bytes])), 'T')!;
      return [f.val, /Code page not known; read as (.*)\./.exec(f.desc)?.[1]];
    };
    expect(say(0xc9, [0xcd, 0xc8, 0xc8, 0x20])).toEqual(['НИИ', undefined]);
    expect(say(0x03, [0xe9])).toEqual(['é', undefined]);
    expect(say(0x01, [0x81, 0xe1])).toEqual(['üß', undefined]); // 437
    expect(say(0x02, [0x9b, 0xd1])).toEqual(['øÐ', undefined]); // 850
    expect(say(0x64, [0x88, 0xa5])).toEqual(['łą', undefined]); // 852
    expect(say(0x65, [0x8f, 0xe0])).toEqual(['Пр', undefined]); // 866
    expect(say(0x66, [0x9b])).toEqual(['ø', undefined]); // 865
    expect(say(0x67, [0x8d])).toEqual(['Þ', undefined]); // 861
    expect(say(0x69, [0x92, 0xa2, 0x91])).toEqual(['łóę', undefined]); // Mazovia
    expect(say(0x6a, [0x80])).toEqual(['Α', undefined]); // 737
    expect(say(0x6b, [0x8d, 0x98, 0xa7])).toEqual(['ıİğ', undefined]); // 857
    expect(say(0x04, [0x8a])).toEqual(['ä', undefined]); // Macintosh
    expect(say(0x7a, [0xc4, 0xe3])).toEqual(['你', undefined]); // 936
    expect(say(0x7b, [0x82, 0xa0])).toEqual(['あ', undefined]); // 932
    // no code page, or one without a table here: the field says what was assumed
    expect(say(0, [0xd0, 0x98, 0x20], 3)).toEqual(['И', 'UTF-8']);
    expect(say(0, chars('caf\xe9'), 3)).toEqual(['café', 'Windows-1252']);
    expect(say(0x68, [0xe9], 3)).toEqual(['é', 'Windows-1252']);
    expect(say(0, chars('cafe'), 3)).toEqual(['cafe', undefined]);
  });

  test('old bytes after the zero byte of a name do not change how the name is read', () => {
    const m = run(dbf, table(0x03, 0, [[[0xc4, 0xb0, 0x4c, 0, 0xe9, 0x41], 'C', 1]], [[0x41]]));
    expect(field(m, 'Column name')!.val).toBe('İL');
  });
  test('a binary character column is not decoded', () => {
    const m = run(dbf, table(0x30, 0xc9, [['T', 'C', 2, 4], ['A', 'C', 2, 4]], [[0xcd, 0xc8, 0x61, 0x62]]));
    expect([field(m, 'T')?.val, field(m, 'A')?.val]).toEqual(['CD C8', 'ab']);
  });

  test('a year byte below 80 is a two-digit year of the 2000s', () => {
    const year = (y: number) => {
      const B = builder(translator('en'));
      const b = table(3, 0, [['A', 'C', 1]], [[65]], [y, 4, 28]);
      dbf(b, B);
      const m = B.done(b);
      return [m.fields.find((f) => f.name === 'Last update')?.val, m.tour!.map((s) => s.say).join(' ').match(/year (.*?), month/)?.[1]];
    };
    expect(year(15)).toEqual(['2015-04-28', '15 + 2000 = 2015']);
    expect(year(99)).toEqual(['1999-04-28', '99 + 1900 = 1999']);
    expect(year(118)).toEqual(['2018-04-28', '118 + 1900 = 2018']);
  });

  test('column names outside ASCII are recognised and decoded', () => {
    const utf8 = table(3, 0, [[[0xd0, 0x98, 0xd0, 0x9c, 0xd0, 0xaf], 'C', 4]], [chars('abcd')]);
    expect(dbfMatch(utf8)).toBe(true);
    expect(parse(utf8, 'en').fmt).toBe('dBASE DBF');
    expect(field(run(dbf, utf8), 'Column name')?.val).toBe('ИМЯ');
    const gbk = table(0x30, 0x7a, [[[0xc4, 0xe3], 'C', 4]], [chars('abcd')]);
    expect(dbfMatch(gbk)).toBe(true);
    expect(field(run(dbf, gbk), 'Column name')?.val).toBe('你');
    expect(field(run(dbf, gbk), 'Language driver')?.val).toBe('0x7A (Windows Simplified Chinese, code page 936)');
    utf8[32] = 0x31; // a digit first
    expect(dbfMatch(utf8)).toBe(false);
  });

  test('varchar and varbinary cells end where the null flags and their last byte say; the flags show as hex', () => {
    const cols: Parameters<typeof table>[2] = [['N', 'I', 4, 2], ['A', 'V', 5, 6], ['Q', 'Q', 4], ['B', 'V', 5], ['_NullFlags', '0', 1, 5]];
    // bits in column order: N null, A length, A null, Q length, B length
    const rec = (flags: number) => [1, 0, 0, 0, ...chars('abc  ').slice(0, 4), 3, 0xff, 7, 0, 2, ...chars('hello'), flags];
    const b = table(0x32, 3, cols, [rec(0b01010), rec(0)]);
    expect(dbfMatch(b)).toBe(true);
    const m = run(dbf, b);
    expectCoverage(m, b.length);
    const vals = (n: string) => m.fields.filter((f) => f.name === n).map((f) => f.val);
    expect(vals('A')).toEqual(['abc', 'abc \x03']);
    expect(vals('Q')).toEqual(['FF 07', 'FF 07 00 02']);
    expect(vals('B')).toEqual(['hello', 'hello']);
    expect(vals('_NullFlags')).toEqual(['0A', '00']);
    expect(m.fields.find((f) => f.name === 'A')?.desc).toContain('the real length, 3');
  });

  test('date-time cells keep their milliseconds', () => {
    const cell = (ms: number) => {
      const v = new DataView(new ArrayBuffer(8));
      v.setUint32(0, 2460000, true);
      v.setUint32(4, ms, true);
      return field(run(dbf, table(0x30, 3, [['T', 'T', 8]], [[...new Uint8Array(v.buffer)]])), 'T')?.val;
    };
    expect(cell(48938999)).toBe('2023-02-24 13:35:38.999');
    expect(cell(48939000)).toBe('2023-02-24 13:35:39');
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
