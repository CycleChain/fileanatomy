import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { dicom } from '../src/formats/dicom';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/dicom/' + path));
/** Runs the DICOM parser directly, so cut files that no longer match still get their tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  dicom(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined(?! length)|NaN|\[object|Infinity/);
  }
}

const u16 = (v: number, le = true) => (le ? [v & 255, v >> 8] : [v >> 8, v & 255]);
const u32 = (v: number, le = true) => {
  const x = [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
  return le ? x : x.reverse();
};
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const str = (s: string) => chars(s.length & 1 ? s + '\0' : s);
const LONG = new Set(['OB', 'OW', 'SQ', 'UN', 'UT']);
/** An explicit VR element; `len` overrides the stored length. */
const el = (g: number, e: number, vr: string, data: number[], len = data.length, le = true) =>
  [...u16(g, le), ...u16(e, le), ...chars(vr), ...(LONG.has(vr) ? [0, 0, ...u32(len, le)] : u16(len, le)), ...data];
const imp = (g: number, e: number, data: number[], len = data.length) => [...u16(g), ...u16(e), ...u32(len), ...data];
const item = (e: number, len: number, data: number[] = []) => [...u16(0xfffe), ...u16(e), ...u32(len), ...data];
const us = (g: number, e: number, v: number, le = true) => el(g, e, 'US', u16(v, le), 2, le);
const UNDEF = 0xffffffff;
/** Preamble, DICM, a meta group (group length unless `gl` is false, version, transfer syntax `ts`), then `body`. */
function dcm(ts: string, body: number[], gl = true) {
  const rest = [...el(2, 1, 'OB', [0, 1]), ...el(2, 0x10, 'UI', str(ts))];
  return new Uint8Array([...new Array(128).fill(0), ...chars('DICM'), ...(gl ? el(2, 0, 'UL', u32(rest.length)) : []), ...rest, ...body]);
}
const image = (r: number, c: number, bits: number, rep = 0) => [...us(0x28, 2, 1), ...us(0x28, 0x10, r), ...us(0x28, 0x11, c), ...us(0x28, 0x100, bits), ...us(0x28, 0x103, rep)];
const META = [[0, 128], [0x80, 4], [0x84, 12], [0xf2, 28], [0x154, 8]];
const KEYS = [[0x1c2, 10], [0x1d8, 18], [0x1ea, 12], [0x1f6, 48], [0x256, 10], [0x274, 10], [0x27e, 10], [0x288, 10], [0x2a6, 10]];

