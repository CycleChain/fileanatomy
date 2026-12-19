import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/avif/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);
/** The one step whose sentence holds `text`. */
const step = (b: Uint8Array, text: string) => {
  const hit = tour(b).filter((s) => s.say.includes(text));
  expect(hit.map((s) => s.say)).toHaveLength(1);
  return hit[0]!;
};

const u16 = (x: number) => [(x >>> 8) & 255, x & 255];
const u32 = (x: number) => [...u16(x >>> 16), ...u16(x)];
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const box = (type: string, body: number[]) => [...u32(body.length + 8), ...chars(type), ...body];
const full = (type: string, v: number, body: number[], flags = 0) => box(type, [v, 0, 0, flags, ...body]);
const hex = (n: number) => '0x' + n.toString(16).toUpperCase();

const FTYP = (brand = 'avif') => box('ftyp', [...chars(brand), 0, 0, 0, 0, ...chars('mif1')]);
const HDLR = full('hdlr', 0, [0, 0, 0, 0, ...chars('pict'), ...new Array(13).fill(0)]);
const PITM = full('pitm', 0, u16(1));
const infe = (id: number, type: string) => full('infe', 2, [...u16(id), 0, 0, ...chars(type), 0]);
const iinf = (...e: number[][]) => full('iinf', 0, [...u16(e.length), ...e.flat()]);
const ISPE = full('ispe', 0, [...u32(64), ...u32(32)]);
const AV1C = box('av1C', [0x81, 0x20, 0x60, 0]);
/** hvcC with 2-byte NAL unit lengths. */
const HVCC = box('hvcC', [1, 1, ...new Array(15).fill(0), 0xf8, 0xf8, 0, 0, 0x0d, 0]);
/** Each entry: item ID and its raw one-byte property indexes. */
const iprp = (props: number[][], ...links: [number, number[]][]) =>
  box('iprp', [...box('ipco', props.flat()), ...full('ipma', 0, [...u32(links.length), ...links.flatMap(([id, p]) => [...u16(id), p.length, ...p])])]);
const ref = (type: string, from: number, ...to: number[]) => box(type, [...u16(from), ...u16(to.length), ...to.flatMap(u16)]);
// a temporal delimiter, then a sequence header and a 2-byte frame that has no size field
const AV1 = [0x12, 0, 0x0a, 1, 0x18, 0x30, 9, 9];

