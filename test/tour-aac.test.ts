import { describe, expect, test } from 'bun:test';
import { builder, MAX_STEPS } from '../src/core/model';
import { translator } from '../src/core/i18n';
import { parse } from '../src/formats';
import { aac } from '../src/formats/aac';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/aac/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => tour(b, lang).map((s) => s.say);
const isAac = (b: Uint8Array) => parse(b, 'en').fmt === 'AAC';

/** One ADTS frame of n bytes: MPEG-4 LC stereo, 44.1 kHz unless `sfi` says otherwise. */
const frame = (n: number, o: { crc?: boolean; nb?: number; sfi?: number } = {}) => {
  const b = new Uint8Array(n);
  b.set([0xff, o.crc ? 0xf0 : 0xf1, (1 << 6) | ((o.sfi ?? 4) << 2), (2 << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 0x1f, 0xfc | (o.nb ?? 0)]);
  return b;
};
const cat = (...xs: ArrayLike<number>[]) => new Uint8Array(xs.flatMap((x) => Array.from(x)));
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('AAC read-order tour', () => {
  test('sample: the first header bit by bit, the next frame by arithmetic, then the last and the duration', () => {
    const b = load('sample.aac');
    expect(at(b)).toEqual([[0, 2], [2, 1], [3, 4], [7, 202], [0xd1, 7], [0x2f2, 7]]);
    const s = say(b);
    expect(s[0]).toContain('protection_absent 1, so no CRC follows the 7-byte header');
    expect(s[1]).toContain('1 + 1 = 2, AAC LC; sampling frequency index 7, 22,050 Hz');
    expect(s[2]).toContain('aac_frame_length 209, header included, so the next frame is at 0x0 + 209 = 0xD1');
    expect(s[2]).toContain('buffer fullness 0x7FF, variable bit rate');
    expect(s[3]).toContain('0x0 + 7 = 0x7: 202 bytes');
    expect(s[4]).toContain('repeats the first frame’s');
    expect(s[5]).toContain('It ends at 0x2FE, the end of the file. Whole frames: 5, with 5 blocks × 1,024 = 5,120 samples per channel. Duration: 5,120 / 22,050 ≈ 0.2322 s.');
    expect(say(b, 'tr')[5]).toContain('Süre: 5.120 / 22.050 ≈ 0,2322 saniye.');
    same(b);
  });

  test('ID3v2: the synchsafe size is added to 10 to find the first frame', () => {
    const b = load('presets/id3v2.aac');
    expect(at(b)).toEqual([[0, 10], [0x24, 2], [0x26, 1], [0x27, 4], [0x2b, 130], [0xad, 7], [0x1af, 7]]);
    expect(say(b)[0]).toContain('00 00 00 1A, is synchsafe, 7 bits per byte: 26. Skip it: 10 + 26 = 36, so the first frame should be at 0x24.');
    expect(say(b)[3]).toContain('0x24 + 137 = 0xAD');
    expect(say(b).at(-1)).toContain('Whole frames: 4');
    // the footer flag adds 10 more
    const f = cat([...chars('ID3'), 4, 0, 0x10, 0, 0, 0, 2], [0, 0], new Array(10).fill(0), frame(20), frame(20));
    expect(say(f)[0]).toContain('10 + 2 + 10 for the footer = 22, so the first frame should be at 0x16.');
    for (const x of [b, f]) same(x);
  });

  test('8 kHz mono and 48 kHz stereo read their own rate and channels', () => {
    const m = load('presets/mono-8khz.aac');
    expect(at(m)).toEqual([[0, 2], [2, 1], [3, 4], [7, 222], [0xe5, 7], [0x1c2, 7]]);
    expect(say(m)[1]).toContain('sampling frequency index 11, 8,000 Hz');
    expect(say(m).at(-1)).toContain('Duration: 3,072 / 8,000 = 0.384 s.');
    const s = load('presets/stereo-48khz.aac');
    expect(at(s)).toEqual([[0, 2], [2, 1], [3, 4], [7, 54], [0x3d, 7], [0x101, 7]]);
    expect(say(s)[1]).toContain('index 3, 48,000 Hz');
    expect(say(s)[2]).toContain('channel configuration 2, 2 channels (stereo)');
    expect(say(s).at(-1)).toContain('Duration: 4,096 / 48,000 ≈ 0.08533 s.');
    for (const x of [m, s]) same(x);
  });

  test('CRC with several blocks: block positions, then the header CRC, before the raw data', () => {
    const b = cat(frame(40, { crc: true, nb: 2 }), frame(30));
    expect(at(b)).toEqual([[0, 2], [2, 1], [3, 4], [7, 6], [0xd, 27], [0x28, 7]]);
    const s = say(b);
    expect(s[0]).toContain('protection_absent 0, so a CRC-16 follows');
    expect(s[2]).toContain('number_of_raw_data_blocks_in_frame 2, so 2 + 1 = 3 blocks');
    expect(s[3]).toContain('Read 2 raw_data_block_position values, 2 bytes each, then the header CRC-16: 0x0000.');
    expect(s[4]).toContain('0x0 + 13 = 0xD: 27 bytes');
    expect(s[5]).toContain('its fixed part differs');
    expect(s[5]).toContain('Whole frames: 2, with 4 blocks × 1,024 = 4,096 samples');
    const one = cat(frame(30, { crc: true }), frame(30, { crc: true }));
    expect(say(one)[3]).toContain('Read the CRC-16 at 0x7: 0x0000.');
    expect(at(one)[4]).toEqual([9, 21]);
    for (const x of [b, one]) same(x);
  });

  test('lost sync, a changing rate and an ID3v1 tag at the end', () => {
    const b = cat(frame(30), frame(30), frame(30), [1, 2, 3, 4, 5], frame(30), frame(20, { sfi: 3 }), chars('TAGHello'), new Array(120).fill(0));
    expect(at(b)).toEqual([[0, 2], [2, 1], [3, 4], [7, 23], [0x1e, 7], [0x5a, 5], [0x7d, 7], [0x91, 128]]);
    const s = say(b);
    expect(s[5]).toContain('0x5A holds 01 02, not a valid frame header: sync is lost');
    expect(s[5]).toContain('the next is at 0x5F, 5 bytes on');
    expect(s[6]).toContain('The last is at 0x7D. It ends at 0x91. Whole frames: 5');
    expect(s[6]).toContain('changes between frames, so no single duration follows');
    expect(s[6]).toContain('1 stretch of non-audio data, 5 bytes in all, was skipped');
    expect(s[7]).toContain('an ID3v1 tag, title “Hello”');
    same(b);
  });

  test('junk before the first frame and junk after the last are named', () => {
    const b = cat([0, 0, 0], frame(20), frame(20), [9, 9, 9, 9, 9, 9, 9, 9]);
    // aacMatch wants a frame at the start, so the parser is run directly
    const run = (lang: 'en' | 'tr') => {
      const B = builder(translator(lang));
      aac(b, B);
      return B.done(b).tour ?? [];
    };
    const en = run('en');
    expect(en.map((x) => [x.o, x.n])).toEqual(run('tr').map((x) => [x.o, x.n]));
    expect(en[0]!.say).toContain('No valid frame header at 0x0');
    expect(en[0]!.say).toContain('the first is at 0x3, 3 bytes on');
    expect(en.at(-1)!.say).toContain('the last 8 bytes are not audio');
  });

  test('cut frames and cut headers are said, and not counted', () => {
    const two = cat(frame(30), frame(30));
    const cut = two.slice(0, 45);
    expect(at(cut).at(-1)).toEqual([0x1e, 7]);
    expect(say(cut).at(-1)).toContain('It claims 30 bytes, but only 15 bytes are left: it is cut and not counted. Whole frames: 1');
    const head = two.slice(0, 33);
    expect(at(head).at(-1)).toEqual([0x1e, 3]);
    expect(say(head).at(-1)).toContain('The file ends 3 bytes into another frame header');
    expect(say(head).at(-2)).not.toContain('only frame');
    const first = two.slice(0, 20);
    expect(say(first)[2]).toContain('The file ends at 0x14, 10 bytes short of that: this frame is cut.');
    expect(say(first)[3]).toContain('23 bytes of encoded AAC, of which the file holds 13');
    expect(say(first).at(-1)).toContain('No frame is whole, so no duration follows.');
    for (const x of [cut, head, first]) same(x);
  });

  test('long files are summed up in one step and the tour still ends with the last frame', () => {
    const b = cat(...Array.from({ length: 3000 }, () => frame(20)));
    expect(tour(b).length).toBe(6);
    expect(at(b).at(-1)).toEqual([2999 * 20, 7]);
    expect(say(b).at(-1)).toContain('Whole frames: 3,000, with 3,000 blocks × 1,024 = 3,072,000 samples per channel. Duration: 3,072,000 / 44,100 ≈ 69.66 s.');
    same(b);
  });

  test('damaged headers are not called what they are not', () => {
    // a tag that ends exactly at the end of the file is not past it
    const tag = cat([...chars('ID3'), 4, 0, 0, 0, 0, 0, 2], [0, 0]);
    const run = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
      const B = builder(translator(lang));
      aac(b, B);
      return (B.done(b).tour ?? []).map((x) => x.say);
    };
    expect(run(tag)[0]).toContain('That is the end of the file: no audio follows.');
    expect(run(tag)[0]).not.toContain('past the end');
    // FF F1 with a reserved rate index has a sync word, but no valid header
    const bad = frame(20);
    bad[2] = (1 << 6) | (13 << 2);
    expect(run(cat(bad, frame(20), frame(20)))[0]).toContain('No valid frame header at 0x0');
    // FF 00 at the end is not the start of a frame header
    expect(say(cat(frame(20), [0xff, 0x00, 1])).at(-1)).toContain('the last 3 bytes are not audio');
    // a CRC frame shorter than its header and block positions: the CRC is not read from the next frame
    const short = cat(frame(9, { crc: true, nb: 3 }), frame(9, { crc: true, nb: 3 }));
    expect(at(short)[3]).toEqual([7, 2]);
    expect(say(short)[2]).toContain('That is shorter than the 15-byte header: the frame is damaged.');
    expect(say(short)[3]).toContain('then the header CRC-16, but the frame ends at 0x9 before it.');
    expect(say(short, 'tr')[3]).toContain('ama çerçeve ondan önce 0x9 konumunda bitiyor');
    same(short);
  });

  test('every truncation of every sample keeps both languages on the same bytes', () => {
    for (const p of ['sample.aac', 'presets/id3v2.aac', 'presets/mono-8khz.aac', 'presets/stereo-48khz.aac']) {
      const b = load(p);
      for (let n = 1; n <= b.length; n++) {
        const c = b.slice(0, n);
        if (isAac(c)) same(c);
      }
    }
  });
});