describe('DICOM read-order tour', () => {
  test('sample: preamble, DICM, group length, transfer syntax, meta end, the basics, the image module and the pixel arithmetic', () => {
    const b = load('sample.dcm');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...META, ...KEYS, [0x2b0, 76]]);
    const s = say(b);
    expect(s[0]).toContain('128-byte preamble: all zero here');
    expect(s[1]).toContain('“DICM”, the Part 10 prefix');
    expect(s[2]).toContain('Group Length: 196. It counts the bytes after it, so the meta group ends at 0x90 + 196 = 0x154');
    expect(s[3]).toContain('Step over 3 more elements from 0x90');
    expect(s[3]).toContain('1.2.840.10008.1.2.1 (Explicit VR Little Endian)');
    expect(s[4]).toContain('changes at 0x154, where the group length said the meta group ends. From here, read explicit VR little endian');
    expect(s[5]).toContain('Step over 3 more elements from 0x154. Read Modality (0008,0060) at 0x1C2: OT');
    expect(s[6]).toContain('Patient’s Name (0010,0010) at 0x1D8: ANONYMOUS');
    expect(s[12]).toContain('Bits Allocated (0028,0100) at 0x288: 8 bit');
    expect(s[13]).toContain('0 means unsigned samples');
    expect(s[14]).toContain('OB, 64 bytes of native pixels from 0x2BC. Rows × Columns × Samples per Pixel × Bits Allocated / 8 = 8 × 8 × 1 × 8 / 8 = 64: it matches. It runs to the end of the file');
    expect(tour(b, 'tr')[14]!.say).toContain('0x2BC konumundan başlayan 64 byte’lık ham piksel');
    same(b);
  });

  test('implicit VR: the meta group stays explicit, then tag and 32-bit length with no VR', () => {
    const b = load('presets/implicit.dcm');
    expect(at(b)).toEqual([[0, 128], [0x80, 4], [0x84, 12], [0xf2, 26], [0x152, 8], [0x1c0, 10], [0x1d6, 18], [0x1e8, 12], [0x1f4, 48], [0x254, 10], [0x272, 10], [0x27c, 10], [0x286, 10], [0x2a4, 10], [0x2ae, 72]]);
    const s = say(b);
    expect(s[3]).toContain('1.2.840.10008.1.2 (Implicit VR Little Endian)');
    expect(s[4]).toContain('read implicit VR little endian: each element is a tag and a 32-bit length, and the VR comes from the data dictionary');
    expect(s[14]).toContain('Pixel Data (7FE0,0010) at 0x2AE: 64 bytes of native pixels from 0x2B6');
    same(b);
  });

  test('sequence of undefined length: its header, then the delimiter after its items', () => {
    const b = load('presets/sequence.dcm');
    expect(at(b).slice(5, 9)).toEqual([[0x1c2, 10], [0x1d8, 12], [0x2a4, 8], [0x2ac, 18]]);
    expect(at(b).at(-1)).toEqual([0x384, 76]);
    const s = say(b);
    expect(s[6]).toContain('Referenced Image Sequence (0008,1140) at 0x1D8 has undefined length (FFFFFFFF)');
    expect(s[7]).toContain('After 2 items, the sequence delimiter (FFFE,E0DD) at 0x2A4 closes it; the data set goes on at 0x2AC');
    expect(tour(b, 'tr')[7]!.say).toContain('2 öğeden sonra');
    // cut inside the second item: the file ends before the delimiter
    const c = b.slice(0, 0x200);
    expect(at(c).slice(-2)).toEqual([[0x1d8, 12], [0x1d8, 40]]);
    expect(last(c)).toContain('The file ends at 0x200 after 1 item, before the sequence delimiter (FFFE,E0DD): the sequence is cut');
    same(b);
    same(c);
  });

  test('16-bit OW pixels: the arithmetic doubles', () => {
    const b = load('presets/16bit.dcm');
    expect(at(b)).toEqual([...META, ...KEYS.slice(0, 7), [0x288, 10], [0x2a6, 10], [0x2b0, 44]]);
    expect(say(b)[10]).toContain('Rows (0028,0010) at 0x274: 4 px');
    expect(last(b)).toContain('OW, 32 bytes of native pixels from 0x2BC. Rows × Columns × Samples per Pixel × Bits Allocated / 8 = 4 × 4 × 1 × 16 / 8 = 32: it matches');
    same(b);
  });

  test('cut at every length: never throws, both languages agree, and the last step says where it stops', () => {
    for (const f of ['sample.dcm', 'presets/implicit.dcm', 'presets/sequence.dcm', 'presets/16bit.dcm']) {
      const full = load(f);
      for (let n = 1; n < full.length; n++) same(full.slice(0, n));
    }
    const b = load('sample.dcm');
    expect(at(b.slice(0, 100))).toEqual([[0, 100]]);
    expect(last(b.slice(0, 100))).toContain('only 100 bytes long: shorter than the 128-byte preamble');
    expect(last(b.slice(0, 130))).toContain('Only 2 bytes follow the preamble: the 4-byte “DICM” prefix is cut');
    expect(last(b.slice(0, 0x130))).toContain('The file ends at 0x130 inside the meta group: there is no data set. The last one, at 0x10E, declares 42 bytes, but only 26 bytes are left');
    expect(at(b.slice(0, 0x158)).at(-1)).toEqual([0x154, 4]);
    expect(last(b.slice(0, 0x158))).toContain('At 0x154, only 4 bytes are left: too few for a tag and a length');
    expect(last(b.slice(0, 0x270))).toContain('Step over the last element, from 0x260; the data set ends with the file at 0x270. The last one, at 0x260, declares 12 bytes, but only 8 bytes are left: the file is cut. Pixel Data (7FE0,0010) is never reached');
    expect(at(b.slice(0, 0x2b3)).at(-1)).toEqual([0x2b0, 3]);
    expect(at(b.slice(0, 0x2c0)).at(-1)).toEqual([0x2b0, 16]);
    expect(last(b.slice(0, 0x2c0))).toContain('= 64: it matches. It declares 64 bytes, but only 4 bytes are left: the file is cut');
  });

  test('encapsulated pixel data: Basic Offset Table, fragments, delimiter; and when it is cut', () => {
    const body = [...image(2, 2, 8), ...el(0x7fe0, 0x10, 'OB', [], UNDEF), ...item(0xe000, 4, [0, 0, 0, 0]), ...item(0xe000, 6, [1, 2, 3, 4, 5, 6]), ...item(0xe000, 2, [7, 8]), ...item(0xe0dd, 0)];
    const b = dcm('1.2.840.10008.1.2.4.50', body);
    expect(at(b).slice(-4)).toEqual([[0xee, 12], [0xfa, 12], [0x106, 24], [0x11e, 8]]);
    const s = say(b);
    expect(s.at(-4)).toContain('it has undefined length (FFFFFFFF), so the pixels are encapsulated');
    expect(s.at(-3)).toContain('Basic Offset Table. Its 4 bytes hold 1 32-bit offset, one per frame');
    expect(s.at(-2)).toContain('Then 2 fragments from 0x106 to 0x11E hold 8 bytes of compressed data');
    expect(s.at(-1)).toContain('The sequence delimiter (FFFE,E0DD) at 0x11E ends the pixel data');
    expect(last(b.slice(0, 0x110))).toContain('1 fragment from 0x106 to 0x110 holds 2 bytes of compressed data. It declares 6 bytes, but only 2 bytes are left');
    expect(at(b.slice(0, 0x11e)).at(-1)).toEqual([0x114, 10]);
    expect(last(b.slice(0, 0x11e))).toContain('The file ends at 0x11E before the sequence delimiter (FFFE,E0DD): the pixel data is cut');
    same(b);
    for (let n = 0xee; n < b.length; n++) same(b.slice(0, n));
    const empty = dcm('1.2.840.10008.1.2.4.50', [...el(0x7fe0, 0x10, 'OB', [], UNDEF), ...item(0xe000, 0), ...item(0xe0dd, 0)]);
    expect(say(empty).at(-2)).toContain('Its length is 0, so it gives no frame offsets');
    const none = dcm('1.2.840.10008.1.2.4.50', [...el(0x7fe0, 0x10, 'OB', [], UNDEF), ...el(8, 0x60, 'CS', str('CT'))]);
    expect(say(none).at(-2)).toContain('The tag at 0xC8 is (0008,0060), neither an item nor the sequence delimiter (FFFE,E0DD): the pixel data is not closed. No item follows, not even the Basic Offset Table');
    same(empty);
    same(none);
  });

  test('big endian, deflated, no group length, frames, 1-bit pixels, odd length', () => {
    const be = dcm('1.2.840.10008.1.2.2', [...us(0x28, 0x10, 2, false), ...us(0x28, 0x11, 2, false), ...us(0x28, 0x100, 16, false), ...el(0x7fe0, 0x10, 'OW', new Array(8).fill(1), 8, false)]);
    expect(say(be)[4]).toContain('read explicit VR big endian');
    expect(say(be)[5]).toContain('Rows (0028,0010) at 0xBA: 2 px');
    expect(last(be)).toContain('2 × 2 × 1 × 16 / 8 = 8: it matches. Samples per Pixel is missing, 0 or not a US value, so this counts 1');
    const df = dcm('1.2.840.10008.1.2.1.99', [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(at(df).at(-1)).toEqual([0xbc, 9]);
    expect(last(df)).toContain('one raw DEFLATE stream of the data set; this page does not inflate it');
    const x = dcm('1.2.840.10008.1.2.1', [...el(0x28, 8, 'IS', str('3 ')), ...image(2, 3, 1, 1), ...el(0x10, 0x10, 'PN', chars('ABC')), ...el(0x7fe0, 0x10, 'OB', [0, 0, 0, 0])], false);
    const s = say(x);
    expect(s[3]).toContain('There is no group length first, so the meta group runs until the group number changes, at 0xAE');
    expect(s[4]).toContain('Number of Frames (0028,0008) at 0xAE: 3');
    expect(s[8]).toContain('Each sample takes 1 bit in Pixel Data');
    expect(s[9]).toContain('1 means two’s complement (signed) samples');
    expect(s[10]).toContain('Its length, 3, is odd, which PS3.5 does not allow');
    expect(s[11]).toContain('Rows × Columns × Number of Frames × Samples per Pixel × Bits Allocated / 8 = 2 × 3 × 3 × 1 × 1 / 8 = 3, rounded up: it matches, plus one pad byte');
    x[x.length - 8] = 6; // the pixel data length, 4 → 6, now past the end
    expect(last(x)).toContain('the element declares 6 bytes: they do not match. It declares 6 bytes, but only 4 bytes are left');
    for (const b of [be, df, x]) same(b);
  });

  test('implicit sequence, a stray item tag, no DICM, a non-zero preamble, and more elements than are mapped', () => {
    const sq = dcm('1.2.840.10008.1.2', [...imp(8, 0x1140, [...item(0xe000, UNDEF), ...item(0xe00d, 0), ...item(0xe0dd, 0)], UNDEF), ...imp(0x7fe0, 0x10, [1, 2])]);
    expect(at(sq).slice(-3)).toEqual([[0xb8, 8], [0xd0, 8], [0xd8, 10]]);
    expect(last(sq)).toContain('Rows, Columns or Bits Allocated is missing before it, 0 or not a US value, so the expected length cannot be worked out');
    const stray = dcm('1.2.840.10008.1.2.1', [...el(8, 0x60, 'CS', str('CT')), ...item(0xe00d, 0), 1, 2]);
    expect(at(stray).at(-1)).toEqual([0xc4, 10]);
    expect(last(stray)).toContain('The tag at 0xC4 is (FFFE,E00D), an item tag outside any sequence: the data set stops there, and the last 10 bytes are not read as elements. The data set has no Pixel Data');
    const no = dcm('1.2.840.10008.1.2.1', []);
    no[0] = 0x49;
    no[128] = 0x58;
    expect(at(no)).toEqual([[0, 128], [0x80, 4]]);
    expect(say(no)[0]).toContain('1 of its bytes is not zero here');
    expect(last(no)).toContain('not “DICM”. PS3.10 requires the prefix there');
    const many: number[] = [];
    for (let i = 0; i < 5001; i++) many.push(...el(8, 0x60, 'CS', str('CT')));
    const big = dcm('1.2.840.10008.1.2.1', many);
    expect(last(big)).toContain('Step over 4,996 more elements from 0xC4. This page maps only the first 5,000 elements one by one');
    expect(last(big)).toContain('Pixel Data (7FE0,0010) is not among the mapped elements');
    for (const b of [sq, stray, no, big]) same(b);
  });

  test('hostile files: the element cap inside the meta group or a sequence, a fake delimiter, zero or repeated image values, two transfer syntaxes, a group length that is not UL', () => {
    const meta: number[] = [];
    for (let i = 0; i < 5005; i++) meta.push(...el(2, 0x13, 'SH', str('AB')));
    const capMeta = new Uint8Array([...dcm('1.2.840.10008.1.2.1', []), ...meta, ...el(8, 0x60, 'CS', str('CT'))]);
    expect(last(capMeta)).toContain('the rest of the meta group, from 0xC3EC to the end, is not mapped one by one. The data set is never reached');
    expect(last(capMeta)).not.toContain('too few');
    const its: number[] = [];
    for (let i = 0; i < 5005; i++) its.push(...item(0xe000, 0));
    const capSeq = dcm('1.2.840.10008.1.2.1', [...el(8, 0x1140, 'SQ', [...its, ...item(0xe0dd, 0)], UNDEF), ...el(8, 0x60, 'CS', str('CT'))]);
    expect(at(capSeq).at(-1)).toEqual([0x9ce6, 90]);
    expect(last(capSeq)).toContain('the rest of the sequence, from 0x9CE6 to the end, is not mapped one by one. Pixel Data (7FE0,0010) is not among the mapped elements');
    expect(last(capSeq)).not.toContain('cut');
    // a defined-length item whose last 8 bytes look like a sequence delimiter
    const fake = dcm('1.2.840.10008.1.2.1', [...el(8, 0x1140, 'SQ', item(0xe000, 8, item(0xe0dd, 0)), UNDEF), ...el(0x10, 0x10, 'PN', str('AB'))]);
    expect(say(fake).join(' ')).not.toContain('closes it');
    expect(say(fake).join(' ')).toContain('the tag at 0xD6 is (0010,0010), not the sequence delimiter');
    const px = (pre: number[]) => last(dcm('1.2.840.10008.1.2.1', [...pre, ...el(0x7fe0, 0x10, 'OB', [0, 0])]));
    expect(px([...us(0x28, 2, 0), ...us(0x28, 0x10, 0), ...us(0x28, 0x11, 2), ...us(0x28, 0x100, 8)])).toContain('Rows, Columns or Bits Allocated is missing before it, 0 or not a US value');
    expect(px([...us(0x28, 2, 0), ...us(0x28, 0x10, 1), ...us(0x28, 0x11, 2), ...us(0x28, 0x100, 8)])).toContain('= 2: it matches. Samples per Pixel is missing, 0 or not a US value, so this counts 1');
    expect(px([...el(0x28, 8, 'IS', str('0 ')), ...us(0x28, 0x10, 1), ...us(0x28, 0x11, 2), ...us(0x28, 0x100, 8)])).toContain('Number of Frames is not a positive whole number');
    // native YBR_FULL_422 stores 2 samples per pixel though it declares 3 (PS3.3 C.7.6.3.1.2)
    const ybr = (pi: string) => px([...us(0x28, 2, 3), ...el(0x28, 4, 'CS', str(pi)), ...us(0x28, 0x10, 1), ...us(0x28, 0x11, 1), ...us(0x28, 0x100, 8)]);
    expect(ybr('YBR_FULL_422')).toContain('Samples per Pixel is 3) × Bits Allocated / 8 = 1 × 1 × 2 × 8 / 8 = 2: it matches.');
    expect(ybr('YBR_FULL')).toContain('= 1 × 1 × 3 × 8 / 8 = 3, but the element declares 2 bytes');
    // the tour shows the first Rows, so the arithmetic uses it too
    expect(px([...us(0x28, 0x10, 1), ...us(0x28, 0x10, 4), ...us(0x28, 0x11, 2), ...us(0x28, 0x100, 8)])).toContain('= 1 × 2 × 1 × 8 / 8 = 2: it matches');
    const two = new Uint8Array([...dcm('1.2.840.10008.1.2.1', []).slice(0, 132), ...el(2, 0x10, 'UI', str('1.2.840.10008.1.2.1')), ...el(2, 0x10, 'UI', str('1.2.840.10008.1.2')), ...imp(8, 0x60, str('CT'))]);
    expect(say(two)[3]).toContain('A later Transfer Syntax UID at 0xA0 says 1.2.840.10008.1.2; this page goes by that last one');
    expect(say(two)[3]).toContain('read implicit VR little endian');
    const gl = dcm('1.2.840.10008.1.2.1', [...el(8, 0x60, 'CS', str('CT'))]);
    gl[136] = 0x55;
    gl[137] = 0x53; // the group length's VR, UL → US
    expect(say(gl)[4]).toContain('The group length is not a whole UL, so the meta group runs until the group number changes, at 0xBA');
    for (const b of [capMeta, capSeq, fake, two, gl]) same(b);
  });
});