interface Loc { id: number; cm?: number; base?: number; ext: [number, number][]; dref?: number }
/** iloc with 4-byte offsets and lengths, and `bs` / `is` bytes for base offsets and extent indexes. */
const iloc = (v: number, items: Loc[], bs = 0, is = 0) => {
  const n = v === 2 ? u32 : u16;
  const wide = (w: number, x: number) => (w === 8 ? [0, 0, 0, 0, ...u32(x)] : w ? u32(x) : []);
  return full('iloc', v, [0x44, (bs << 4) | is, ...n(items.length), ...items.flatMap((x) => [...n(x.id), ...(v ? u16(x.cm ?? 0) : []), ...u16(x.dref ?? 0), ...wide(bs, x.base ?? 0), ...u16(x.ext.length), ...x.ext.flatMap(([o, l]) => [...(v ? wide(is, 1) : []), ...u32(o), ...u32(l)])])]);
};
/** ftyp, meta and mdat; `parts` gets the file offset of the first mdat byte. */
const file = (parts: (data: number) => number[][], data = AV1, brand = 'avif') => {
  const meta = (o: number) => full('meta', 0, parts(o).flat());
  const o = FTYP(brand).length + meta(0).length + 8;
  return new Uint8Array([...FTYP(brand), ...meta(o), ...box('mdat', data)]);
};
const still = (loc: (o: number) => number[], type = 'av01', cfg = AV1C) => (o: number) => [HDLR, PITM, iinf(infe(1, type)), iprp([ISPE, cfg], [1, [1, 0x82]]), loc(o)];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThanOrEqual(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('AVIF read-order tour', () => {
  test('sample: ftyp, meta, hdlr, pitm, infe, ipma, four properties, iloc, then the OBUs in mdat', () => {
    const b = load('sample.avif');
    expect(at(b)).toEqual([[0, 32], [0x20, 8], [0x2c, 33], [0x4d, 14], [0x87, 26], [0x104, 7], [0xb1, 20], [0xc5, 16], [0xd5, 12], [0xe1, 19], [0x20, 8], [0x5b, 16], [0x6b, 14], [0x113, 27], [0x113, 2], [0x115, 3], [0x11c, 2]]);
    const s = says(b);
    expect(s[0]).toContain('Major brand avif, compatible with avif, mif1, miaf, MA1B. The avif brand says the main image is an AV1 image');
    expect(s[1]).toContain('Next box: 0x20 + 235 = 0x10B.');
    expect(s[2]).toContain('handler type pict');
    expect(s[3]).toContain('has item ID 1');
    expect(s[4]).toContain('item 1 has type av01');
    expect(s[5]).toContain('4 properties in ipco, counted from 1: 1, 2, 3 (essential), 4.');
    expect(s[6]).toContain('8 × 8 pixels');
    expect(s[7]).toContain('3 channels, bits per channel 8, 8, 8');
    expect(s[8]).toContain('AV1 profile 0, 8 bits per sample, chroma 4:2:0. Marked essential.');
    expect(s[9]).toContain('primaries 1, transfer 13, matrix 6, full range');
    expect(s[10]).toContain('meta has no iref box');
    expect(s[11]).toContain('extent offset 4, extent length 4, base offset 0.');
    expect(s[12]).toContain('starts at 0x113 and is 27 bytes long');
    expect(s[13]).toContain('Jump to 0x113: the first coded byte of item 1. This extent is 27 bytes, inside the mdat at 0x10B.');
    expect(s[14]).toContain('type 2, a temporal delimiter');
    expect(s[15]).toContain('type 1, a sequence header. Its payload is 5 bytes, up to 0x11C. Its first byte 0x18 gives profile 0, still_picture 1 and reduced_still_picture_header 1.');
    expect(s[16]).toContain('type 6, a frame, its header and coded tiles together. Its payload is 16 bytes, up to 0x12E.');
    // the bytes the sentences name
    expect([...b.subarray(0x113, 0x118)]).toEqual([0x12, 0, 0x0a, 5, 0x18]);
    expect(0x11c + 2 + 16).toBe(b.length);
    same(b);
  });

  test('alpha: auxl points from item 2 to the primary item, auxC names it, and its own bytes come last', () => {
    const b = load('presets/alpha.avif');
    expect(step(b, 'iref, auxl: item 2 is an auxiliary image of item 1, here its alpha plane')).toMatchObject({ o: 0xd5, n: 14 });
    expect(step(b, 'urn:mpeg:mpegB:cicp:systems:auxiliary:alpha')).toMatchObject({ o: 0x150, n: 56 });
    expect(step(b, 'the first coded byte of item 1')).toMatchObject({ o: 0x1c0, n: 36 });
    expect(at(b).at(-1)).toEqual([0x1ae, 18]);
    expect(says(b).at(-1)).toContain('item 2, the alpha plane, 18 bytes');
    same(b);
  });

  test('the other presets: 10-bit, monochrome and 4:4:4 settings come from av1C', () => {
    for (const [p, text] of [['depth10', '10 bits per sample, chroma 4:4:4'], ['mono', '8 bits per sample, one luma plane and no colour planes'], ['yuv444', 'AV1 profile 1, 8 bits per sample, chroma 4:4:4']] as const) {
      const b = load(`presets/${p}.avif`);
      step(b, text);
      same(b);
    }
  });

  test('iloc versions 0, 1 and 2, with base offsets and extent indexes of every width, lead to the same byte', () => {
    for (const v of [0, 1, 2]) for (const bs of [0, 4, 8]) for (const is of v ? [0, 4, 8] : [0]) {
      let at0 = 0;
      const b = file(still((o) => ((at0 = o), iloc(v, [{ id: 9, ext: [[1, 1], [2, 2]] }, { id: 1, base: bs ? o - 3 : 0, ext: [[bs ? 3 : o, AV1.length]] }], bs, is))));
      expect([...b.subarray(at0)]).toEqual(AV1);
      expect(at(b).slice(-4)).toEqual([[at0, 8], [at0, 2], [at0 + 2, 3], [at0 + 5, 1]]);
      const s = says(b);
      expect(s.at(-5)).toContain(bs ? `${hex(at0 - 3)} + 0x3 = ${hex(at0)}` : `starts at ${hex(at0)}`);
      expect(s.at(-5)).toContain(v ? 'construction method 0 counts from the start of the file' : 'version 0 always counts from the start of the file');
      expect(s.at(-1)).toContain('Bit 1 is clear, so there is no size and the OBU fills the rest of the item');
      same(b);
    }
  });

  test('construction method 1 counts inside idat, also when the idat is missing or too short', () => {
    const make = (off: number, idat: number[][]) => file((o) => [...still(() => iloc(1, [{ id: 1, cm: 1, ext: [[off, AV1.length]] }]))(o), ...idat]);
    const b = make(4, [box('idat', [7, 7, 7, 7, ...AV1])]);
    const zero = b.length - 8 - AV1.length - 4 - AV1.length;
    expect(step(b, 'the first coded byte').o).toBe(zero + 4);
    expect(step(b, 'construction method 1').say).toContain(`${hex(zero)} + 0x4 = ${hex(zero + 4)}`);
    expect(step(b, 'Jump to').say).toContain(`inside the idat box at ${hex(zero - 8)}`);
    same(b);
    const none = make(0, []);
    expect(says(none).at(-1)).toContain('but meta has no idat box: the bytes are missing');
    const past = make(40, [box('idat', AV1)]);
    expect(says(past).at(-1)).toContain('The idat data ends at');
    expect(says(past).join()).not.toContain('Jump to');
    const short = make(4, [box('idat', AV1)]);
    expect(step(short, 'Jump to').n).toBe(4);
    for (const x of [none, past, short]) same(x);
  });

  test('construction method 2, a data reference, no extents, length 0 and an offset past the end give no jump', () => {
    for (const [loc, text] of [
      [{ id: 1, cm: 2, ext: [[0, 8]] }, 'inside the bytes of another item'],
      [{ id: 1, cm: 5, ext: [[0, 8]] }, 'construction method 5, which is not defined'],
      [{ id: 1, dref: 1, ext: [[0, 8]] }, 'data reference 1, not 0'],
      [{ id: 1, ext: [] }, 'no extents'],
      [{ id: 1, ext: [[64, 0]] }, 'Its one extent has length 0. That stands for the whole file, not for an empty range'],
      [{ id: 1, ext: [[64, 0], [64, 8]] }, 'With length 0 there is nothing to jump to'],
      [{ id: 1, ext: [[0xffffff00, 8]] }, 'starts at 0xFFFFFF00 and is 8 bytes long. The file ends at'],
      [{ id: 2, ext: [[0, 8]] }, 'iloc has no entry for item 1'],
    ] as [Loc, string][]) {
      const b = file(still(() => iloc(1, [loc])));
      expect(says(b).at(-1)).toContain(text);
      expect(says(b).join()).not.toContain('Jump to');
      same(b);
    }
    const bad = file(still(() => full('iloc', 0, [0x34, 0, 0, 1, ...new Array(12).fill(0)])));
    expect(says(bad).at(-1)).toContain('Only 0, 4 and 8 are allowed');
    const v3 = file(still(() => full('iloc', 3, new Array(16).fill(0))));
    expect(says(v3).at(-1)).toContain('version 3. Only versions 0 to 2 are defined');
    for (const b of [bad, v3]) same(b);
  });

  test('several extents: the first one is the jump', () => {
    const b = file(still((o) => iloc(0, [{ id: 1, ext: [[o + 2, 6], [o, 2]] }])));
    expect(step(b, '2 extents, to be joined in this order').n).toBe(2 + 2 + 2 + 16);
    expect(step(b, 'Jump to')).toMatchObject({ o: b.length - 6, n: 6 });
    expect(step(b, 'Jump to').say).toContain('This first extent is 6 bytes');
    same(b);
  });

  test('HEIC: hvcC gives the width of the NAL unit length, and the header byte gives the type', () => {
    const b = file(still((o) => iloc(0, [{ id: 1, ext: [[o, 6]] }]), 'hvc1', HVCC), [0, 4, 0x28, 1, 0xaf, 0x90], 'heic');
    expect(says(b)[0]).toContain('The heic brand says the image is coded with HEVC');
    step(b, 'item 1 has type hvc1, an image coded with HEVC');
    expect(step(b, 'HEVC profile 1, 8 luma bits').say).toContain('a 2-byte length precedes each NAL unit');
    expect(at(b).at(-1)).toEqual([b.length - 6, 4]);
    expect(says(b).at(-1)).toContain('The first 2 bytes give the length of the first NAL unit, 4 bytes. Its header byte 0x28 gives type 20 in bits 6 to 1, a slice of an IDR picture');
    same(b);
    const long = file(still((o) => iloc(0, [{ id: 1, ext: [[o, 6]] }]), 'hvc1', HVCC), [1, 0, 0x40, 1, 0, 0], 'heic');
    expect(says(long).at(-1)).toContain('type 32 in bits 6 to 1, a video parameter set. Only 4 bytes of it are left here.');
    same(long);
  });

  test('grid: the description in idat, then the first tile by its own infe, properties and iloc entry', () => {
    const grid = (flags: number, dims: number[], to = [2, 3], iref = true) => file((o) => [HDLR, PITM, iinf(infe(1, 'grid'), infe(2, 'av01'), infe(3, 'av01')),
      iprp([ISPE, AV1C, full('ispe', 0, [...u32(32), ...u32(32)])], [1, [1]], [2, [3, 0x82]], [3, [3, 0x82]]),
      ...(iref ? [full('iref', 0, ref('dimg', 1, ...to))] : []), box('idat', [0, flags, 0, 1, ...dims]),
      iloc(1, [{ id: 1, cm: 1, ext: [[0, 4 + dims.length]] }, { id: 2, ext: [[o, AV1.length]] }, { id: 3, ext: [[o, AV1.length]] }])]);
    for (const b of [grid(0, [...u16(64), ...u16(32)]), grid(1, [...u32(64), ...u32(32)])]) {
      const s = says(b);
      const d = step(b, 'the grid description of item 1 (not pixels)');
      expect(d.say).toContain('1 row, 2 columns. The whole image is 64 × 32 pixels.');
      expect([...b.subarray(d.o + 2, d.o + 4)]).toEqual([0, 1]);
      expect(d.n).toBe(b[d.o + 1] ? 12 : 8);
      expect(s.findIndex((x) => x.includes('item 1 is built from 2 items, in this order: 2, 3'))).toBeLessThan(s.indexOf(d.say));
      expect(s.slice(s.indexOf(d.say) + 1).map((x) => x.split(/[:,]/)[0])).toEqual(['infe', 'ipma links item 2 to 2 properties in ipco', 'Property 3', 'Property 2', 'iloc', `Jump to ${hex(b.length - AV1.length)}`, ...[0, 2, 5].map((k) => `OBU header ${hex(AV1[k]!)} at ${hex(b.length - AV1.length + k)}`)]);
      same(b);
    }
    const few = grid(0, [...u16(64), ...u16(32)], [2]);
    expect(step(few, 'the grid description').say).toContain('That needs 2 tiles, but dimg lists 1.');
    const cut = grid(0, [0, 64]);
    step(cut, 'It is cut off before the image size');
    const lone = grid(0, [...u16(64), ...u16(32)], [], false);
    step(lone, 'meta has no iref box: the tiles of the grid are not known');
    for (const b of [few, cut, lone]) same(b);
  });

  test('32-bit item IDs, two-byte property indexes and other references', () => {
    const b = file((o) => [HDLR, full('pitm', 1, u32(70000)), full('iinf', 1, [...u32(1), ...full('infe', 3, [...u32(70000), 0, 0, ...chars('av01'), 0])]),
      box('iprp', [...box('ipco', [...ISPE, ...AV1C]), ...full('ipma', 1, [...u32(1), ...u32(70000), 2, 0, 1, 0x80, 2], 1)]),
      full('iref', 1, ['thmb', 'cdsc', 'prem', 'abcd'].flatMap((x, i) => box(x, i === 2 ? [...u32(70000), 0, 1, ...u32(5)] : [...u32(2 + i), 0, 1, ...u32(70000)]))),
      iloc(2, [{ id: 70000, ext: [[o, 8]] }])]);
    step(b, 'has item ID 70000');
    expect(step(b, '1, 2 (essential)').say).toContain('0x8000');
    step(b, 'iref, thmb: item 2 is a thumbnail of item 70000');
    step(b, 'iref, cdsc: item 3 holds metadata about item 70000');
    step(b, 'the colours of item 70000 are already multiplied by the alpha in item 5');
    step(b, '1 more reference in iref involves item 70000');
    expect(step(b, 'the first coded byte').o).toBe(b.length - 8);
    same(b);
  });

  test('missing boxes are named, and what that costs the reader', () => {
    const parts = (o: number) => ({ hdlr: HDLR, pitm: PITM, iinf: iinf(infe(1, 'av01')), iprp: iprp([ISPE, AV1C], [1, [1, 0x82]]), iloc: iloc(0, [{ id: 1, ext: [[o, 8]] }]) });
    const jump = { hdlr: true, pitm: false, iinf: true, iprp: true, iloc: false };
    for (const [name, goesOn] of Object.entries(jump)) {
      const b = file((o) => Object.entries(parts(o)).filter(([k]) => k !== name).map(([, v]) => v));
      step(b, `meta has no ${name} box`);
      expect(says(b).some((x) => x.startsWith('Jump to'))).toBe(goesOn);
      same(b);
    }
    const bare = new Uint8Array([...FTYP(), ...box('mdat', AV1)]);
    expect(says(bare).at(-1)).toContain('The walk ends without a meta box');
    expect(says(bare).join()).not.toContain('moov');
    const other = file((o) => [full('hdlr', 0, [0, 0, 0, 0, ...chars('mdir'), ...new Array(13).fill(0)]), ...still(() => iloc(0, [{ id: 1, ext: [[o, 8]] }]))(o).slice(1)]);
    expect(says(other).at(-1)).toContain('handler type mdir, not pict');
    const props = file((o) => [HDLR, PITM, iinf(infe(1, 'av01')), iprp([ISPE], [1, [1, 5]]), iloc(0, [{ id: 1, ext: [[o, 8]] }])]);
    step(props, 'Property 5 is not there: ipco holds 1 readable box');
    step(props, 'Item 1 has no av1C property');
    const unlinked = file((o) => [HDLR, PITM, iinf(infe(2, 'av01')), iprp([ISPE], [2, [1]]), iloc(0, [{ id: 1, ext: [[o, 8]] }])]);
    step(unlinked, 'iinf has no infe entry that gives the type of item 1');
    step(unlinked, 'iprp has no ipma entry for item 1');
    for (const b of [bare, other, props, unlinked]) same(b);
  });

  test('mdat before meta is stepped over, and a file with no ftyp still has its meta read', () => {
    const b = load('sample.avif');
    const meta = [...b.subarray(0x20, 0x10b)];
    const m = new Uint8Array([...b.subarray(0, 0x20), ...b.subarray(0x10b), ...meta]);
    m.set(u32(0x28), 0x71 + 35); // the extent offset in the moved iloc
    expect(says(m)[1]).toContain('Step over 1 box by size (mdat) to reach meta at 0x43');
    expect(at(m).at(-4)).toEqual([0x28, 27]);
    same(m);
    const n = new Uint8Array([...b.subarray(0x10b), ...meta]);
    n.set(u32(8), 0x71 + 3);
    expect(says(n)[0]).toContain('The first box is mdat, not ftyp');
    expect(at(n).at(-4)).toEqual([8, 27]);
    same(n);
  });

  test('the longest tour stays within the step limit', () => {
    const many = Array.from({ length: 20 }, () => ISPE);
    const idx = Array.from({ length: 20 }, (_, i) => i + 1);
    const meta = (o: number) => [HDLR, PITM, iinf(infe(1, 'grid'), infe(2, 'av01'), infe(3, 'av01')), iprp([...many, AV1C], [1, idx], [2, idx], [3, idx]),
      full('iref', 0, [...ref('dimg', 1, 2), ...[3, 4, 5, 6].flatMap((k) => ref('auxl', k, 1))]), box('idat', [0, 0, 0, 0, 0, 64, 0, 32]),
      iloc(1, [{ id: 1, cm: 1, ext: [[0, 8]] }, { id: 2, ext: [[o, 12]] }, { id: 3, ext: [[o, 12]] }])];
    const b = file(meta, [0x12, 0, 0x12, 0, 0x12, 0, 0x12, 0, 0x12, 0, 0x32, 0]);
    expect(says(b).at(-1)).toContain('item 3, the auxiliary image');
    same(b);
  });

  test('truncated at every byte and damaged: never throws, says where the file ends, both languages on the same bytes', () => {
    const s = load('sample.avif');
    expect(says(s.slice(0, 0x60)).at(-1)).toContain('The file ends at 0x60, inside meta and before any iinf box');
    step(s.slice(0, 0xa0), 'with no iref box before that point: what is linked to item 1 is not known');
    expect(says(s.slice(0, 0x118)).some((x) => x.includes('The file ends at 0x118, before the extent does'))).toBe(true);
    for (const p of ['sample.avif', 'presets/alpha.avif']) {
      const b = load(p);
      // shorter cuts are too short to be recognised as AVIF
      for (let n = 16; n <= b.length; n++) same(b.slice(0, n));
      for (const c of mutations(b, 400)) {
        const en = tour(c);
        expect(tour(c, 'tr').map((x) => [x.o, x.n])).toEqual(en.map((x) => [x.o, x.n]));
        expect(en.length).toBeLessThanOrEqual(MAX_STEPS);
        for (const x of en) expect(x.o >= 0 && x.n > 0 && x.o + x.n <= c.length && !/undefined|NaN/.test(x.say)).toBe(true);
      }
    }
  });

  test('huge counts with nothing behind them finish at once', () => {
    // 60,000 items that each claim 65,535 extents of zero width
    const items = Array.from({ length: 60_000 }, () => [0, 2, 0, 0, 0xff, 0xff]).flat();
    const b = file(still(() => full('iloc', 0, [0, 0, 0xff, 0xff, ...items])));
    const t0 = performance.now();
    expect(says(b).at(-1)).toContain('iloc has no entry for item 1');
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
