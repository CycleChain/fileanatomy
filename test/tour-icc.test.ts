import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { icc } from '../src/formats/icc';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/icc/' + path));
/** Runs the ICC parser directly: a cut profile may no longer match ICC, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  icc(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const u32 = (x: number) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const HEADER = [[36, 4], [0, 4], [4, 4], [8, 4], [12, 4], [16, 8], [24, 12], [40, 4], [44, 4], [48, 8], [56, 8], [64, 4], [68, 12], [80, 4], [84, 16], [128, 4]];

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

/** A v4 RGB display profile with a D50 illuminant; each tag's data is padded to 4 bytes and placed after the table. */
function profile(tags: [string, number[]][]) {
  const data: number[] = [];
  const table: number[] = [];
  let o = 132 + tags.length * 12;
  for (const [sig, d] of tags) {
    table.push(...chars(sig), ...u32(o), ...u32(d.length));
    const pad = (4 - (d.length % 4)) % 4;
    data.push(...d, ...new Array(pad).fill(0));
    o += d.length + pad;
  }
  const b = new Uint8Array(o);
  put32(b, 0, o);
  b.set([4, 0x40], 8);
  b.set(chars('mntrRGB XYZ '), 12);
  b.set(chars('acsp'), 36);
  b.set([...u32(0xf6d6), ...u32(0x10000), ...u32(0xd32d)], 68);
  put32(b, 128, tags.length);
  b.set(table, 132);
  b.set(data, 132 + table.length);
  return b;
}
const xyz = [...chars('XYZ '), 0, 0, 0, 0, ...u32(0xf6d6), ...u32(0x10000), ...u32(0xd32d)];

