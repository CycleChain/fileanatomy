import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { sqlite } from '../../src/formats/sqlite';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('SQLite', () => {
  test('header, b-tree pages, overflow and freelist', async () => {
    const b = await load('sample.sqlite');
    const m = run(sqlite, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Database header',
      'Page 1 · table leaf b-tree',
      'Page 2 · table leaf b-tree',
      'Page 3 · index leaf b-tree',
      'Page 4 · overflow (page 2 cell 3)',
      'Page 5 · freelist leaf',
      'Page 6 · freelist trunk',
      'Page 7 · freelist leaf',
      'Page 8 · freelist leaf',
    ]);
    expect(field(m, 'Page size')?.val).toBe('512 byte');
    expect(field(m, 'Reserved space per page')?.val).toBe('12 byte');
    expect(field(m, 'Database size in pages')?.val).toBe('8');
    expect(field(m, 'Text encoding')?.val).toBe('1 · UTF-8');
    expect(field(m, 'Version-valid-for number')?.val).toEndWith('matches change counter');
    expect(field(m, 'sql')?.val).toBe('"CREATE INDEX fruit_name ON fruit(name)"');
    expect(m.fields.filter((f) => f.name === 'name').map((f) => f.val)).toEqual(['"fruit_name"', '"fruit"']);
    expect(m.fields.filter((f) => f.name === 'Column 2').map((f) => f.val)).toEqual(['-3', '7', '0.5', '1.25']);
    expect(field(m, 'Cell 3 · first overflow page')?.val).toBe('4');
    expect(field(m, 'Overflow payload')?.n).toBe(496);
    expect(field(m, 'Leaf page numbers')?.val).toBe('7, 8, 5');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.sqlite');
    const en = run(sqlite, b, 'en');
    const tr = run(sqlite, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Veritabanı başlığı');
    expect(tr.groups[3]!.name).toBe('Sayfa 3 · dizin yaprak b-tree');
    expect(field(tr, 'Sayfa boyutu')?.val).toBe('512 byte');
  });

  test('every truncation stays covered and never throws', async () => {
    const b = await load('sample.sqlite');
    for (let i = 0; i <= b.length; i++) expectCoverage(run(sqlite, b.subarray(0, i)), i);
  });

  test('300 mutations never throw', async () => {
    const b = await load('sample.sqlite');
    for (const c of mutations(b, 300)) expectCoverage(run(sqlite, c), c.length);
  });

  test('sqlite_schema spread over an interior page keeps column names', () => {
    const db = new Database(':memory:');
    db.run('PRAGMA page_size=512');
    for (let i = 1; i <= 40; i++) db.run(`CREATE TABLE t${i}(a INTEGER, b TEXT)`);
    const b = db.serialize();
    const m = run(sqlite, b);
    expectCoverage(m, b.length);
    expect(m.groups[1]!.name).toBe('Page 1 · table interior b-tree');
    expect(m.fields.filter((f) => f.name === 'sql')).toHaveLength(40);
    expect(m.fields.some((f) => f.name.startsWith('Column'))).toBe(false);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('negative and above-2^53 rowids are exact', () => {
    const db = new Database(':memory:');
    db.run('CREATE TABLE n(x)');
    db.run("INSERT INTO n(rowid, x) VALUES (-5, 'a'), (9007199254740993, 'b')");
    const m = run(sqlite, db.serialize());
    const rowids = m.fields.filter((f) => f.name.endsWith('· rowid')).map((f) => f.val);
    expect(rowids).toContain('-5');
    expect(rowids).toContain('9007199254740993');
  });

  test('pages full of pointers to one wide record stay fast', () => {
    const PS = 65536;
    const b = new Uint8Array(PS * 20);
    b.set(new TextEncoder().encode('SQLite format 3\0'));
    b.set([0, 1, 1, 1, 0, 64, 32, 32], 16);
    b[59] = 1;
    const hdrLen = 2 + 128 * 2;
    const P = hdrLen + 128 * 400;
    for (let pg = 1; pg <= 20; pg++) {
      const base = (pg - 1) * PS;
      const h = base + (pg === 1 ? 100 : 0);
      b.set([13, 0, 0, 15000 >> 8, 15000 & 255], h);
      let q = base + 40000;
      b.set([0x80 | (P >> 14), 0x80 | ((P >> 7) & 0x7f), P & 0x7f, 1, 0x80 | (hdrLen >> 7), hdrLen & 0x7f], q);
      q += 6;
      for (let i = 0; i < 128; i++, q += 2) b.set([0x86, 0x2d], q);
      b.fill(0x61, q, q + 128 * 400);
      for (let i = 0; i < 15000; i++) b.set([40000 >> 8, 40000 & 255], h + 8 + i * 2);
    }
    const t0 = performance.now();
    const m = run(sqlite, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
  });

  test('a 20 MB database parses quickly', async () => {
    const s = await load('sample.sqlite');
    const big = new Uint8Array(20 << 20);
    for (let o = 0; o < big.length; o += s.length) big.set(s.subarray(0, Math.min(s.length, big.length - o)), o);
    // a cyclic overflow chain and huge freelist count must not loop
    big[2560 + 7] = 0xff;
    const t0 = performance.now();
    const m = run(sqlite, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
  });

  test('small holes between cells are fragments when the page header counts them', () => {
    const b = new Uint8Array(512);
    b.set(new TextEncoder().encode('SQLite format 3\0'));
    b.set([2, 0, 1, 1, 0, 64, 32, 32], 16);
    b[59] = 1;
    // two table leaf cells of 4 bytes (payload 2, rowid, one constant column) with 2 free bytes between them
    b.set([13, 0, 0, 0, 2, 502 >> 8, 502 & 255, 2, 508 >> 8, 508 & 255, 502 >> 8, 502 & 255], 100);
    b.set([2, 1, 2, 9, 0, 0, 2, 2, 2, 9], 502);
    const m = run(sqlite, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Fragment')).toMatchObject({ o: 506, n: 2, k: 'dat' });
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    b[107] = 0;
    expect(run(sqlite, b).fields.filter((f) => f.k === 'gap').map((f) => [f.o, f.n])).toEqual([[506, 2]]);
  });

  test('the byte that fills a 3-byte cell up to 4 is mapped', () => {
    const db = new Database(':memory:');
    db.run('PRAGMA page_size=512');
    db.run('CREATE TABLE t(a PRIMARY KEY) WITHOUT ROWID');
    db.run('INSERT INTO t VALUES (0), (1)');
    const b = new Uint8Array(db.serialize());
    const m = run(sqlite, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });
});
