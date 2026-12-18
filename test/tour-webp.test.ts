import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { webp } from '../src/formats/webp';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/webp/' + path));
/** Runs the WebP parser directly, so a file that no longer matches WebP still gets its tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  webp(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const put32 = (b: Uint8Array, o: number, v: number) => new DataView(b.buffer, b.byteOffset).setUint32(o, v >>> 0, true);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const le = (x: number, n: number) => Array.from({ length: n }, (_, i) => (x >>> (8 * i)) & 255);
/** A chunk with its pad byte; `size` overrides the stored size. */
const chunk = (id: string, body: number[], size = body.length) => [...chars(id), ...le(size, 4), ...body, ...(body.length & 1 ? [0] : [])];
const riff = (...parts: number[][]) => {
  const body = [...chars('WEBP'), ...parts.flat()];
  return new Uint8Array([...chars('RIFF'), ...le(body.length, 4), ...body]);
};
const VP8L = chunk('VP8L', [0x2f, 3, 0xc0, 0, 0x10, 0]);
const PRESETS = ['sample.webp', 'presets/alpha.webp', 'presets/animated.webp', 'presets/lossless.webp', 'presets/lossy.webp', 'presets/metadata.webp'];
const HEAD = [[0, 12], [4, 4]];
const VP8X = [...HEAD, [0xc, 8], [0x14, 1], [0x18, 6]];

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('WebP read-order tour', () => {
  test('sample: RIFF header, VP8X flags and canvas, ALPH, the VP8 key frame header and partitions, then XMP', () => {
    const b = load('sample.webp');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...VP8X, [0x1e, 9], [0x32, 11], [0x3d, 3], [0x40, 4], [0x44, 14], [0x52, 32], [0x72, 122]]);
    const s = say(b);
    expect(s[1]).toContain('228 + 8 = 236 bytes, exactly the length of the file');
    expect(s[2]).toContain('Its size is 10, the length of its fields. It ends at 0x14 + 10 = 0x1E.');
    expect(s[3]).toContain('Flags 0x14: alpha, XMP.');
    expect(s[4]).toContain('width 0x7 + 1 = 8, height 0x7 + 1 = 8');
    expect(s[5]).toContain('Header 0x1: compression 1, a lossless image stream without the VP8L header; filter none; preprocessing none.');
    expect(s[6]).toContain('read little-endian 0x1D0: bit 0 is 0, a key frame; version 0; show_frame 1; first partition 0x1D0 >> 5 = 14 bytes');
    expect(s[8]).toContain('Width 0x8 & 0x3FFF = 8');
    expect(s[8]).toContain('This matches the canvas.');
    expect(s[9]).toContain('14 bytes from 0x44 to 0x52');
    expect(s[10]).toContain('The remaining 32 bytes, from 0x52 to 0x72');
    expect(s[11]).toContain('only a metadata reader comes this far');
    expect(s[11]).toContain('“<x:xmpmeta');
    expect(s[11]).toEndWith('0x7A + 114 = 0xEC, the end of the file.');
    expect(tour(b, 'tr')[11]!.say).toEndWith('0x7A + 114 = 0xEC; dosyanın sonu.');
    same(b);
  });

  test('each preset takes its own path', () => {
    const alpha = load('presets/alpha.webp');
    expect(at(alpha)).toEqual([...VP8X, [0x1e, 9], [0xa2, 11], [0xad, 3], [0xb0, 4], [0xb4, 17], [0xc5, 41]]);
    expect(say(alpha)[5]).toContain('preprocessing level reduction');
    expect(say(alpha)[5]).toContain('0x26 + 123 + 1 pad byte = 0xA2');

    const anim = load('presets/animated.webp');
    expect(at(anim)).toEqual([...VP8X, [0x1e, 14], [0x2c, 24], [0x44, 11], [0x4f, 3], [0x52, 4], [0x56, 22], [0x6c, 90], [0xc6, 24], [0x14a, 24]]);
    const a = say(anim);
    expect(a[3]).toContain('So ANIM and ANMF frames follow');
    expect(a[5]).toContain('#FFFFFF, alpha 255');
    expect(a[5]).toContain('Loop count 0: loop forever');
    expect(a[6]).toContain('Frame 1 of 3: at 0, 0 (stored halved), 16 × 16, shown for 300 ms. It is written over the canvas');
    expect(a[7]).toContain('where the frame ends');
    expect(a[9]).toContain('This matches the frame.');
    expect(a[12]).toContain('Frame 2 of 3');
    expect(a[12]).toContain('alpha-blended onto');
    expect(a[13]).toContain('All 3 frames together last 900 ms.');
    expect(a[13]).toEndWith('the end of the file.');

    const ll = load('presets/lossless.webp');
    expect(at(ll)).toEqual([...HEAD, [0xc, 9], [0x15, 4], [0x19, 76]]);
    expect(say(ll)[2]).toStartWith('No VP8X chunk: this is the simple format');
    expect(say(ll)[2]).toContain('0x14 + 81 + 1 pad byte = 0x66, the end of the file');
    expect(say(ll)[3]).toContain('width (0x3C00F & 0x3FFF) + 1 = 16, height ((0x3C00F >> 14) & 0x3FFF) + 1 = 16, alpha_is_used 0');

    const lossy = load('presets/lossy.webp');
    expect(at(lossy)).toEqual([...HEAD, [0xc, 11], [0x17, 3], [0x1a, 4], [0x1e, 15], [0x2d, 29]]);
    expect(say(lossy)[4]).not.toContain('canvas');

    const meta = load('presets/metadata.webp');
    expect(at(meta)).toEqual([...VP8X, [0x1e, 11], [0x29, 3], [0x2c, 4], [0x30, 15], [0x3f, 29], [0x5c, 80], [0xac, 424]]);
    expect(say(meta)[3]).toContain('Flags 0xC: Exif, XMP.');
    expect(say(meta)[10]).toContain('starting 4D 4D 00 2A: “MM”, a big-endian TIFF header');
    expect(say(meta)[11]).not.toContain('metadata reader');
    for (const p of PRESETS) same(load(p));
  });

  test('a cut file: every length keeps steps inside the file, and the cut is named where it falls', () => {
    for (const p of PRESETS) {
      const full = load(p);
      for (let n = 1; n < full.length; n++) same(full.slice(0, n));
    }
    const b = load('sample.webp');
    expect(say(b.slice(0, 8))[0]).toContain('This file has only 8 bytes');
    const s16 = say(b.slice(0, 0x16));
    expect(s16[1]).toContain('The file is 214 bytes shorter than the header says');
    expect(s16.at(-1)).toContain('Its 10 bytes are not all here, so the walk stops.');
    expect(at(b.slice(0, 0x3a))).toEqual([...VP8X, [0x1e, 9], [0x32, 8]]);
    expect(say(b.slice(0, 0x3a)).at(-1)).toContain('A VP8 key frame header needs 10 bytes, and they are not all here.');
    const s60 = say(b.slice(0, 0x60));
    expect(s60.at(-1)).toContain('The file ends at 0x60, before them all.');
    expect(s60[6]).toContain('the file ends at 0x60: the chunk is cut');
    expect(at(b.slice(0, 0x76)).at(-1)).toEqual([0x72, 4]);
    expect(say(b.slice(0, 0x76)).at(-1)).toContain('Only 4 bytes are left at 0x72');
  });

  test('damaged headers: inter frame, start code, VP8L signature and version, missing flagged chunks, frames off the canvas', () => {
    const inter = load('presets/lossy.webp');
    inter[0x14] |= 1;
    expect(at(inter)).toEqual([...HEAD, [0xc, 11]]);
    expect(say(inter)[2]).toContain('WebP holds only key frames, so a decoder stops here.');
    same(inter);

    const code = load('presets/lossy.webp');
    code[0x17] = 0;
    expect(say(code).at(-1)).toContain('The start code should be 9D 01 2A, but it is 00 01 2A');
    same(code);

    const sig = load('presets/lossless.webp');
    sig[0x14] = 0x2e;
    expect(at(sig)).toEqual([...HEAD, [0xc, 9]]);
    expect(say(sig)[2]).toContain('should be 0x2F, but it is 0x2E');
    const ver = load('presets/lossless.webp');
    ver[0x18] |= 0x20;
    expect(say(ver)[3]).toContain('version 1, but it must be 0');

    const flags = load('sample.webp');
    flags[0x14] = 0x3c;
    expect(say(flags)[3]).toContain('The ICC flag is set, but no ICCP chunk follows. The Exif flag is set, but no EXIF chunk follows.');
    same(flags);

    const frame = load('presets/animated.webp');
    frame[0x34] = 4;
    expect(say(frame)[6]).toContain('at 8, 0');
    expect(say(frame)[6]).toContain('reaches past the 16 × 16 canvas');
    same(frame);
  });

  test('raw alpha, ICCP, an unknown chunk, an odd size, appended bytes and a VP8 size that differs from the canvas', () => {
    const vp8x = chunk('VP8X', [0x30, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    const vp8 = chunk('VP8 ', [0x50, 0, 0, 0x9d, 1, 0x2a, 2, 0, 3, 0, 1, 2, 3]);
    const b = riff(vp8x, chunk('ICCP', [1, 2, 3]), chunk('ALPH', [0, 1, 2, 3, 4, 5]), vp8, chunk('ABCD', [7]));
    const x = new Uint8Array([...b, 9, 9, 9]);
    const s = say(x);
    expect(s[5]).toContain('ICCP chunk at 0x1E, 3 bytes of data');
    expect(s[5]).toContain('0x26 + 3 + 1 pad byte = 0x2A');
    expect(s[6]).toContain('Raw, the plane needs 2 × 2 = 4 bytes; 6 − 1 = 5 are here.');
    expect(s[9]).toContain('The canvas is 2 × 2; the two must match, and libwebp rejects the file when they do not.');
    expect(s[10]).toContain('first partition, 2 bytes');
    expect(s[12]).toContain('ABCD chunk');
    expect(s[12]).toContain('the spec says to ignore unknown chunks');
    expect(s[12]).toContain('only a metadata reader comes this far');
    expect(at(x).at(-1)).toEqual([b.length, 3]);
    expect(s.at(-1)).toContain('the 3 bytes after it are not part of the WebP');
    same(x);
  });

  test('a long animation sums up the middle frames and ends on the last one', () => {
    const frame = (k: number) => chunk('ANMF', [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 10 + k, 0, 0, 0, ...VP8L]);
    const frames = Array.from({ length: 200 }, (_, k) => frame(k));
    const b = riff(chunk('VP8X', [2, 0, 0, 0, 1, 0, 0, 1, 0, 0]), chunk('ANIM', [0, 0, 0, 0, 3, 0]), ...frames);
    const steps = tour(b);
    expect(steps.length).toBeLessThan(MAX_STEPS);
    const s = steps.map((x) => x.say);
    expect(s.some((x) => x.includes('Step over') && x.includes('ANMF ×'))).toBe(true);
    expect(s.at(-1)).toContain('Frame 200 of 200');
    expect(s.at(-1)).toContain(`All 200 frames together last 21,900 ms.`);
    expect(s.at(-1)).toContain('the end of the file');
    same(b);
  });

  test('hostile sizes and a wrong form type stop without throwing', () => {
    const huge = load('sample.webp');
    put32(huge, 4, 0xffffffff);
    put32(huge, 0x22, 0xfffffff0);
    expect(say(huge)[1]).toContain('it was cut short or the size is wrong');
    expect(say(huge)[5]).toContain('the file ends at 0xEC: the chunk is cut');
    expect(at(huge)).toHaveLength(6);
    same(huge);

    const none = riff(chunk('VP8X', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]), chunk('EXIF', [1, 2]));
    expect(say(none).at(-1)).toBe('The walk found no VP8 or VP8L chunk: there is no image to decode.');
    same(none);

    const odd = riff(chunk('JUNK', [1]), VP8L);
    expect(say(odd)[2]).toStartWith('The first chunk should be VP8X, VP8 or VP8L, but it is JUNK: a decoder rejects the file here.');
    same(odd);

    const wave = load('sample.webp');
    wave.set(chars('WAVE'), 8);
    expect(at(wave)).toEqual([[0, 12]]);
    expect(say(wave)[0]).toContain('52 49 46 46 … 57 41 56 45: this is not a WebP file');
    same(wave);
  });

  test('the tour keeps its real last moves when a long first frame and a VP8 at the end use up the budget', () => {
    const vp8 = chunk('VP8 ', [0x50, 0, 0, 0x9d, 1, 0x2a, 2, 0, 2, 0, 1, 2, 3]);
    const junk = (k: number) => chunk('J' + String(k).padStart(3, '0'), [k]);
    const first = chunk('ANMF', [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 10, 0, 0, 0, ...Array.from({ length: 23 }, (_, k) => junk(k)).flat(), ...vp8]);
    const b = riff(chunk('VP8X', [2, 0, 0, 0, 1, 0, 0, 1, 0, 0]), first, junk(1), junk(2), junk(3), vp8, [1, 2, 3, 4]);
    const x = new Uint8Array([...b, 9, 9, 9]);
    const s = say(x);
    expect(s.length).toBeLessThan(MAX_STEPS);
    expect(s.at(-2)).toContain('Only 4 bytes are left');
    expect(s.at(-1)).toContain('the 3 bytes after it are not part of the WebP');
    same(x);
  });

  test('ALPH names what follows it, and metadata talk waits until no image chunk follows', () => {
    const vp8x = chunk('VP8X', [0x10, 0, 0, 0, 1, 0, 0, 1, 0, 0]);
    expect(say(riff(vp8x, chunk('ALPH', [1, 2, 3]), VP8L))[5]).toContain('A VP8L image follows, which carries its own alpha; the spec says such an image should not have an ALPH chunk.');
    expect(say(riff(vp8x, chunk('ALPH', [1, 2, 3])))[5]).toContain('No VP8 chunk follows it');
    const frame = (subs: number[]) => chunk('ANMF', [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 10, 0, 0, 0, ...subs]);
    const anim = riff(chunk('VP8X', [2, 0, 0, 0, 1, 0, 0, 1, 0, 0]), frame(VP8L), chunk('JUNK', [1]), frame(VP8L), chunk('EXIF', []));
    const s = say(anim);
    const junk = s.find((x) => x.startsWith('JUNK'))!;
    expect(junk).not.toContain('metadata reader');
    expect(s.at(-1)).toContain('only a metadata reader comes this far. It holds no Exif data.');
    expect(say(riff(vp8x, VP8L, chunk('XMP ', []))).at(-1)).toContain('No XMP text is here.');
    same(anim);
  });

  test('ANMF without the animation flag, a short frame header in the total, show_frame 0, a tiny RIFF size and many chunk kinds', () => {
    const frame = (ms: number) => chunk('ANMF', [0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, ms, 0, 0, 0, ...VP8L]);
    const still = riff(chunk('VP8X', [0, 0, 0, 0, 1, 0, 0, 1, 0, 0]), frame(5));
    expect(say(still)[5]).toContain('No animation flag is set, so this chunk does not belong here');
    expect(say(still).at(-1)).toBe('The walk found no VP8 or VP8L chunk: there is no image to decode.');
    same(still);

    const cut = riff(chunk('VP8X', [2, 0, 0, 0, 1, 0, 0, 1, 0, 0]), frame(5), chunk('ANMF', [1, 2, 3, 4]), frame(7));
    expect(say(cut).at(-1)).toContain('The 2 of 3 frames whose header is here last 12 ms together.');
    same(cut);

    const hidden = load('presets/lossy.webp');
    hidden[0x14] &= ~0x10;
    expect(at(hidden)).toEqual([...HEAD, [0xc, 11]]);
    expect(say(hidden)[2]).toContain('A frame with show_frame 0 is not meant to be shown, and a decoder stops here.');
    same(hidden);

    const tiny = load('presets/lossless.webp');
    put32(tiny, 4, 2);
    expect(say(tiny)[2]).toBe('A RIFF size of 2 leaves no room for a chunk after “WEBP”, so there is no image to decode.');
    same(tiny);

    const many = riff(...Array.from({ length: 500 }, (_, k) => chunk('K' + String(k).padStart(3, '0'), [])));
    const sum = say(many).find((x) => x.startsWith('Step over'))!;
    expect(sum).toContain('other kinds');
    expect(sum.length).toBeLessThan(400);
    same(many);
  });
});
