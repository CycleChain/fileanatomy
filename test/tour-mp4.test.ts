import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync('samples/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const says = (b: Uint8Array) => tour(b).map((s) => s.say);

const u32 = (x: number) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255];
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
/** A box; `size` overrides the stored 32-bit size. */
const box = (type: string, body: number[], size = body.length + 8) => [...u32(size), ...chars(type), ...body];
const FTYP = box('ftyp', [...chars('isom'), 0, 0, 2, 0, ...chars('isom')]);
const file = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((x) => [...x]));

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(1);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|Infinity|\[object/);
  }
}

describe('MP4 read-order tour', () => {
  test('fast start: ftyp, moov, mvhd, the track’s boxes, then a jump to the first sample', () => {
    const b = load('mp4/sample.mp4');
    expect(at(b)).toEqual([[0, 32], [0x20, 8], [0x28, 108], [0x9c, 92], [0x124, 32], [0x144, 45], [0x1b9, 182], [0x29b, 28], [0x2b7, 28], [0x2d3, 20], [0x334, 622]]);
    const s = says(b);
    expect(s[0]).toContain('Major brand isom, compatible with isom, iso2, avc1, mp41. Next box: 0x0 + 32 = 0x20.');
    expect(s[1]).toContain('here 1 track');
    expect(s[1]).not.toContain('faststart');
    expect(s[2]).toContain('1,000 / 1,000 = 1 s');
    expect(s[3]).toContain('track ID 1, 16 × 16 pixels');
    expect(s[5]).toContain('vide, a video track');
    expect(s[6]).toContain('the first entry is avc1');
    expect(s[7]).toContain('chunk 1 holds 2 samples');
    expect(s[8]).toContain('2 samples; the first is 622 bytes');
    expect(s[9]).toContain('chunk 1 starts at 0x334');
    expect(s[10]).toContain('Jump to 0x334: the first sample, 622 bytes, inside the mdat at 0x32C');
    expect(tour(b, 'tr')[2]!.say).toContain('1.000 / 1.000 = 1 saniye');
    same(b);
  });

  test('media first: mdat is skipped by its size to reach moov, and the chunk offset points back into it', () => {
    const b = load('mp4/presets/mdat-first.mp4');
    expect(at(b).slice(0, 4)).toEqual([[0, 32], [0x20, 8], [0x28, 8], [0x2a7, 8]]);
    expect(at(b).at(-1)).toEqual([0x30, 622]);
    const s = says(b);
    expect(s[2]).toContain('skips mdat by its size. Next box: 0x28 + 639 = 0x2A7.');
    expect(s[3]).toContain('must get those 639 bytes of media before it can start');
    expect(s[3]).toContain('faststart');
    expect(s.at(-1)).toContain('inside the mdat at 0x28');
    same(b);
  });

  test('AAC audio: a sound track with mp4a, its first packet at 0x2C', () => {
    const b = load('mp4/presets/aac-audio.m4a');
    expect(at(b).slice(-5)).toEqual([[0x36e, 126], [0x40c, 28], [0x428, 28], [0x444, 20], [0x2c, 244]]);
    const s = says(b);
    expect(s[4]).toContain('800 / 8,000 = 0.1 s');
    expect(s[6]).toContain('1,824 / 8,000 = 0.228 s');
    expect(s[7]).toContain('soun, a sound track');
    expect(s[8]).toContain('the first entry is mp4a');
    expect(tour(b, 'tr')[7]!.say).toContain('soun; yani bir ses izi');
    same(b);
  });

  test('fragmented: empty tables in moov, then moof, tfhd, trun and the first sample of the fragment', () => {
    const b = load('mp4/presets/fragmented.mp4');
    expect(at(b).slice(-6)).toEqual([[0x27f, 8], [0x2e4, 8], [0x304, 36], [0x33c, 32], [0x364, 622], [0x35c, 706]]);
    const s = says(b);
    expect(s[2]).toContain('duration is 0: moov does not give the length; the fragments carry it');
    expect(s[8]).toContain('stsz: 0 samples in this table, as expected when the samples come in fragments');
    expect(s.at(-4)).toContain('base data offset 0x2E4. Default sample size: 622 bytes');
    expect(s.at(-3)).toContain('2 samples, data offset 128 (flag 0x1). The first sample is 622 bytes (from trun)');
    expect(s.at(-2)).toContain('Jump to 0x2E4 + 128 = 0x364: the first sample of the fragment, 622 bytes, inside the mdat at 0x35C');
    expect(s.at(-1)).toContain('2 boxes up to 0x61E: 1 mdat, 1 mfra. No further moof follows');
    same(b);
  });

  test('fragmented: the base offset and the data offset decide the jump; one outside the file gives none', () => {
    const b = load('mp4/presets/fragmented.mp4');
    b.set(u32(0x2e0), 0x318);
    expect(at(b).at(-2)).toEqual([0x360, 622]);
    expect(says(b).at(-2)).toContain('0x2E0 + 128 = 0x360');
    b.set(u32(0x80000000), 0x34c);
    expect(at(b).at(-2)).toEqual([0x33c, 32]);
    expect(says(b).at(-2)).toContain('0x2E0 − 2,147,483,648 = −2,147,482,912 lies outside the file');
    same(b);
  });

  test('fragments with no moov: a media segment, read with an initialization segment from elsewhere', () => {
    const b = load('mp4/presets/fragmented.mp4');
    b.set(chars('xxxx'), 0x28);
    const s = says(b);
    expect(s[5]).toContain('this is a media segment');
    expect(s[6]).toContain('Given that initialization segment, read the first fragment: at 0x2E4');
    expect(at(b).at(-2)).toEqual([0x364, 622]);
    same(b);
  });

  test('truncated: inside ftyp, inside moov, inside the first sample, inside a leading mdat', () => {
    const s = load('mp4/sample.mp4');
    const a = s.slice(0, 0x10);
    expect(says(a)[0]).toContain('the file ends before any compatible brand');
    expect(says(a)[0]).toContain('0x0 + 32 = 0x20, past the end of the file at 0x10');
    expect(says(a).at(-1)).toContain('without a moov box');
    const m = s.slice(0, 0x100);
    expect(says(m)[1]).toContain('It runs past the end of the file at 0x100');
    expect(at(m).at(-1)).toEqual([0x94, 8]);
    expect(says(m).at(-1)).toContain('The file ends at 0x100, inside this track and before its sample table');
    const c = s.slice(0, 0x340);
    expect(at(c).at(-1)).toEqual([0x334, 12]);
    expect(says(c).at(-1)).toContain('The file ends at 0x340, before the sample does');
    const f = load('mp4/presets/mdat-first.mp4').slice(0, 0x100);
    expect(says(f)[2]).toContain('0x28 + 639 = 0x2A7, past the end of the file at 0x100');
    expect(says(f).at(-1)).toContain('cannot play the file');
    for (const b of [a, m, c, f]) same(b);
  });

  test('a chunk offset past the end of the file gives no jump', () => {
    const b = load('mp4/sample.mp4');
    b.set(u32(0xffffff00), 0x2e3);
    expect(at(b).at(-1)).toEqual([0x2d3, 20]);
    expect(says(b).at(-1)).toContain('0xFFFFFF00, past the end of the file at 0x5AB: the media is missing');
    same(b);
  });

  test('size 1 reads the 64-bit size, size 0 runs to the end, a size below the header stops the walk', () => {
    const big = file(FTYP, [...u32(1), ...chars('free'), ...u32(0), ...u32(24), ...new Array(8).fill(0)], box('mdat', [1, 2, 3, 4], 0));
    const s = says(big);
    expect(s[1]).toContain('Its size field is 1, so the real size is the 64-bit number after the type. Next box: 0x14 + 24 = 0x2C.');
    expect(s[2]).toContain('Its size field is 0: the box runs to the end of the file. Next box: 0x2C + 12 = 0x38, the end of the file.');
    const huge = file(FTYP, [...u32(1), ...chars('mdat'), ...new Array(8).fill(0xff)]);
    expect(says(huge)[1]).toContain('past the end of the file at 0x24');
    const small = file(FTYP, box('junk', [], 4));
    expect(says(small)[1]).toContain('It claims 4 bytes, less than its own 8-byte header');
    const cut = file(FTYP, [...u32(1), ...chars('free'), 0, 0]);
    expect(says(cut)[1]).toContain('the 64-bit size after the type is cut off');
    for (const b of [big, huge, small, cut]) same(b);
  });

  test('a long run before moov and many tracks are summed up', () => {
    const s = load('mp4/sample.mp4');
    const trak = [...s.subarray(0x94, 0x94 + 595)];
    const moov = box('moov', [...s.subarray(0x28, 0x94), ...trak, ...trak, ...trak]);
    const b = file(FTYP, ...Array.from({ length: 7 }, () => box('free', [])), moov);
    expect(at(b).slice(0, 8)).toEqual([[0, 20], [20, 8], [28, 8], [36, 8], [44, 8], [52, 16], [68, 8], [76, 8]]);
    expect(says(b)[5]).toContain('Skip 2 more boxes the same way, up to 0x44');
    const more = tour(b).find((x) => x.say.includes('more track'))!;
    expect([more.o, more.n]).toEqual([0x54 + 108 + 2 * 595, 595]);
    expect(more.say).toContain('1 more track from 0x566 to 0x7B9');
    same(b);
  });

  test('QuickTime shares the walk; an AVIF image has no tracks and gets the image walk', () => {
    const mov = load('mov/sample.mov');
    expect(says(mov)[0]).toContain('Major brand qt, compatible with qt.');
    expect(says(mov).at(-1)).toContain('Jump to 0x24');
    same(mov);
    expect(parse(load('avif/sample.avif'), 'en').tour!.map((s) => s.say).join()).not.toMatch(/moov|\btrack/);
  });

  test('fields are read past a 64-bit box header, each box by its own version, and a table too short for its count says so', () => {
    const z = (n: number) => new Array(n).fill(0);
    const full = (type: string, v: number, body: number[]) => box(type, [v, 0, 0, 0, ...body]);
    /** A one-track movie; `stco` builds the chunk offset box, `stsz` the sample size box. */
    const movie = (stco: (o: number) => number[], stsz = full('stsz', 0, [...u32(0), ...u32(1), ...u32(5)])) => {
      const tables = (o: number) => [...full('stsd', 0, [...u32(1), ...box('avc1', z(78))]), ...full('stsc', 0, [...u32(1), ...u32(1), ...u32(1), ...u32(1)]), ...stsz, ...stco(o)];
      const mdhd = full('mdhd', 1, [...z(16), ...u32(1000), ...new Array(8).fill(0xff), 0, 0, 0, 0]);
      const moov = (o: number) => box('moov', [...full('mvhd', 0, [...z(8), ...u32(1000), ...u32(500), ...z(80)]),
        ...box('trak', [...full('tkhd', 0, [...z(8), ...u32(7), ...z(68)]), ...box('mdia', [...mdhd, ...full('hdlr', 0, [...z(4), ...chars('vide'), ...z(13)]), ...box('minf', box('stbl', tables(o)))])])]);
      const o = FTYP.length + moov(0).length + 8;
      return file(FTYP, moov(o), box('mdat', [1, 2, 3, 4, 5]));
    };
    const big = movie((o) => [...u32(1), ...chars('stco'), ...u32(0), ...u32(28), 0, 0, 0, 0, ...u32(1), ...u32(o)]);
    const s = says(big);
    expect(s[2]).toContain('500 / 1,000 = 0.5 s');
    expect(s[3]).toContain('track ID 7');
    expect(s[4]).toContain('its duration is all ones, which means unknown');
    expect(s.at(-2)).toContain('stco: 1 chunk offset; chunk 1 starts at 0x' + (big.length - 5).toString(16).toUpperCase());
    expect(at(big).at(-1)).toEqual([big.length - 5, 5]);
    same(big);
    const short = movie((o) => full('stco', 0, [...u32(1), ...u32(o)]), full('stsz', 0, z(4)));
    expect(says(short).at(-2)).toBe('stsz ends before its sample count.');
    expect(tour(short, 'tr').at(-2)!.say).toBe('stsz kutusu, örnek sayısından önce bitiyor.');
    expect(at(short).at(-1)![0]).not.toBe(short.length - 5);
    same(short);
  });

  test('a file cut inside stbl says so, and a moov with a broken size is not said to be skipped', () => {
    const s = load('mp4/sample.mp4');
    const c = s.slice(0, 0x2c5);
    expect(says(c).at(-1)).toBe('The file ends at 0x2C5, inside stbl and before its stco / co64: the first sample cannot be found.');
    same(c);
    const m = s.slice();
    m.set(u32(4), 0x20);
    expect(says(m)[1]).toBe('At 0x20: moov, 4 bytes. It claims 4 bytes, less than its own 8-byte header: the size is wrong, and the walk cannot go on.');
    expect(tour(m, 'tr')[1]!.say).not.toContain('atlar');
  });

  test('past the box cap the tour does not claim moov is missing, and a capped track count is scoped to the boxes read', () => {
    const s = load('mp4/sample.mp4');
    const free = (k: number) => Array.from({ length: k }, () => box('free', [])).flat();
    const b = file(s.subarray(0, 32), free(50_000), s.subarray(0x20));
    expect(says(b).at(-1)).toBe('This tour stops after 50,000 boxes without finding moov; a player goes on box by box looking for it.');
    same(b);
    const m = file(s.subarray(0, 32), box('moov', Array.from({ length: 50_001 }, () => box('trak', [])).flat()));
    expect(says(m)[1]).toContain('here 50,000 tracks in the first 50,000 boxes this tour reads.');
    expect(tour(m, 'tr')[1]!.say).toContain('burada bu turun okuduğu ilk 50.000 kutuda 50.000 iz var.');
  });

  test('damaged and cut copies never throw and keep both languages on the same bytes', () => {
    for (const p of ['mp4/sample.mp4', 'mp4/presets/fragmented.mp4', 'mp4/presets/mdat-first.mp4', 'mp4/presets/aac-audio.m4a']) {
      const b = load(p);
      const cut = Array.from({ length: Math.ceil(b.length / 37) }, (_, i) => b.slice(0, i * 37));
      for (const c of [...cut, ...mutations(b, 150)]) {
        const en = tour(c);
        expect(tour(c, 'tr').map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
        expect(en.length).toBeLessThan(MAX_STEPS);
        for (const s of en) expect(s.o >= 0 && s.n > 0 && s.o + s.n <= c.length && !/undefined|NaN/.test(s.say)).toBe(true);
      }
    }
  });
});
