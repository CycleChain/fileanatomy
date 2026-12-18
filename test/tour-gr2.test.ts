import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { gr2 } from '../src/formats/gr2';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/gr2/' + path));
/** Runs the GR2 parser directly, so cut files keep their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  gr2(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => tour(b, lang).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!;
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const HEADER = [[0, 16], [16, 4], [20, 4], [0x20, 4], [0x24, 4], [0x28, 4], [0x2c, 4], [0x30, 4], [0x44, 4]];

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

describe('GR2 read-order tour', () => {
  test('sample: magic block, file header, three section headers, two sections, one relocation, then the root', () => {
    const b = load('sample.gr2');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x68, 44], [0x94, 44], [0xc0, 44], [0xec, 24], [0x104, 16], [0x114, 12], [0xec, 24], [0xec, 24]]);
    const s = say(b);
    expect(s[0]).toContain('little-endian, 32-bit Granny signature');
    expect(s[1]).toContain('it says the magic block, file header and section headers end at 0xEC');
    expect(s[7]).not.toContain('headers size says');
    expect(s[8]).toBe('Read the tag, 0x80000037: it names the type layout the objects were written with.');
    expect(s[12]).toContain('with pointers still to fill in');
    expect(s[13]).toContain('it has no relocations, so no pointer in it needs filling in');
    expect(say(b, 'tr')[9]).toContain('0x114 konumunda 1 yer değiştirme var, dönüştürme girdisi yok');
    expect(s[3]).toContain('the file header is 72 bytes, so it ends at 0x68');
    expect(s[5]).toContain('over the 184 bytes from 0x68 to the end: it matches');
    expect(s[6]).toContain('0x20 + 0x48 = 0x68');
    expect(s[7]).toContain('3 headers of 44 bytes, 0x68 to 0xEC');
    expect(s[9]).toContain('24 bytes on disk at 0xEC, 24 bytes once loaded. It lists 1 relocation at 0x114 and no marshalling entries');
    expect(s[11]).toContain('0 bytes on disk at 0x114');
    expect(s[14]).toContain('fills the pointer at 0x0 in section 0 with the address of section 0 + 0x8');
    expect(s[16]).toContain('the object starts at 0xEC + 0x0 = 0xEC, within the 24 bytes left');
    same(b);
  });

  test('version 6: a 56-byte file header ending at 0x58', () => {
    const b = load('presets/v6.gr2');
    expect(at(b)).toEqual([...HEADER, [0x58, 44], [0x84, 44], [0xb0, 28], [0xcc, 16], [0xdc, 12], [0xb0, 28], [0xb0, 28]]);
    expect(say(b)[3]).toContain('Read the version, 6: the file header is 56 bytes, so it ends at 0x58');
    expect(say(b)[5]).toContain('144 bytes from 0x58');
    same(b);
  });

  test('big-endian: fields read big-endian, and the marshalling table after the relocations', () => {
    const b = load('presets/big-endian.gr2');
    expect(at(b)).toEqual([...HEADER, [0x68, 44], [0x94, 44], [0xc0, 28], [0xdc, 16], [0xec, 12], [0xf8, 16], [0xc0, 28], [0xc0, 28]]);
    const s = say(b);
    expect(s[0]).toContain('big-endian, 32-bit');
    expect(s[14]).toContain('1 marshalling entry of 16 bytes at 0xF8');
    expect(s[14]).toContain('byte-swaps 1 object at 0x14 in section 0 by the type at section 1 + 0x0');
    same(b);
  });

  test('cut files: every length keeps a tour that says where it stops', () => {
    const full = load('sample.gr2');
    for (let n = 16; n <= full.length; n++) same(full.subarray(0, n));
    expect(last(full.subarray(0, 0x18))).toMatchObject({ o: 16, n: 8 });
    expect(last(full.subarray(0, 0x18)).say).toContain('The magic block stops after 24 bytes');
    expect(last(full.subarray(0, 0x30))).toMatchObject({ o: 0x20, n: 16 });
    expect(last(full.subarray(0, 0x30)).say).toContain('The file header stops after 16 bytes');
    expect(last(full.subarray(0, 0x50))).toMatchObject({ o: 0x34, n: 0x1c });
    const c = full.subarray(0, 0x10c);
    const s = say(c);
    expect(s[4]).toContain('says 288 bytes, but only 268 bytes are here');
    expect(s[5]).toContain('the file size is wrong, so it is not checked here');
    expect(s[13]).toContain('Only 8 bytes of them are in the file');
    // the relocation table at 0x114 is gone, so its offset field is named instead
    expect(at(c)[14]).toEqual([0x68 + 28, 8]);
    const h = full.subarray(0, 0x80);
    expect(at(h).slice(-3)).toEqual([[0x68, 24], [0x34, 8], [0x3c, 8]]);
    expect(say(h).at(-3)).toContain('The file ends before the first of the 3 section headers');
    expect(say(h).at(-1)).toContain('section 0’s header is not in the file');
  });

  test('a changed data byte breaks the CRC', () => {
    const b = load('sample.gr2').slice();
    b[0x110]! ^= 1;
    expect(say(b)[5]).toContain('it does not match');
  });

  test('a compressed section is named, not decoded', () => {
    const b = load('sample.gr2').slice();
    put32(b, 0x68, 2);
    expect(at(b)).toEqual([...HEADER, [0x68, 44], [0x94, 44], [0xc0, 44], [0xec, 24], [0x104, 16], [0x34, 8], [0x3c, 8]]);
    expect(say(b)[12]).toContain('compressed with Oodle1; this page does not decompress them');
    expect(say(b)[14]).toContain('that section is compressed');
    same(b);
  });

  test('hostile values: huge count, pointers past the end, empty root', () => {
    const big = new Uint8Array(1000);
    big.set(load('sample.gr2'));
    put32(big, 0x30, 0xffffffff);
    const s = say(big);
    expect(s).toContainEqual(expect.stringContaining('Read the other 14 section headers the same way'));
    expect(s).toContainEqual(expect.stringContaining('Only 20 of the 4294967295 section headers'));
    same(big);
    const far = load('sample.gr2').slice();
    put32(far, 0x2c, 0xfffffff0);
    expect(say(far)[6]).toContain('past the end of the file');
    expect(at(far).at(-1)).toEqual([0x3c, 8]);
    same(far);
    const none = load('sample.gr2').slice();
    put32(none, 0x34, 0xffffffff);
    put32(none, 0x3c, 7);
    expect(say(none).slice(-2)).toEqual(['The root type reference, nothing: it is empty.', 'The root object reference, section 7 + 0x0: there are only 3 sections.']);
    same(none);
    const v = load('sample.gr2').slice();
    put32(v, 0x20, 9);
    expect(say(v)[3]).toContain('neither 6 nor 7, the only versions with a known layout; this page reads the rest');
    same(v);
    const hz = load('sample.gr2').slice();
    put32(hz, 0x10, 0x100);
    expect(say(hz)[7]).toContain('0x68 to 0xEC. The headers size says 0x100.');
    same(hz);
    const zero = load('sample.gr2').slice();
    put32(zero, 0x30, 0);
    expect(say(zero).slice(-2)).toEqual(['The root type reference, section 0 + 0x0: there are no sections.', 'The root object reference, section 0 + 0x0: there are no sections.']);
    same(zero);
    const rc = load('sample.gr2').slice();
    put32(rc, 0x68 + 28, 0x11a);
    expect(tour(rc)[14]).toMatchObject({ o: 0x11a, n: 6, say: 'Section 0’s relocation table at 0x11A is cut. None of its 1 entry fits in the file.' });
    expect(say(rc, 'tr')[14]).toBe('Bölüm 0 yer değiştirme tablosu 0x11A konumunda kesilmiş. 1 girdisinden hiçbiri dosyaya sığmıyor.');
    same(rc);
  });
});
