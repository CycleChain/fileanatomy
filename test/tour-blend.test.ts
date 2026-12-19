import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { blend } from '../src/formats/blend';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/blend/' + path));
/** Runs the parser directly: a file cut inside its header no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  blend(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const PRESETS = ['sample.blend', 'presets/header-v1.blend', 'presets/ptr32-be.blend', 'presets/ptr64-le.blend'];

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity|e\+/);
  }
}

describe('Blender read-order tour', () => {
  test('sample: the 17-byte header, block header to block header, a summary, DNA1, back to the first block, ENDB', () => {
    const b = load('sample.blend');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([[0, 7], [7, 6], [13, 4], [0x11, 32], [0x4f1, 32], [0xa21, 0x7451 - 0xa21], [0x7451, 32], [0x7471, 134572], [0x31, 1216], [0x2821d, 32]]);
    const s = say(b);
    expect(s[1]).toContain('every block header is 32 bytes: code, SDNA index, 8-byte old address, 64-bit length and 64-bit count');
    expect(s[2]).toContain('0502, Blender 5.2. The first block header follows at 0x11');
    expect(s[3]).toContain('code GLOB, length 1216, SDNA index 171, count 1. Its data starts at 0x31, so the next block header is at 0x31 + 1216 = 0x4F1');
    expect(s[5]).toBe('Walk the next 121 blocks the same way, header to header, from 0xA21 to 0x7451: DATA × 119, ME × 1, MA × 1.');
    expect(s[7]).toContain('993 struct layouts');
    expect(s[8]).toContain('SDNA index 171 is struct FileGlobal in the catalogue, so its 1,216 bytes at 0x31 are read as 1 × FileGlobal');
    expect(s[9]).toContain('code ENDB, length 0');
    expect(say(b).at(-1)).toContain('the walk stops here.');
    expect(tour(b, 'tr')[8]!.say).toContain('0x31 konumundaki 1.216 byte, 1 × FileGlobal olarak okunur');
    expect(tour(b, 'tr')[5]!.say).toBe('Sonraki 121 bloğu aynı biçimde, başlıktan başlığa atlayarak geç, 0xA21 konumundan 0x7451 konumuna: DATA × 119, ME × 1, MA × 1.');
    same(b);
  });

  test('presets: the 17-byte header, 4-byte big-endian and 8-byte little-endian pointers', () => {
    const v1 = load('presets/header-v1.blend');
    expect(at(v1)).toEqual([[0, 7], [7, 6], [13, 4], [0x11, 32], [0x95, 32], [0x111, 32], [0x131, 156], [0x31, 100], [0x1cd, 32]]);
    expect(say(v1)[2]).toContain('0500, Blender 5.0');
    const be = load('presets/ptr32-be.blend');
    expect(at(be)).toEqual([[0, 7], [7, 2], [9, 3], [0xc, 20], [0x78, 20], [0xdc, 20], [0xf0, 156], [0x20, 88], [0x18c, 20]]);
    expect(say(be)[1]).toContain('“_”: 4-byte pointers; and the byte order at 0x8, “V”: big-endian. So every block header is 4 + 4 + 4 + 4 + 4 = 20 bytes');
    expect(say(be)[3]).toContain('code OB, length 88, SDNA index 1, count 1. Its data starts at 0x20, so the next block header is at 0x20 + 88 = 0x78');
    expect(say(be)[7]).toContain('SDNA index 1 is struct Object');
    const le = load('presets/ptr64-le.blend');
    expect(at(le)).toEqual([[0, 7], [7, 2], [9, 3], [0xc, 24], [0x88, 24], [0xfc, 24], [0x114, 156], [0x24, 100], [0x1b0, 24]]);
    expect(say(le)[1]).toContain('“-”: 8-byte pointers; and the byte order at 0x8, “v”: little-endian. So every block header is 4 + 4 + 8 + 4 + 4 = 24 bytes');
    expect(say(le)[2]).toContain('279, Blender 2.79');
    for (const b of [v1, be, le]) same(b);
  });

  test('a cut file says where the walk stops', () => {
    const be = load('presets/ptr32-be.blend');
    expect(last(be.slice(0, 5))).toBe('The file is only 5 bytes long, but the header needs 12: there is no block to read.');
    expect(last(be.slice(0, 12))).toContain('The file ends at 0xC with no further block header: every .blend closes with an ENDB block, so this one is cut. No DNA1 block was reached either.');
    expect(at(be.slice(0, 30)).at(-1)).toEqual([0xc, 18]);
    expect(last(be.slice(0, 30))).toContain('The next block header at 0xC needs 20 bytes, but only 18 bytes are left');
    expect(last(be.slice(0, 100))).toContain('Its data would run from 0x20 to 0x20 + 88 = 0x78, past the end of the file at 0x64: the file is cut inside this block. The walk met no DNA1 block');
    const dna = be.slice(0, 300);
    expect(at(dna).at(-1)).toEqual([0xdc, 20]);
    expect(last(dna)).toContain('code DNA1, length 156');
    expect(last(dna)).toContain('past the end of the file at 0x12C');
    const end = be.slice(0, 0x18c + 4);
    expect(at(end).slice(-2)).toEqual([[0x20, 88], [0x18c, 4]]);
    expect(last(end)).toContain('The next block header at 0x18C needs 20 bytes, but only 4 bytes are left: the file is cut, with no ENDB block.');
    expect(last(load('presets/header-v1.blend').slice(0, 14))).toContain('only 14 bytes long, but the header needs 17');
    const mid = load('sample.blend').slice(0, 8000);
    expect(at(mid).slice(5)).toEqual([[0xa21, 0x1ef8 - 0xa21], [0x1ef8, 32]]);
    expect(say(mid)[5]).toContain('Walk the next 45 blocks');
    for (const b of [be.slice(0, 5), be.slice(0, 12), be.slice(0, 30), be.slice(0, 100), dna, end, mid]) same(b);
  });

  test('a missing DNA1, a broken catalogue and an SDNA index past it are said', () => {
    const no = load('presets/ptr64-le.blend');
    no.set([0x58, 0x58, 0x58, 0x58], 0xfc);
    expect(at(no)).toEqual([[0, 7], [7, 2], [9, 3], [0xc, 24], [0x88, 24], [0xfc, 0x1b0 - 0xfc], [0x1b0, 24]]);
    expect(say(no)[5]).toBe('Walk the next block the same way, header to header, from 0xFC to 0x1B0: XXXX × 1.');
    expect(last(no)).toContain('ENDB closes the file: the walk stops here. The walk met no DNA1 block');
    const bad = load('presets/ptr64-le.blend');
    bad[0x114] = 0;
    expect(say(bad)[6]).toContain('it does not parse as the SDNA mark and NAME, TYPE, TLEN and STRC sections');
    expect(at(bad)).toHaveLength(8);
    const idx = load('presets/ptr64-le.blend');
    idx[0xc + 16] = 99;
    expect(say(idx)[7]).toContain('SDNA index 99 is past the 3 structs in the catalogue, so its data cannot be decoded');
    for (const b of [no, bad, idx]) same(b);
  });

  test('trailing bytes after ENDB are counted', () => {
    const b = new Uint8Array([...load('presets/ptr64-le.blend'), 1, 2, 3]);
    expect(last(b)).toContain('The 3 bytes after it belong to no block.');
    same(b);
  });

  test('every cut of every preset keeps the tour inside the file and the same in both languages', () => {
    for (const p of PRESETS) {
      const whole = load(p);
      for (let n = 1; n <= whole.length; n += n < 0x200 ? 1 : 997) same(whole.slice(0, n));
    }
  });

  test('hostile lengths and block counts do not throw or run long', () => {
    const v1 = load('presets/header-v1.blend');
    new DataView(v1.buffer).setBigUint64(0x11 + 16, 0xffffffffffffffffn, true);
    expect(last(v1)).toContain('length 18446744073709551615');
    expect(last(v1)).toContain('0x31 + 18446744073709551615 = 0x10000000000000030, past the end of the file at 0x1ED');
    const le = load('presets/ptr64-le.blend');
    new DataView(le.buffer).setUint32(0x88 + 4, 0xffffffff, true);
    expect(at(le).at(-1)).toEqual([0x88, 24]);
    for (const b of [v1, le]) same(b);
    // 60,000 empty DATA blocks: the walk stops at 50,000 and says so
    const many = new Uint8Array(12 + 60_000 * 24);
    many.set(load('presets/ptr64-le.blend').subarray(0, 12));
    for (let i = 0; i < 60_000; i++) many.set([0x44, 0x41, 0x54, 0x41], 12 + i * 24);
    const start = performance.now();
    expect(at(many).slice(3)).toEqual([[0xc, 24], [0x24, 24], [0x3c, 0x124f74 - 0x3c], [0x124f74, 24], [0x124f8c, 240_000]]);
    expect(say(many)[5]).toBe('Walk the next 49,997 blocks the same way, header to header, from 0x3C to 0x124F74: DATA × 49,997.');
    expect(last(many)).toContain('This walk stops after 50,000 blocks; the 240,000 bytes from 0x124F8C on are not walked. No DNA1 block came before that point.');
    expect(say(many)[6]).not.toContain('DNA1');
    same(many);
    expect(performance.now() - start).toBeLessThan(3000);
  });
  test('raw data, a 64-bit count and a struct with no type name are not decoded as structs', () => {
    // SDNA index 0 is raw data (REND, TEST): the decode step skips it for the next block with a real struct
    const raw = load('presets/ptr64-le.blend');
    raw.set([0x52, 0x45, 0x4e, 0x44], 0xc);
    new DataView(raw.buffer).setUint32(0xc + 16, 0, true);
    expect(say(raw)[3]).toContain('A nonzero SDNA index names a struct in the DNA1 catalogue; 0 marks raw data.');
    expect(at(raw)[7]).toEqual([0xa0, 92]);
    expect(say(raw)[7]).toContain('SDNA index 2 is struct');
    expect(say(raw).join(' ')).not.toContain('SDNA index 0 is struct');
    const n = load('presets/header-v1.blend');
    new DataView(n.buffer).setBigUint64(0x11 + 24, 0xffffffffffffffffn, true);
    expect(say(n)[3]).toContain('count 18446744073709551615.');
    expect(say(n)[7]).toContain('read as 18446744073709551615 × Object');
    // the STRC entry of struct 1 names type 200, past the type list
    const ty = load('presets/ptr64-le.blend');
    const q = [...ty.keys()].find((i) => i > 0x114 && String.fromCharCode(...ty.subarray(i, i + 4)) === 'STRC')!;
    const fields = new DataView(ty.buffer).getUint16(q + 8 + 2, true);
    new DataView(ty.buffer).setUint16(q + 8 + 4 + 4 * fields, 200, true);
    expect(say(ty)[7]).toContain('SDNA index 1 is a struct whose type number lies past the catalogue’s type list');
    for (const b of [raw, n, ty]) same(b);
  });
  test('a name count past the DNA1 block ends the catalogue instead of rescanning the file', () => {
    const b = load('presets/ptr64-le.blend');
    new DataView(b.buffer).setUint32(0x114 + 8, 0xffffffff, true);
    const start = performance.now();
    expect(say(b)[6]).toContain('it does not parse as the SDNA mark');
    expect(performance.now() - start).toBeLessThan(1000);
    same(b);
  });

  test('a three-digit version from 300 on has a one-digit minor: 305 is 3.5, 279 stays 2.79', () => {
    const b = load('presets/ptr64-le.blend');
    for (const [v, name] of [['305', '3.5'], ['300', '3.0'], ['279', '2.79'], ['280', '2.80']] as const) {
      b.set(new TextEncoder().encode(v), 9);
      expect(say(b).some((s) => s.includes(`${v}, Blender ${name}.`))).toBe(true);
      const B = builder(translator('en'));
      blend(b, B);
      expect(B.done(b).fields.find((f) => f.name === 'Blender version')?.val).toBe(name);
    }
  });
});
