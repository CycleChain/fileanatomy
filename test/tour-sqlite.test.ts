import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync(`samples/sqlite/${path}`));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array, lang?: 'en' | 'tr') => tour(b, lang).map((s) => [s.o, s.n]);
const make = (fill: (db: Database) => void, page = 512) => {
  const db = new Database(':memory:');
  db.run(`PRAGMA page_size=${page}`);
  fill(db);
  return new Uint8Array(db.serialize());
};
/** A copy with bytes replaced. */
const patch = (b: Uint8Array, o: number, ...v: number[]) => {
  const c = b.slice();
  c.set(v, o);
  return c;
};
const SAMPLES = ['sample.sqlite', 'presets/autovacuum.sqlite', 'presets/overflow.sqlite', 'presets/utf16.sqlite', 'presets/wal.sqlite'];
/** Forty tables (an interior sqlite_schema) and a three-level table t0. */
const deep = make((db) => {
  for (let i = 0; i < 40; i++) db.run(`CREATE TABLE t${i}(a INTEGER, b TEXT)`);
  db.run('BEGIN');
  for (let i = 0; i < 6000; i++) db.run('INSERT INTO t0 VALUES (?, ?)', [i, `row number ${i}`]);
  db.run('COMMIT');
});

describe('SQLite read-order tour', () => {
  test('header, schema rows, the root page, the first row, then the overflow chain and the end of the leaf', () => {
    const steps = tour(load('sample.sqlite'));
    expect(steps.map((s) => [s.o, s.n])).toEqual([
      [0, 16], [16, 5], [18, 2], [24, 8], [56, 4],
      [100, 8], [108, 4], [0x18f, 101], [0x14c, 67],
      [0x200, 8], [0x208, 8], [0x3e0, 2], [0x3e2, 5], [0x3e7, 13],
      [0x26c, 335], [0x600, 500], [0x203, 2],
    ]);
    expect(steps[1]!.say).toContain('12 bytes at the end of each page. That leaves 500 bytes usable. Page N starts at (N − 1) × 512');
    expect(steps[3]!.say).toContain('both 6: 8 × 512 = 4,096 bytes, the size of the file');
    expect(steps[6]!.say).toContain('0x0 + 0x18F = 0x18F');
    expect(steps[7]!.say).toContain('table “fruit”, rootpage 2, so its b-tree starts at (2 − 1) × 512 = 0x200');
    expect(steps[8]!.say).toContain('index “fruit_name” on “fruit”, rootpage 3');
    expect(steps[12]!.say).toContain('0 (NULL), 23 (TEXT, 5 bytes), 7 (REAL, 8 bytes), 0 (NULL)');
    expect(steps[13]!.say).toContain('NULL, “apple”, 1.25, NULL');
    expect(steps[14]!.say).toContain('824 bytes, more than the 465 a cell may hold here: 328 bytes stay');
    expect(steps[14]!.say).toContain('(4 − 1) × 512 = 0x600');
    expect(steps[15]!.say).toContain('That completes the 824 bytes');
    expect(steps[16]!.say).toContain('ends after cell 3');
  });

  test('each preset shows its own path', () => {
    const wal = tour(load('presets/wal.sqlite'));
    expect(wal[2]!.say).toContain('read version 2: WAL mode');
    expect(wal[2]!.say).toContain('“-wal”');
    const utf16 = tour(load('presets/utf16.sqlite'));
    expect(utf16[4]!.say).toContain('2 is UTF-16LE');
    expect(utf16[7]!.say).toContain('table “t”');
    expect([utf16.at(-2)!.o, utf16.at(-2)!.n]).toEqual([0x3ea, 10]);
    expect(utf16.at(-2)!.say).toContain('“alpha”');
    const av = tour(load('presets/autovacuum.sqlite'));
    expect([av[4]!.o, av[4]!.n]).toEqual([52, 4]);
    expect(av[4]!.say).toContain('pointer-map');
    expect(av[8]!.say).toContain('rootpage 3, so its b-tree starts at (3 − 1) × 512 = 0x400');
    expect(av[10]!.o).toBe(0x400);
    const ovf = tour(load('presets/overflow.sqlite'));
    expect(ovf.slice(-3).map((s) => [s.o, s.n])).toEqual([[0x238, 415], [0xa00, 500], [0x203, 2]]);
    expect(ovf.at(-3)!.say).toContain('(6 − 1) × 512 = 0xA00');
  });

  test('interior pages: down the left-most children, then the right-most child of the root', () => {
    const steps = tour(deep);
    const dv = new DataView(deep.buffer);
    const child = (p: number, hdr = (p - 1) * 512) => dv.getUint32((p - 1) * 512 + dv.getUint16(hdr + 12));
    const s1 = child(1, 100);
    expect(steps[7]!.o).toBe((s1 - 1) * 512);
    const l1 = child(2);
    const l2 = child(l1);
    const jump = steps.findIndex((s) => s.say.startsWith('Jump to 0x200'));
    expect([steps[jump]!.o, steps[jump + 2]!.o, steps[jump + 4]!.o]).toEqual([0x200, (l1 - 1) * 512, (l2 - 1) * 512]);
    expect(steps.at(-2)!.say).toContain('0, “row number 0”');
    expect([steps.at(-1)!.o, steps.at(-1)!.n]).toEqual([0x208, 4]);
    expect(steps.at(-1)!.say).toContain(`page ${dv.getUint32(0x208)}, at`);
  });

  test('a view has no root page, a WITHOUT ROWID table is an index b-tree, a long chain shows its first and last page', () => {
    const b = make((db) => {
      db.run('CREATE VIEW v AS SELECT 1');
      db.run('CREATE TABLE e(x)');
      db.run('CREATE TABLE w(k TEXT PRIMARY KEY, v) WITHOUT ROWID');
      db.run("INSERT INTO w VALUES ('k1', 1), ('k2', zeroblob(3000))");
    });
    const steps = tour(b);
    const say = steps.map((s) => s.say);
    expect(say.some((s) => s.includes('view “v”, rootpage 0: it has no b-tree'))).toBe(true);
    // the empty table e comes first in the schema, the scan takes the one with rows
    expect(say.find((s) => s.startsWith('Jump'))).toContain('“w”. Type 10 (index leaf), 2 cells. A table kept in an index b-tree is a WITHOUT ROWID table');
    expect(say.at(-2)).toContain('4 more pages of the chain are read the same way');
    expect(say.at(-2)).toContain('That completes the 3,006 bytes');
  });

  test('nothing to scan: an empty schema, a schema of views, an empty table', () => {
    expect(tour(make((db) => db.run('PRAGMA user_version=1'))).at(-1)!.say).toContain('the schema is empty');
    const views = tour(make((db) => db.run('CREATE VIEW v AS SELECT 1')));
    expect([views.at(-1)!.o, views.at(-1)!.n]).toEqual([108, 2]);
    expect(views.at(-1)!.say).toContain('No row on this page gives the root page of a table');
    const none = tour(make((db) => db.run('CREATE TABLE e(x)'))).at(-1)!;
    expect([none.o, none.n]).toEqual([0x200, 8]);
    expect(none.say).toContain('no row to read');
  });

  test('page size 1 means 65536, and the row of only NULL, 0 and 1 takes no bytes', () => {
    const steps = tour(make((db) => (db.run('CREATE TABLE z(a, b, c)'), db.run('INSERT INTO z VALUES (NULL, 0, 1)')), 65536));
    expect(steps[1]!.say).toContain('65,536 bytes (stored as 1)');
    expect(steps.find((s) => s.say.startsWith('Jump'))!.o).toBe(65536);
    expect(steps.at(-2)!.say).toContain('No value takes any bytes');
  });

  test('a header a reader must refuse or work around', () => {
    const b = load('sample.sqlite');
    expect(tour(patch(b, 19, 7)).at(-1)!.say).toContain('must refuse');
    expect(tour(patch(b, 18, 7))[2]!.say).toContain('read but not written');
    expect(at(patch(b, 16, 1, 0xf4)).at(-1)).toEqual([16, 2]);
    expect(tour(patch(b, 20, 200)).at(-1)!.say).toContain('leaves 312');
    expect(tour(patch(b, 95, 9))[3]!.say).toContain('4,096 bytes / 512 = 8');
    expect(tour(b.slice(0, 60)).at(-1)!).toMatchObject({ o: 16, n: 44 });
  });

  test('damage is named where the walk meets it', () => {
    const b = load('sample.sqlite');
    const last = (c: Uint8Array) => tour(c).at(-1)!;
    expect(last(b.slice(0, 100)).say).toContain('before that header is complete');
    expect(last(b.slice(0, 0x110)).say).toContain('the file has ended');
    // page 2 is gone: the row points past the end
    const gone = tour(b.slice(0, 512)).map((s) => s.say);
    expect(gone[3]).toContain('but the file has 512 bytes');
    expect(gone[7]).toContain('That is no usable root: page 1 is sqlite_schema and the last page is 1');
    expect(gone.at(-1)).toContain('No row on this page gives the root page of a table');
    expect(last(b.slice(0, 0x700))).toMatchObject({ o: 0x600, n: 0x100 });
    expect(last(b.slice(0, 0x700)).say).toContain('is cut: the file ends at 0x700');
    expect(last(b.slice(0, 0x600)).say).toContain('The last page is 3');
    expect(last(patch(b, 0x200, 99)).say).toContain('type byte is 99');
    // a payload of 1,400 bytes needs a second overflow page: the chain ends early, or points back to itself
    const ovf = patch(load('presets/overflow.sqlite'), 0x238, 0x8a, 0x78);
    expect(last(ovf).say).toContain('496 bytes are still missing');
    expect(last(patch(ovf, 0xa03, 6)).say).toContain('Next: page 6. It was already visited');
    const s1 = new DataView(deep.buffer).getUint16(0x20c) + 0x200;
    expect(last(patch(deep, s1, 0, 0, 0, 2)).say).toContain('already visited');
    // a cell count larger than what is there
    expect(last(patch(b, 0x203, 0, 5)).say).toContain('Cell 4 cannot be read');
  });

  test('a table tree deeper than any real one stops inside the step limit', () => {
    const b = new Uint8Array(12 * 512);
    b.set(make((db) => db.run('CREATE TABLE t(x)')));
    // pages 2 to 12: interior, no cells, each naming only the next page
    b[31] = 12;
    for (let p = 2; p <= 12; p++) b.set([5, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, p + 1], (p - 1) * 512);
    const steps = tour(b);
    expect(steps.length).toBeLessThan(40);
    expect(steps.at(-1)!).toMatchObject({ o: 7 * 512 + 8, n: 4 });
    expect(steps.at(-1)!.say).toContain('page 9, at (9 − 1) × 512 = 0x1000. This tour goes no deeper');
  });

  test('the limits SQLite enforces: payload fractions, schema format, and the page count of the header', () => {
    const b = load('sample.sqlite');
    expect(tour(patch(b, 21, 65)).at(-1)).toMatchObject({ o: 21, n: 3 });
    expect(tour(patch(b, 21, 65)).at(-1)!.say).toContain('65, 32, 32, but they must be 64, 32, 32');
    expect(tour(patch(b, 47, 5)).at(-1)).toMatchObject({ o: 44, n: 4 });
    // the file has 8 pages, the valid count says 1: SQLite reports “invalid rootpage” for page 2
    expect(tour(patch(b, 31, 1))[7]!.say).toContain('rootpage 2. That is no usable root: page 1 is sqlite_schema and the last page is 1');
  });

  test('a cell that cannot be read ends the walk, also in the middle of a leaf and in the schema', () => {
    const av = load('presets/autovacuum.sqlite');
    expect(tour(av).at(-1)!.say).toStartWith('Cells 1–2 are read the same way. ');
    const mid = tour(patch(av, 0x40a, 0, 0)).at(-1)!;
    expect([mid.o, mid.say.startsWith('Cell 1 cannot be read')]).toEqual([0x40a, true]);
    const row = tour(patch(av, 0x6e, 0, 0)).at(-1)!;
    expect([row.o, row.say.startsWith('Cell 1 cannot be read as a schema row')]).toEqual([0x6e, true]);
  });

  test('a row whose serial types do not add up to its payload is not called read', () => {
    const b = load('presets/wal.sqlite');
    // the TEXT column of row 1 grows from 5 to 6 bytes
    const says = tour(patch(b, 0x3ee, 25)).map((s) => s.say);
    expect(says.some((s) => s.includes('add up to 6 bytes, but the payload has 5 after its header: the row is damaged'))).toBe(true);
    expect(says.join()).not.toContain('That is the first row');
  });

  test('auto-vacuum: a one-page file has no pointer map yet, and the incremental mode is named', () => {
    const one = make((db) => (db.run('PRAGMA auto_vacuum=1'), db.run('CREATE VIEW v AS SELECT 1')));
    expect(one.length).toBe(512);
    expect(tour(one)[4]!.say).toContain('no pointer-map page yet');
    const inc = make((db) => (db.run('PRAGMA auto_vacuum=2'), db.run('CREATE TABLE t(a)')));
    expect(tour(inc)[4]!.say).toContain('an incremental-vacuum database. Its pointer-map pages, the first of them page 2');
  });

  test('schema rows: a rootpage on an overflow page, tables on later schema pages, page 1 with one child and no cell', () => {
    const long = tour(make((db) => db.run(`CREATE TABLE ${'n'.repeat(260)}(a)`)));
    expect(long[7]!.say).toContain('Its rootpage does not fit in this cell; it is on the overflow pages that start at page 3');
    const late = tour(make((db) => {
      for (let i = 0; i < 60; i++) db.run(`CREATE VIEW v${i} AS SELECT 1`);
      db.run('CREATE TABLE late(a)');
    }));
    expect(late.at(-1)!.say).toContain('The other schema pages may still list tables');
    // the leaf that remains is too full to move into page 1
    const zero = make((db) => {
      for (let i = 0; i < 12; i++) db.run(`CREATE VIEW v${i} AS SELECT 1 AS ${'c'.repeat(20)}`);
      for (let i = 11; i > 6; i--) db.run(`DROP VIEW v${i}`);
    });
    expect([zero[100], zero[104]]).toEqual([5, 0]);
    const steps = tour(zero);
    expect(steps.at(-2)!.say).toContain('The header counts 7 cells and this page is the only leaf');
    expect(steps.at(-1)!.say).not.toContain('other schema pages');
  });

  test('index b-trees: their own payload limit and a row in each parent cell; a record header longer than its cell', () => {
    const w = tour(make((db) => {
      db.run('CREATE TABLE w(k TEXT PRIMARY KEY, v) WITHOUT ROWID');
      db.run(`INSERT INTO w VALUES ('a', '${'x'.repeat(1500)}')`);
    }, 4096));
    expect(w.at(-3)!.say).toContain('1,505 bytes, more than the 1002 a cell may hold here: 489 bytes stay');
    const tree = tour(make((db) => {
      db.run('CREATE TABLE w(k INTEGER PRIMARY KEY, v) WITHOUT ROWID');
      for (let i = 0; i < 200; i++) db.run('INSERT INTO w VALUES (?, ?)', [i, `row ${i}`]);
    }));
    expect(tree.at(-1)!.say).toContain('reads the row in its cell, then takes the next child');
    const wide = tour(make((db) => {
      db.run(`CREATE TABLE t(${Array.from({ length: 600 }, (_, i) => `c${i}`)})`);
      db.run(`INSERT INTO t VALUES (${Array.from({ length: 600 }, (_, i) => i)})`);
    }));
    expect(wide.some((s) => s.say.startsWith('The record header is 602 bytes long, more than this cell holds'))).toBe(true);
  });

  test('both languages name the same bytes, inside the file, for whole, cut and damaged copies', () => {
    for (const b of [...SAMPLES.map(load), deep]) {
      const cut = Array.from({ length: 60 }, (_, i) => b.slice(0, 16 + Math.floor(((b.length - 16) * i) / 60)));
      for (const c of [b, ...cut, ...mutations(b.slice(0, 4096), 60)]) {
        const en = tour(c);
        const tr = tour(c, 'tr');
        expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
        expect(en.length).toBeLessThan(40);
        for (const [i, s] of en.entries()) {
          expect(s.o >= 0 && s.n > 0 && s.o + s.n <= c.length).toBe(true);
          expect(tr[i]!.say).not.toBe(s.say);
          expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|0x-/);
        }
      }
    }
  });
});
