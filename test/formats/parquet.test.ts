import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { crc32 } from '../../src/core/bytes';
import { builder } from '../../src/core/model';
import type { Model } from '../../src/core/model';
import { parquet, parquetMatch } from '../../src/formats/parquet';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.parquet', ...['nested', 'encrypted', 'damaged', 'cut'].map((f) => `presets/${f}.parquet`)].map((f) => 'parquet/' + f);
const check = (b: Uint8Array) => diagnose(run(parquet, b), b, translator('en'));
const group = (m: Model, name: string) => { const g = m.groups.filter((x) => x.name === name); return g.flatMap((x) => x.fs.map((i) => m.fields[i]!)); };
const vals = (m: Model, g: string, name: RegExp) => group(m, g).filter((f) => name.test(f.name)).map((f) => f.val);

// a small Thrift compact writer, so that a test can say what is in a file
const varint = (n: number) => { const o: number[] = []; for (; n > 127; n = Math.floor(n / 128)) o.push((n % 128) | 128); return [...o, n]; };
const int = (n: number) => varint(n < 0 ? -2 * n - 1 : 2 * n);
const txt = (s: string | number[]) => { const b = typeof s === 'string' ? [...Buffer.from(s)] : s; return [...varint(b.length), ...b]; };
type F = [id: number, type: number, bytes: number[]];
const [I32, I64, BIN, LIST, STRUCT] = [5, 6, 8, 9, 12];
const st = (...f: F[]) => { let last = 0; return [...f.flatMap(([id, ty, b]) => { const h = [((id - last) << 4) | ty, ...b]; last = id; return h; }), 0]; };
const li = (ty: number, e: number[][]) => [...(e.length < 15 ? [(e.length << 4) | ty] : [0xf0 | ty, ...varint(e.length)]), ...e.flat()];
const le = (n: number, w = 4) => Array.from({ length: w }, (_, i) => Math.floor(n / 256 ** i) & 255);
const file = (body: number[], footer: number[]) => new Uint8Array([...Buffer.from('PAR1'), ...body, ...footer, ...le(footer.length), ...Buffer.from('PAR1')]);
const pageOf = (values: number[], count: number, crc?: number) => [...st([1, I32, int(0)], [2, I32, int(values.length)], [3, I32, int(values.length)], ...(crc === undefined ? [] : [[4, I32, int(crc)] as F]), [5, STRUCT, st([1, I32, int(count)], [2, I32, int(0)], [3, I32, int(3)], [4, I32, int(3)])]), ...values];
const schema = (...names: string[]) => li(STRUCT, [st([4, BIN, txt('schema')], [5, I32, int(names.length)]), ...names.map((n) => st([1, I32, int(1)], [3, I32, int(0)], [4, BIN, txt(n)]))]);
const chunk = (name: string, o: number, size: number, count: number, more: F[] = []) => st([2, I64, int(0)], [3, STRUCT, st([1, I32, int(1)], [2, LIST, li(I32, [int(0)])], [3, LIST, li(BIN, [txt(name)])], [4, I32, int(0)], [5, I64, int(count)], [6, I64, int(size)], [7, I64, int(size)], [9, I64, int(o)], ...more)]);
const meta = (names: string[], rows: number, groups: number[][][]) => st([1, I32, int(1)], [2, LIST, schema(...names)], [3, I64, int(rows)], [4, LIST, li(STRUCT, groups.map((g) => st([1, LIST, li(STRUCT, g)], [2, I64, int(0)], [3, I64, int(rows / groups.length)])))]);
const nums = (...n: number[]) => n.flatMap((x) => le(x));

