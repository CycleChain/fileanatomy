import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { iso } from '../src/formats/iso';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/iso/' + path));
/** Runs the ISO parser directly: a file cut before sector 16 no longer matches ISO 9660, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  iso(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const dv = (b: Uint8Array) => new DataView(b.buffer, b.byteOffset);
/** A both-endian 32-bit field: little-endian, then big-endian. */
const both32 = (b: Uint8Array, o: number, v: number) => (dv(b).setUint32(o, v, true), dv(b).setUint32(o + 4, v, false));
const PRESETS = ['sample.iso', 'presets/eltorito.iso', 'presets/plain.iso'];
/** System area, then the primary descriptor: header, volume ID, space size, block size, root record. */
const PVD = [[0, 0x8000], [0x8000, 7], [0x8028, 32], [0x8050, 8], [0x8080, 4], [0x809c, 34]];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('ISO 9660 read-order tour', () => {
  test('sample: descriptors to the terminator, Joliet, the root records, the first file, the path tables, the volume end', () => {
    const b = load('sample.iso');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...PVD, [0x8800, 7], [0x8858, 32], [0x9000, 7], [0xa800, 2048], [0xa800, 226], [0xa8e2, 34], [0xa904, 130], [0xa986, 134], [0xd800, 25], [0xa000, 22], [0x9800, 22], [0xe000, 2048]]);
    const s = say(b);
    expect(s[0]).toContain('Here it is all zeros');
    expect(s[2]).toContain('“FILEANATOMY”');
    expect(s[3]).toContain('29 sectors. It is stored twice, little-endian then big-endian at 0x8054');
    expect(s[3]).toContain('the two agree');
    expect(s[5]).toContain('extent sector 21, data length 2,048 bytes, flags 0x2, a directory');
    expect(s[7]).toContain('“%/@”, Joliet level 1');
    expect(s[7]).toContain('points at sector 25');
    expect(s[8]).toContain('The descriptor set ends here.');
    expect(s[9]).toContain('sector 21 × 2048 = 0xA800');
    expect(s[10]).toContain('starts with SP');
    expect(s[10]).toContain('“IEEE_P1282”');
    expect(s[11]).toContain('in the root it points at the root again');
    expect(s[12]).toContain('“DOCS”. Flags 0x2 (directory), extent sector 22');
    expect(s[13]).toContain('“HELLO.TXT”. Flags 0x0 (file), extent sector 27, 25 bytes');
    expect(s[14]).toBe('Follow the first file, “HELLO.TXT”, to sector 27 × 2048 = 0xD800 and read its 25 bytes.');
    expect(s[15]).toContain('L path table at sector 20 × 2048 = 0xA000 holds 22 bytes: 2 directories');
    expect(s[15]).toContain('Entry 1 is the root, at sector 21, as in the root record');
    expect(s[16]).toContain('M path table at sector 19 × 2048 = 0x9800 holds 22 bytes too: the list again, with big-endian numbers, 2 directories.');
    expect(s[7]).toContain('points at sector 25: a second directory tree, for readers');
    expect(last(b)).toContain('29 × 2048 = 0xE800: exactly the end of the file');
    expect(tour(b, 'tr')[14]!.say).toBe('İlk dosya “HELLO.TXT” için sektör 27 × 2048 = 0xD800 konumuna git ve 25 byte’lık verisini oku.');
    same(b);
  });

  test('plain: the terminator right after the primary descriptor', () => {
    const b = load('presets/plain.iso');
    expect(at(b)).toEqual([...PVD, [0x8800, 7], [0xa000, 2048], [0xa000, 226], [0xa0e2, 34], [0xa104, 130], [0xa186, 134], [0xb000, 25], [0x9800, 22], [0x9000, 22], [0xb800, 2048]]);
    expect(say(b)[6]).toContain('type 255');
    same(b);
  });

  test('El Torito: the boot record, the catalog it points at, the initial entry and the boot image', () => {
    const b = load('presets/eltorito.iso');
    expect(at(b).slice(6, 12)).toEqual([[0x8800, 39], [0x8847, 4], [0x9800, 32], [0x9820, 32], [0xc000, 2048], [0x9000, 7]]);
    expect(at(b).length).toBe(22);
    const s = say(b);
    expect(s[6]).toContain('“EL TORITO SPECIFICATION”: El Torito, which requires this record at sector 17.');
    expect(s[7]).toContain('sector 19 × 2048 = 0x9800');
    expect(s[8]).toContain('platform 0 (80x86), key 0x55 0xAA at 0x981E');
    expect(s[8]).toContain('add up to 0x0 (must be 0x0): the catalog is valid.');
    expect(s[9]).toContain('boot indicator 0x88 (bootable), media 0 (no emulation), load segment 0, which means the default 0x7C0, 4 sectors of 512 bytes to load, image at sector 24 × 2048 = 0xC000');
    expect(s[10]).toBe('Load the boot image at 0xC000: 4 × 512 = 2,048 bytes.');
    expect(s[18]).toContain('Follow the first file, “BOOT.IMG”');
    same(b);
  });

  test('El Torito: a bad checksum, a non-bootable entry, a floppy image, a catalog past the end', () => {
    const bad = load('presets/eltorito.iso');
    bad[0x9804] ^= 1;
    expect(say(bad)[8]).toContain('the catalog is not valid');
    expect(at(bad)[9]).toEqual([0x9000, 7]);
    const off = load('presets/eltorito.iso');
    off[0x9820] = 0;
    expect(say(off)[9]).toContain('boot indicator 0x0 (not bootable)');
    expect(at(off)[10]).toEqual([0x9000, 7]);
    const fl = load('presets/eltorito.iso');
    fl[0x9821] = 2;
    // the catalog checksum covers only the validation entry, so changing the initial entry keeps it valid
    expect(say(fl)[10]).toContain('a whole 1.44 MB floppy, 1,474,560 bytes');
    expect(at(fl)[10]).toEqual([0xc000, fl.length - 0xc000]);
    expect(say(fl)[10]).toContain('The file ends at 0xD800, so only 6,144 bytes of it are here.');
    const hd = load('presets/eltorito.iso');
    hd[0x9821] = 4;
    hd[0x9826] = 1;
    expect(say(hd)[9]).toContain('media 4 (hard disk), load segment 0, which means the default 0x7C0, 1 sector of 512 bytes to load');
    same(hd);
    const far = load('presets/eltorito.iso');
    dv(far).setUint32(0x8847, 1000, true);
    expect(say(far)[7]).toContain('before the catalog’s first two entries: there is no catalog to read');
    expect(at(far)[8]).toEqual([0x9000, 7]);
    for (const x of [bad, off, fl, far]) same(x);
  });

  test('a root with more records than the tour names sums up the rest', () => {
    const b = load('sample.iso');
    const rec = b.slice(0xa986, 0xa986 + 134);
    for (let i = 1; i <= 10; i++) b.set(rec, 0xa986 + i * 134);
    const end = 0xa986 + 11 * 134;
    expect(at(b).slice(10, 20)).toEqual([[0xa800, 226], [0xa8e2, 34], [0xa904, 130], [0xa986, 134], [0xaa0c, 134], [0xaa92, 134], [0xab18, 134], [0xab9e, 134], [0xac24, end - 0xac24], [0xd800, 25]]);
    expect(say(b)[18]).toBe(`6 more records follow, up to 0x${end.toString(16).toUpperCase()}; each is read the same way.`);
    same(b);
  });

  test('a skipped descriptor, an MBR, an empty root', () => {
    const p3 = load('sample.iso');
    p3[0x8800] = 3;
    expect(say(p3)[6]).toContain('type 3 (Volume partition descriptor), “CD001”, version 1. This walk skips it.');
    expect(say(p3)[7]).toContain('The descriptor set ends here. This walk skipped 1 descriptor before it.');
    expect(tour(p3, 'tr')[7]!.say).toContain('Bu gezinti ondan önce 1 tanımlayıcıyı atladı.');
    const mbr = load('sample.iso');
    mbr.set([0x55, 0xaa], 0x1fe);
    expect(say(mbr)[0]).toContain('Here its first 512 bytes end with 55 AA at 0x1FE: an MBR boot signature');
    const empty = load('sample.iso');
    empty.fill(0, 0xa904, 0xb000);
    expect(at(empty).slice(10, 14)).toEqual([[0xa800, 226], [0xa8e2, 34], [0xa800, 2048], [0xa000, 22]]);
    expect(say(empty)[12]).toBe('The root holds only “.” and “..”: there is no file or directory to follow.');
    for (const x of [p3, mbr, empty]) same(x);
  });

  test('damage after the named records: the summary comes before the damage, and the no-files sentence says what was read', () => {
    const b = load('sample.iso');
    const rec = b.slice(0xa986, 0xa986 + 134);
    for (let i = 1; i <= 10; i++) b.set(rec, 0xa986 + i * 134);
    b[0xa986 + 9 * 134] = 10;
    const bad = 0xa986 + 9 * 134;
    expect(at(b).slice(18, 20)).toEqual([[0xac24, bad - 0xac24], [bad, 0xb000 - bad]]);
    expect(say(b)[18]).toBe(`4 more records follow, up to 0x${bad.toString(16).toUpperCase()}; each is read the same way.`);
    expect(say(b)[19]).toContain('gives a length of 10, under the 34-byte minimum');
    same(b);
    const dirs = load('sample.iso');
    dirs[0xa986] = 10;
    expect(say(dirs)[14]).toBe('No file record comes before the damage, only 1 directory. Open the first, “DOCS”, at sector 22 × 2048 = 0xB000, and read its records the same way.');
    same(dirs);
  });

  test('damaged fields are said: block size, the two copies, a short record, no files, an empty file, a missing path table, extra bytes', () => {
    const b = load('sample.iso');
    dv(b).setUint16(0x8080, 512, true);
    dv(b).setUint32(0x8054, 30, false);
    expect(say(b)[4]).toContain('512, not 2048');
    expect(say(b)[3]).toContain('the big-endian copy says 30, so they disagree');
    same(b);
    const short = load('sample.iso');
    short[0xa904] = 20;
    expect(at(short)[12]).toEqual([0xa904, 0xb000 - 0xa904]);
    expect(say(short)[12]).toContain('gives a length of 20, under the 34-byte minimum');
    expect(say(short)[13]).toContain('The L path table');
    const dirs = load('sample.iso');
    dirs[0xa986 + 25] = 2;
    expect(say(dirs)[14]).toBe('The root holds no files, only 2 directories. Open the first, “DOCS”, at sector 22 × 2048 = 0xB000, and read its records the same way.');
    expect(at(dirs)[14]).toEqual([0xb000, 2048]);
    const zero = load('sample.iso');
    both32(zero, 0xa986 + 10, 0);
    expect(say(zero)[14]).toContain('has a data length of 0: there is nothing to read');
    expect(at(zero)[14]).toEqual([0xa986 + 10, 8]);
    const nopt = load('sample.iso');
    dv(nopt).setUint32(0x8000 + 140, 0, true);
    expect(say(nopt)[15]).toContain('L path table location at 0x808C is sector 0: none is recorded');
    const more = new Uint8Array(load('sample.iso').length + 4096);
    more.set(load('sample.iso'));
    expect(at(more).at(-1)).toEqual([0xe800, 4096]);
    expect(last(more)).toContain('the 4,096 bytes after it are not part of the volume');
    for (const x of [short, dirs, zero, nopt, more]) same(x);
  });

  test('pointers past the end: the root directory, the first file, a path table', () => {
    const root = load('sample.iso');
    both32(root, 0x809c + 2, 5000);
    expect(say(root)[9]).toContain('past the end of the file at 0xE800: the tree is missing');
    expect(at(root)[9]).toEqual([0x809c, 34]);
    const none = load('sample.iso');
    both32(none, 0x809c + 10, 0);
    expect(say(none)[9]).toContain('data length of 0: there is no root directory');
    const file = load('sample.iso');
    both32(file, 0xa986 + 2, 5000);
    expect(say(file)[14]).toContain('past the end of the file at 0xE800, so its data is missing');
    expect(at(file)[14]).toEqual([0xa988, 8]);
    const pt = load('sample.iso');
    dv(pt).setUint32(0x8000 + 148, 5000, false);
    expect(say(pt)[16]).toContain('M path table location at 0x8094 is sector 5,000: past the end');
    for (const x of [root, none, file, pt]) same(x);
  });

  test('a cut image says where it stops', () => {
    const whole = load('sample.iso');
    const sys = whole.slice(0, 0x8004);
    expect(at(sys)).toEqual([[0, 0x8000]]);
    expect(last(sys)).toContain('The file ends at 0x8004, before the first descriptor at sector 16 (0x8000) is whole: there is no volume to read');
    const vd = whole.slice(0, 0x8400);
    expect(at(vd).at(-2)).toEqual([0x8000, 0x400]);
    expect(say(vd).at(-2)).toContain('only 1,024 bytes are left');
    expect(last(vd)).toBe('The file ends before a whole primary volume descriptor is read: there is no directory tree to read.');
    const set = whole.slice(0, 0x9000);
    expect(at(set).slice(8)).toEqual([[0x8800, 2048], [0x809c, 34], [0x808c, 4], [0x8094, 4], [0x8800, 2048]]);
    expect(say(set)[8]).toContain('after sector 17: the descriptor set has no terminator');
    expect(say(set)[9]).toContain('past the end of the file at 0x9000: the tree is missing');
    const dir = whole.slice(0, 0xa910);
    expect(say(dir)[9]).toContain('The file ends at 0xA910, inside it');
    expect(say(dir)[12]).toContain('needs 130 bytes, past the end of the directory data at 0xA910');
    const data = whole.slice(0, 0xd810);
    expect(say(data)[14]).toContain('The file ends at 0xD810: only 16 bytes of it are here');
    expect(last(data)).toContain('but the file ends at 0xD810: 4,080 bytes are missing, so the image is cut');
    expect(at(data).at(-1)).toEqual([0xd800, 16]);
    for (const b of [sys, vd, set, dir, data]) same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x8000 ? 0x1000 : 0x40) same(whole.slice(0, n));
    }
  });

  test('hostile sizes and descriptor floods do not throw or run long', () => {
    for (const p of PRESETS) {
      const b = load(p);
      both32(b, 0x8050, 0xffffffff);
      both32(b, 0x809c + 10, 0xffffffff);
      both32(b, 0x8084, 0xffffffff);
      const start = performance.now();
      same(b);
      expect(last(b)).toContain('so the image is cut');
      expect(performance.now() - start).toBeLessThan(500);
    }
    // 64 unknown descriptors and no terminator
    const big = new Uint8Array(4 << 20);
    for (let s = 16; s < 16 + 70; s++) big.set([3, 0x43, 0x44, 0x30, 0x30, 0x31, 1], s * 2048);
    const start = performance.now();
    same(big);
    expect(at(big)).toEqual([[0, 0x8000], [0x8000, 7], [79 * 2048, 7], [0x8000, 7]]);
    expect(say(big)[2]).toBe('After 64 descriptors there is still no terminator: this walk stops looking at sector 79.');
    expect(last(big)).toContain('no primary volume descriptor');
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