describe('ICC read-order tour', () => {
  test('the PCS illuminant is D50 when it rounds to it', () => {
    const b = load('sample.icc');
    put32(b, 76, 0xd32b);
    expect(say(b)[12]).toContain('That is D50');
    put32(b, 76, 0xd340);
    expect(say(b)[12]).toContain('does not round to the D50 white');
    b[8] = 5;
    expect(say(b)[12]).toContain('an iccMAX profile may use another one');
  });

  test('sample: header field by field, the tag table, then each tag’s data with the shared curve once', () => {
    const b = load('sample.icc');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEADER, [0x84, 120], [0xfc, 76], [0x148, 100], [0x1ac, 20], [0x1c0, 44], [0x1ec, 20], [0x200, 20], [0x214, 20], [0x228, 32]]);
    const s = say(b);
    expect(s[0]).toContain('“acsp”');
    expect(s[1]).toContain('584 bytes, exactly the length of the file');
    expect(s[3]).toContain('04 40 00 00: major version 4, and 0x40 splits into minor 4 and bug-fix 0, so version 4.4.0');
    expect(s[4]).toContain('“mntr”: a display profile');
    expect(s[12]).toContain('X = 0xF6D6 ÷ 65536 = 0.9642, Y = 0x10000 ÷ 65536 = 1.0000, Z = 0xD32D ÷ 65536 = 0.8249. That is D50');
    expect(s[14]).toContain('0880E609B11B5BF0007B918E837FB58C: the MD5 of the 584 bytes');
    expect(s[14]).toContain('the same value');
    expect(s[15]).toContain('10 × 12 = 120 bytes from 0x84, up to 0xFC');
    expect(s[16]).toContain('rTRC, gTRC, bTRC share the data at 0x228');
    expect(s[17]).toContain('1 record of 12 bytes. The first, enUS, gives 48 bytes at 0xFC + 0x1C = 0x118: “File Anatomy sRGB sample”');
    expect(s[19]).toContain('X 0.9642, Y 1.0000, Z 0.8249');
    expect(s[20]).toContain('9 s15Fixed16 numbers: 1.0479');
    expect(s[24]).toContain('function 3 (sRGB-style: linear segment, then power) with 5 s15Fixed16 parameters; the gamma g = 0x26666 ÷ 65536 = 2.4000');
    expect(tour(b, 'tr')[17]!.say).toContain('0xFC + 0x1C = 0x118 konumunda 48 byte gösteriyor');
    same(b);
  });

  test('v2 greyscale: textDescriptionType, padding between tags, a single gamma, padding to the end', () => {
    const b = load('presets/gray-v2.icc');
    expect(at(b)).toEqual([...HEADER, [0x84, 48], [0xb4, 118], [0x12c, 45], [0x15c, 20], [0x170, 14], [0x17e, 2]]);
    const s = say(b);
    expect(s[3]).toContain('version 2.1.0');
    expect(s[14]).toContain('all 16 bytes are zero');
    expect(s[17]).toContain('the ASCII count at 0xBC is 28, so the text runs to 0xDC: “File Anatomy gamma 2.2 grey”');
    expect(s[18]).toContain('past 2 zero bytes at 0x12A');
    expect(s[18]).toContain('Type “text”: “No copyright. Made for File Anatomy.”');
    expect(s[19]).toContain('past 3 zero bytes at 0x159');
    expect(s[20]).toContain('the u8Fixed8 gamma 0x233 ÷ 256 = 2.20, so Y = X^2.20');
    expect(s[21]).toContain('The last 2 bytes at 0x17E are zero padding');
    same(b);
  });

  test('v4 scanner: embedded flag, relative intent, two mluc records, a signature tag and curve tables', () => {
    const b = load('presets/scanner.icc');
    expect(at(b)).toEqual([...HEADER, [0x84, 120], [0xfc, 122], [0x178, 100], [0x1dc, 12], [0x1e8, 20], [0x1fc, 20], [0x210, 20], [0x224, 20], [0x238, 44], [0x264, 44], [0x290, 44]]);
    const s = say(b);
    expect(s[4]).toContain('“scnr”: an input profile');
    expect(s[8]).toContain('bit 0 is set, so the profile is embedded in a file');
    expect(s[10]).toContain('0x3, so the media is transparent, matte, positive, colour');
    expect(s[11]).toContain('Rendering intent 1: media-relative colorimetric');
    expect(s[17]).toContain('2 records of 12 bytes. The first, enUS, gives 40 bytes at 0xFC + 0x28 = 0x124: “File Anatomy scanner”');
    expect(s[19]).toContain('Type “sig”: “scnr”');
    expect(s[24]).toContain('16 entries: 16-bit outputs for evenly spaced inputs, from 0 to 65535 of 65535');
    same(b);
  });

  test('cut short: before the tag count, inside the table, inside a tag', () => {
    const full = load('sample.icc');
    const tiny = full.slice(0, 100);
    expect(at(tiny)).toEqual([[0, 100]]);
    expect(say(tiny)[0]).toContain('only 100 bytes');
    same(tiny);

    const table = full.slice(0, 0x90);
    expect(at(table)).toEqual([...HEADER, [0x84, 12], [0x88, 8]]);
    const st = say(table);
    expect(st[1]).toContain('but the file has only 144: the last 440 bytes of the profile are missing');
    expect(st[14]).toContain('not checked here, because the profile is cut short');
    expect(st[15]).toContain('past the profile end at 0x90: only 1 whole entry fits');
    expect(st[17]).toContain('past the end of the file at 0x90, so there is nothing to read');
    same(table);

    const desc = full.slice(0, 0x100);
    expect(say(desc)[17]).toContain('Its data is cut before the type’s fields end.');
    same(desc);

    const cprt = full.slice(0, 0x150);
    const sc = say(cprt);
    expect(at(cprt)).toEqual([...HEADER, [0x84, 120], [0xfc, 76], [0x148, 8], [0xa0, 8], [0xac, 8], [0xb8, 8], [0xc4, 8], [0xd0, 8], [0xdc, 8]]);
    expect(sc[18]).toContain('runs past the end of the file at 0x150: only 8 bytes are here');
    expect(sc[18]).toContain('Its data is cut');
    expect(sc[24]).toContain('Follow rTRC, gTRC, bTRC to 0x228');
    same(cprt);
  });

  test('damaged values: not acsp, unknown class, wrong illuminant, hostile counts, bad pointers, appended bytes', () => {
    const notIcc = load('sample.icc');
    notIcc.set(chars('xxxx'), 36);
    expect(at(notIcc)).toEqual([[36, 4]]);
    expect(say(notIcc)[0]).toContain('“xxxx”, not “acsp”');
    same(notIcc);

    const odd = load('sample.icc');
    odd.set(chars('zzzzRGB Foo '), 12);
    put32(odd, 64, 7);
    put32(odd, 76, -0x10000);
    put32(odd, 84, 1);
    const so = say(odd);
    expect(so[4]).toContain('not one of the seven classes');
    expect(so[5]).toContain('“Foo” is neither XYZ nor Lab');
    expect(so[11]).toContain('outside 0 to 3');
    expect(so[12]).toContain('Z = -0x10000 ÷ 65536 = -1.0000. That does not round to the D50 white');
    expect(so[14]).toContain('which differs: the bytes do not match the ID');
    same(odd);

    const huge = load('sample.icc');
    put32(huge, 128, 0xffffffff);
    const sh = say(huge);
    expect(sh[15]).toContain('4,294,967,295 × 12');
    expect(sh[15]).toContain('only 37 whole entries fit');
    same(huge);

    const none = profile([]);
    expect(at(none)).toEqual(HEADER);
    expect(say(none)[15]).toContain('The profile has no tags');
    same(none);

    const bad = profile([
      ['desc', [...chars('mluc'), 0, 0, 0, 0, ...u32(1), ...u32(12), ...chars('enUS'), ...u32(8), ...u32(0x400)]],
      ['rTRC', [...chars('curv'), 0, 0, 0, 0, ...u32(0x7fffffff)]],
      ['gTRC', [...chars('para'), 0, 0, 0, 0, 0, 9, 0, 0]],
      ['bTRC', [...chars('curv'), 0, 0, 0, 0, ...u32(0)]],
      ['A2B0', [...chars('mft2'), 0, 0, 0, 0, 1, 2, 3, 4]],
      ['wtpt', [1, 2, 3]],
    ]);
    const w = bad.slice();
    const big = new Uint8Array(w.length + 8);
    big.set(w);
    put32(big, 132 + 5 * 12 + 4, 0x10000);
    const sb = say(big);
    expect(sb[17]).toContain(', outside this tag’s data');
    expect(sb[18]).toContain('2,147,483,647 entries: they need 4,294,967,294 bytes');
    expect(sb[19]).toContain('function type 9: the spec defines only 0 to 4');
    expect(sb[20]).toContain('the identity curve');
    expect(sb[21]).toContain('Type “mft2” (lut16Type): its body is not decoded here');
    expect(sb[22]).toContain('past the end of the file');
    expect(sb[23]).toContain('the 8 bytes after');
    expect(at(big).at(-1)).toEqual([w.length, 8]);
    same(big);

    const overlap = profile([['wtpt', xyz]]);
    put32(overlap, 136, 130);
    expect(say(overlap)[17]).toContain('wants tag data on a 4-byte boundary; 0x82 is not. It overlaps the tag table');
    same(overlap);
  });

  test('regressions: cut type headers, v2 desc tail, header pointers, empty tags, bad dates, unaligned padding, table order', () => {
    const full = load('sample.icc');
    const find = (b: Uint8Array, k: string) => say(b).find((x) => x.includes(k)) ?? '';
    // 4 to 7 bytes of an XYZ or sf32 tag: the type is there, the values are not
    for (const [cut, k] of [[0x1ac + 5, 'Follow wtpt'], [0x1c0 + 4, 'Follow chad']] as const) {
      const b = full.slice(0, cut);
      expect(find(b, k)).toContain('Its data is cut');
      expect(find(b, k)).not.toMatch(/X 0|-1 s15/);
      same(b);
    }
    const rec = full.slice(0, 0xfc + 20);
    expect(find(rec, 'Follow desc')).toContain('1 record of 12 bytes. Its data is cut');
    same(rec);

    const gray = load('presets/gray-v2.icc');
    expect(say(gray)[17]).toContain('Then come an empty Unicode part and the 70-byte ScriptCode part, up to 0x12A.');
    put32(gray, 0x8c, 40);
    expect(say(gray)[17]).toContain('The tag ends before the Unicode and ScriptCode parts the type requires.');
    same(gray);

    const head = profile([['wtpt', xyz]]);
    put32(head, 136, 0x44);
    expect(say(head)[17]).toContain('inside the 128-byte header');
    expect(say(head)[17]).not.toContain('tag table');
    same(head);
    const empty = profile([['wtpt', xyz]]);
    put32(empty, 140, 0);
    expect(at(empty)[17]).toEqual([136, 8]);
    expect(say(empty)[17]).toContain('an empty tag');
    same(empty);

    const date = load('sample.icc');
    date[27] = 13;
    date[60 + 3] = 1;
    expect(say(date)[6]).toContain('2026, 13, 1, 0, 0, 0, which do not form a valid date');
    expect(say(date)[10]).toContain('the media is transparent, glossy');
    same(date);

    const pad = profile([['aaaa', [...chars('zzzz'), 0, 0, 0, 0, 1]], ['wtpt', xyz]]);
    expect(say(pad)[18]).toContain('past 3 zero bytes at 0xA5');
    put32(pad, 148, 0xa7);
    expect(say(pad)[18]).not.toContain('pad the previous tag');
    expect(say(pad)[18]).toContain('0xA7 is not');
    same(pad);

    const order = profile([['aaaa', xyz], ['bbbb', xyz], ['cccc', xyz]]);
    put32(order, 160, 0xa8);
    expect(say(order)[16]).toContain('size: aaaa, bbbb, cccc. aaaa, cccc share the data at 0xA8.');
    expect(say(order)[17]).toContain('Follow aaaa, cccc to 0xA8');
    same(order);
  });

  test('many tags: the middle ones are summed up and the walk still ends on the last tag', () => {
    const b = profile(Array.from({ length: 30 }, (_, i) => [`t${String(i).padStart(3, '0')}`, xyz]));
    const steps = tour(b);
    expect(steps.length).toBe(HEADER.length + 1 + 20);
    const sum = steps.at(-2)!;
    expect([sum.o, sum.n]).toEqual([132 + 18 * 12, 11 * 12]);
    expect(sum.say).toContain('The next 11 tags, t018, t019, t020, t021, t022, t023 and 5 more, are found the same way');
    expect(steps.at(-1)!.say).toContain('Follow t029');
    same(b);
  });
});