describe('parquet', () => {
  test('sample: footer, schema, pages and values of every column', async () => {
    const b = await load(FILES[0]!);
    const m = run(parquet, b);
    expect(parquetMatch(b)).toBe(true);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(field(m, 'Footer length')?.val).toBe('894 byte');
    expect(field(m, 'num_rows')?.val).toBe('8');
    expect(field(m, 'created_by')?.val).toBe('parquet-cpp-arrow version 23.0.1');
    expect(vals(m, 'Row group 1 · order_id · data page 1', /^Value/)).toEqual(['1001', '1002', '1003', '1004']);
    expect(vals(m, 'Row group 1 · city · dictionary page', /^Entry/)).toEqual(['Ankara', 'Izmir', 'Bursa']);
    expect(vals(m, 'Row group 1 · city · data page 1', /^Dictionary/)).toEqual(['0, 1, 0, 2 → Ankara, Izmir, Ankara, Bursa']);
    expect(vals(m, 'Row group 1 · amount · data page 1', /^(Def|Value)/)).toEqual(['1, 1, 0, 1', '19.5', '7.25', '42']);
    expect(vals(m, 'Row group 2 · day · data page 1', /^Comp/)).toEqual(['SNAPPY · 18 byte → 16 byte']);
    expect(vals(m, 'Row group 2 · day · column index', /_values/)).toEqual(['2026-12-03', '2026-12-04']);
    expect(vals(m, 'Column chunk · row group 1 · day', /^statistics\.m.._value/)).toEqual(['2026-12-02', '2026-12-01']);
    expect(vals(m, 'Schema · city', /logicalType/)).toEqual(['STRING']);
    expect(m.fields.filter((f) => f.k === 'chk' && /· valid$/.test(f.val))).toHaveLength(10);
    expect(check(b).status).toBe('healthy');
    const tr = run(parquet, b, 'tr');
    expect(vals(tr, 'Satır grubu 1 · city · sözlük sayfası', /^Kayıt/)).toEqual(['Ankara', 'Izmir', 'Bursa']);
    expect(field(tr, 'Alt bilgi uzunluğu')?.val).toBe('894 byte');
  });

  test('presets: recognised, covered, the same in both languages, with the verdict they are there for', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(parquetMatch(b)).toBe(true);
      const [en, tr] = [run(parquet, b), run(parquet, b, 'tr')];
      expectCoverage(en, b.length);
      expect(tr.fields.map((x) => [x.o, x.n, x.k, x.bad])).toEqual(en.fields.map((x) => [x.o, x.n, x.k, x.bad]));
      expect([f, check(b).status]).toEqual([f, /damaged|cut/.test(f) ? 'broken' : 'healthy']);
    }
    expect(check(await load(FILES[3]!)).findings.map((x) => x.why)).toEqual(['chk']);
    expect(check(await load(FILES[4]!)).summary).toContain('truncated');
  });

  test('nested preset: levels, logical types and the other encodings', async () => {
    const m = run(parquet, await load(FILES[1]!));
    const of = (col: string, name: RegExp) => vals(m, `Row group 1 · ${col} · data page 1`, name);
    expect(of('id', /^Value 0/)).toEqual(['01234567-8000-0400-0800-000000000001']);
    expect(of('tags.list.element', /levels$/)).toEqual(['0, 1, 0, 0', '3, 3, 1, 0']);
    expect(of('price', /^Value/)).toEqual(['12.50', '-3.99']);
    expect(of('at', /^Delta/)).toEqual(['blocks of 256, 4 miniblocks each · 3 values · first 2026-12-26T09:30:00Z']);
    expect(of('ok', /^Values/)).toEqual(['true, false']);
    expect(of('ratio', /^Split/)).toEqual(['0.5, NaN (not a number), 2']);
    expect(vals(m, 'Schema · at', /logicalType/)).toEqual(['TIMESTAMP (isAdjustedToUTC true, unit MICROS)']);
  });

  test('encrypted preset: every module is found, nothing is claimed about its content', async () => {
    const m = run(parquet, await load(FILES[2]!));
    expect(m.groups.filter((g) => /^Encrypted module/.test(g.name))).toHaveLength(8);
    expect(field(m, 'encryption_algorithm')?.val).toStartWith('AES_GCM_V1');
    expect(field(m, 'Closing magic')?.val).toBe('PARE');
    expect(m.fields.some((f) => f.name === 'schema')).toBe(false);
  });

  test('the tour has the same steps in both languages and starts at both ends of the file', async () => {
    for (const f of FILES) {
      const b = await load(f);
      const tour = (lang: Lang) => { const B = builder(translator(lang)); parquet(b, B); return B.done(b).tour!; };
      const [en, tr] = [tour('en'), tour('tr')];
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      expect(en.slice(0, 2).map((s) => s.o)).toEqual([0, b.length - 8]);
    }
  });

  test('a page checksum, a wrong count, a wrong offset and a missing schema column are found', () => {
    const data = nums(7, 8, 9);
    const sum = crc32(new Uint8Array(data), 0, data.length) | 0;
    const good = pageOf(data, 3, sum);
    const make = (page: number[], c = chunk('a', 4, page.length, 3), names = ['a']) => check(file(page, meta(names, 3, [[c]])));
    expect(make(good).status).toBe('healthy');
    expect(make(pageOf(data, 3, sum ^ 1)).findings[0]?.title).toContain('Checksum');
    expect(make(good, chunk('a', 4, good.length, 4)).findings[0]?.detail).toContain('the pages hold 3');
    expect(make(good, chunk('a', 5000, good.length, 3)).findings.some((f) => f.why === 'cut')).toBe(true);
    expect(make(good, chunk('b', 4, good.length, 3)).status).toBe('suspicious');
    expect(make(good, chunk('a', 4, good.length, 3), ['a', 'b']).findings.some((f) => f.detail.includes('the schema has 2 columns'))).toBe(true);
    // the smallest value above the largest
    const stats = (min: number, max: number): F[] => [[12, STRUCT, st([5, BIN, txt(nums(max))], [6, BIN, txt(nums(min))])]];
    expect(make(good, chunk('a', 4, good.length, 3, stats(7, 9))).status).toBe('healthy');
    expect(make(good, chunk('a', 4, good.length, 3, stats(9, 7))).status).toBe('suspicious');
  });

  test('a Bloom filter, padding, data after the end, and a file without rows', () => {
    const page = pageOf(nums(1), 1);
    const empty = st([1, STRUCT, st()]);
    const bloom = [...st([1, I32, int(32)], [2, STRUCT, empty], [3, STRUCT, empty], [4, STRUCT, empty]), ...Array(32).fill(5)];
    const body = [...page, ...Array(8).fill(0), ...bloom];
    const b = file(body, meta(['a'], 1, [[chunk('a', 4, page.length, 1, [[14, I64, int(4 + page.length + 8)], [15, I32, int(bloom.length)]])]]));
    const m = run(parquet, b);
    expect(vals(m, 'Row group 1 · a · Bloom filter', /numBytes|algorithm|hash|Bitset/)).toEqual(['32', 'BLOCK', 'XXHASH', '32 byte']);
    expect(field(m, 'Padding')?.n).toBe(8);
    expect(check(b).status).toBe('healthy');
    const more = new Uint8Array([...b, 1, 2, 3, 4, 5]);
    expect(run(parquet, more).fields.at(-1)).toMatchObject({ name: 'Trailing data', n: 5, tail: true });
    expect(check(more).status).toBe('broken');
    const none = file([], meta(['a'], 0, []));
    expect([parquetMatch(none), check(none).status]).toEqual([true, 'healthy']);
  });

  test('a file cut anywhere is broken, and never throws', async () => {
    const b = await load(FILES[0]!);
    for (let n = 8; n < b.length; n++) {
      const c = b.slice(0, n);
      expect(parquetMatch(c)).toBe(true);
      expectCoverage(run(parquet, c), n);
      expect([n, check(c).status]).toEqual([n, 'broken']);
    }
    for (let n = 0; n < 8; n++) run(parquet, b.slice(0, n));
  });

  test('mutated files: no throw, full coverage, the same fields in both languages, no unusable numbers', async () => {
    for (const f of FILES) {
      for (const c of mutations(await load(f), 400)) {
        const [en, tr] = [run(parquet, c), run(parquet, c, 'tr')];
        expectCoverage(en, c.length);
        expect(tr.fields.length).toBe(en.fields.length);
        for (const x of en.fields) expect(x.val.replace(/NaN \(not a number\)/g, '')).not.toMatch(/NaN|Infinity|undefined|\[object/);
      }
    }
  });

  test('hostile counts, depth and overlapping chunks stay cheap', () => {
    const t0 = performance.now();
    // a list that claims two billion elements, and structures nested without end
    const huge = file([], st([1, I32, int(1)], [2, LIST, [0xfc, ...varint(2 ** 31 - 1)]]));
    const deep = file([], [...Array(50_000).fill(0x1c)]);
    // a hundred thousand column chunks that all start at the same page
    const page = pageOf(nums(...Array(20_000).fill(1)), 20_000);
    const same = file(page, meta(['a'], 1, [Array(60_000).fill(chunk('a', 4, page.length, 20_000))]));
    // and one page of a million values
    const wide = pageOf(Array(1_000_000).fill(1), 250_000);
    const many = file(wide, meta(['a'], 1, [[chunk('a', 4, wide.length, 250_000)]]));
    for (const b of [huge, deep, same, many]) {
      const m = run(parquet, b);
      expectCoverage(m, b.length);
      expect(m.fields.length).toBeLessThan(120_000);
    }
    expect(check(huge).status).toBe('broken');
    expect(check(deep).status).toBe('broken');
    expect(check(same).status).toBe('broken');
    expect(field(run(parquet, same), 'More ColumnChunk structures')?.val).toStartWith('58500 · ');
    expect(field(run(parquet, many), 'More values')?.val).toBe('249900 × 4 byte · 999600 byte');
    expect(performance.now() - t0).toBeLessThan(5000);
  });

  test('required fields, counts of a page and dictionary numbers are checked', async () => {
    const pg = pageOf(nums(7, 8), 2);
    const good = file(pg, meta(['a'], 2, [[chunk('a', 4, pg.length, 2)]]));
    expect(check(good).status).toBe('healthy');
    // the page says 2 values and holds 3
    const more = pageOf(nums(7, 8, 9), 2);
    expect(check(file(more, meta(['a'], 2, [[chunk('a', 4, more.length, 2)]]))).findings[0]?.detail).toContain('the page holds 3');
    // a footer without num_rows, and one whose last stop byte is missing
    const m = run(parquet, file(pg, st([1, I32, int(1)], [2, LIST, schema('a')], [4, LIST, li(STRUCT, [])])));
    expect(m.fields.filter((f) => f.bad === 'error').map((f) => f.val)).toContain('0 · the required field num_rows is missing');
    expect(check(file(pg, meta(['a'], 2, [[chunk('a', 4, pg.length, 2)]]).slice(0, -1))).status).toBe('broken');
    const b = await load(FILES[0]!);
    const edit = (o: number, v: number) => { const c = b.slice(); c[o] = v; return c; };
    // an encoding_stats entry whose last field got the number 0; a dictionary that claims no entries
    expect(check(edit(0x520, 0)).status).toBe('broken');
    expect(check(edit(0x49, 0)).status).toBe('broken');
  });

  test('a column of nulls has an empty dictionary page, and a damaged schema does not stop the parser', async () => {
    // Arrow writes this: a dictionary page of 0 bytes, then a page with levels and a bit width only
    const dict = st([1, I32, int(2)], [2, I32, int(0)], [3, I32, int(0)], [7, STRUCT, st([1, I32, int(0)], [2, I32, int(0)])]);
    const data = [...le(2), 4, 0, 0];
    const pg = [...st([1, I32, int(0)], [2, I32, int(data.length)], [3, I32, int(data.length)], [5, STRUCT, st([1, I32, int(2)], [2, I32, int(8)], [3, I32, int(3)], [4, I32, int(3)])]), ...data];
    const root = li(STRUCT, [st([4, BIN, txt('schema')], [5, I32, int(1)]), st([1, I32, int(1)], [3, I32, int(1)], [4, BIN, txt('a')])]);
    const col = st([2, I64, int(0)], [3, STRUCT, st([1, I32, int(1)], [2, LIST, li(I32, [int(8)])], [3, LIST, li(BIN, [txt('a')])], [4, I32, int(0)], [5, I64, int(2)], [6, I64, int(dict.length + pg.length)], [7, I64, int(dict.length + pg.length)], [9, I64, int(4 + dict.length)], [11, I64, int(4)])]);
    const nulls = file([...dict, ...pg], st([1, I32, int(1)], [2, LIST, root], [3, I64, int(2)], [4, LIST, li(STRUCT, [st([1, LIST, li(STRUCT, [col])], [2, I64, int(0)], [3, I64, int(2)])])]));
    expect(check(nulls)).toMatchObject({ status: 'healthy', findings: [] });
    // DELTA_BINARY_PACKED in a column whose type_length became 0
    const c = (await load('parquet/presets/nested.parquet')).slice();
    c[0x3a6] = 0;
    expectCoverage(run(parquet, c), c.length);
  });

  test('the matcher wants the page or footer header behind PAR1, not the four letters alone', () => {
    const u = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
    expect(parquetMatch(u('PAR1 is a word in a text file'))).toBe(false);
    expect(parquetMatch(u('PARENT = 1\n'))).toBe(false);
    expect(parquetMatch(u('PAR1'))).toBe(false);
    expect(parquetMatch(u('PAR1\x15\x04\x15\x10'))).toBe(true);
  });
});
