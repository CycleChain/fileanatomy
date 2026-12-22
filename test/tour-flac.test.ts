import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/flac/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array, i: number, lang: 'en' | 'tr' = 'en') => tour(b, lang).at(i)!.say;

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array, min = 2) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThanOrEqual(min);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

const CRC8 = (a: number[]) => a.reduce((c, x) => { c ^= x; for (let k = 0; k < 8; k++) c = c & 0x80 ? ((c << 1) ^ 0x07) & 255 : (c << 1) & 255; return c; }, 0);
const CRC16 = (a: number[]) => a.reduce((c, x) => { c ^= x << 8; for (let k = 0; k < 8; k++) c = c & 0x8000 ? ((c << 1) ^ 0x8005) & 0xffff : (c << 1) & 0xffff; return c; }, 0);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const be = (x: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(x / 256 ** (n - 1 - i)) & 255);
const block = (type: number, data: number[], last = false, size = data.length) => [(last ? 0x80 : 0) | type, ...be(size, 3), ...data];
/** STREAMINFO data: block sizes, frame sizes, then rate, channels, bits and total bit-packed. */
const info = (minb: number, maxb: number, minf: number, maxf: number, rate: number, ch: number, bits: number, total: number) => [
  ...be(minb, 2), ...be(maxb, 2), ...be(minf, 3), ...be(maxf, 3),
  rate >> 12, (rate >> 4) & 255, ((rate & 15) << 4) | ((ch - 1) << 1) | ((bits - 1) >> 4), (((bits - 1) & 15) << 4) | Math.floor(total / 2 ** 32), ...be(total % 2 ** 32, 4),
  ...new Array(16).fill(0x11),
];
/** A frame of one CONSTANT subframe (16-bit value 0) with valid CRC-8 and CRC-16; `head` is the header after the sync, before CRC-8. */
const frame = (head: number[], variable = false) => {
  const h = [0xff, variable ? 0xf9 : 0xf8, ...head];
  const f = [...h, CRC8(h), 0x00, 0x00, 0x00];
  return [...f, ...be(CRC16(f), 2)];
};
const flac = (...parts: number[][]) => new Uint8Array([...chars('fLaC'), ...parts.flat()]);
const SI = (last = false, maxf = 0) => block(0, info(16, 16, 0, maxf, 8000, 1, 16, 32), last);

describe('FLAC read-order tour', () => {
  test('mono with a seek table: blocks by their lengths, the tags, the first frame, the next and the last', () => {
    const b = load('tone.flac');
    expect(at(b)).toEqual([
      [0, 4], [4, 4], [8, 4], [0xc, 6], [0x12, 8], [0x1a, 16], [0x2a, 4], [0x40, 4], [0x44, 4], [0x68, 4], [0x6c, 4], [0x87, 4],
      [0x9b, 2], [0x9d, 1], [0x9e, 1], [0x9f, 1], [0xa0, 1], [0xa1, 1], [0x29e, 2], [0x2a0, 2], [0x604, 7],
    ]);
    const s = tour(b).map((x) => x.say);
    expect(s[1]).toContain('0x4 + 4 + 34 = 0x2A');
    expect(s[4]).toContain('0 + 1 = 1');
    expect(s[4]).toContain('15 + 1 = 16');
    expect(s[4]).toContain('Duration: 1,600 / 8,000 = 0.2 s');
    expect(s[6]).toContain('1 seek point of 18 bytes');
    expect(s[8]).toContain('“reference libFLAC 1.5.0 20250211” runs to 0x48 + 32 = 0x68');
    expect(s[10]).toContain('“TITLE=File Anatomy tone”');
    expect(s[11]).toContain('marked last, so the audio frames start where it ends: 0x87 + 4 + 16 = 0x9B');
    expect(s[13]).toContain('block size code 9, 512 samples; sample rate code 4, 8,000 Hz');
    expect(s[16]).toContain('5 header bytes from 0x9B gives 0x20');
    expect(s[17]).toContain('type 38, LPC of order 7');
    expect(s[18]).toContain('0x5524, matches');
    expect(s[19]).toContain('seek point’s offset to 0x9B');
    expect(s[19]).toContain('this site walks that way, at most 581 bytes ahead');
    expect(s[20]).toContain('add up to 1,600 samples per channel, the 1,600 STREAMINFO promises');
    expect(s[20]).toContain('frame number 3, with 64 samples');
    expect(s[20]).toContain('ends with it, at 0x657');
    expect(say(b, 4, 'tr')).toContain('Süre: 1.600 / 8.000 = 0,2 saniye');
    same(b);
  });

  test('24-bit 96 kHz: the block size stored after the coded number, wasted bits, one frame', () => {
    const b = load('presets/hires-24bit.flac');
    expect(at(b).slice(10)).toEqual([[0x82, 2], [0x84, 1], [0x85, 1], [0x86, 1], [0x87, 2], [0x89, 1], [0x8a, 1], [0x1b0, 2]]);
    expect(say(b, 4)).toContain('96,000 Hz');
    expect(say(b, 4)).toContain('23 + 1 = 24');
    expect(say(b, 11)).toContain('block size code 7, stored after the coded number; sample rate code 11, 96,000 Hz');
    expect(say(b, 12)).toContain('sample size code 6, 24 bits');
    expect(say(b, 14)).toContain('959 + 1 = 960 samples');
    expect(say(b, 16)).toContain('LPC of order 2');
    expect(say(b, 16)).toContain('wasted low bits');
    expect(say(b, -1)).toContain('The headers of 1 frame add up to 960 samples per channel, the 960 STREAMINFO promises');
    same(b);
  });

  test('stereo: no comments, left/side frames, no seek table to name', () => {
    const b = load('presets/stereo.flac');
    expect(at(b).slice(6)).toEqual([[0x2a, 4], [0x2e, 4], [0x52, 4], [0x56, 2], [0x58, 1], [0x59, 1], [0x5a, 1], [0x5b, 1], [0x5c, 1], [0x134, 2], [0x136, 2], [0x2da, 7]]);
    expect(say(b, 8)).toContain('0. No comments follow.');
    expect(say(b, 11)).toContain('channel assignment 8, left/side: channel 1 is left, channel 2 is left − right');
    expect(say(b, 14)).toContain('2 here');
    expect(say(b, 16)).not.toContain('seek point');
    same(b);
  });

  test('tags and a picture: the second comment is summed up, the picture is stepped over', () => {
    const b = load('presets/tags-picture.flac');
    expect(at(b).slice(6, 12)).toEqual([[0x2a, 4], [0x2e, 4], [0x52, 4], [0x56, 4], [0x7b, 4], [0x10b, 2]]);
    expect(say(b, 9)).toContain('“TITLE=Tone”. The other one follows the same way.');
    expect(say(b, 10)).toContain('PICTURE block at 0x7B, 140 bytes');
    expect(say(b, 10)).toContain('0x7B + 4 + 140 = 0x10B');
    expect(say(b, 9, 'tr')).toContain('Diğeri de aynı biçimde gelir.');
    same(b);
  });

  test('a file cut short says where and why the walk ends', () => {
    const b = load('tone.flac');
    expect(say(b.slice(0, 20), -1)).toContain('STREAMINFO needs 34 bytes');
    expect(say(b.slice(0, 20), -1)).toContain('past the end of the file at 0x14');
    expect(at(b.slice(0, 0x30)).at(-1)).toEqual([0x2a, 4]);
    expect(say(b.slice(0, 0x60), -1)).toContain('The file ends before that, at 0x60.');
    expect(say(b.slice(0, 0x9b), -1)).toContain('there are no audio frames, though STREAMINFO promises 1,600 samples per channel');
    expect(say(b.slice(0, 0x9d), -1)).toContain('No frame header at 0x9B');
    expect(say(b.slice(0, 0x9d), -1)).toContain('finds none');
    expect(say(b.slice(0, 0xa1), -1)).toContain('inside this frame, before its CRC-16');
    expect(say(b.slice(0, 0xa1), -1)).toContain('but STREAMINFO promises 1,600');
    expect(say(b.slice(0, 0x200), -1)).toContain('does not match, so the frame is damaged or cut short');
    expect(say(b.slice(0, 0x650), -1)).toContain('frame number 3');
    for (const n of [0x30, 0x60, 0x9b, 0xa1, 0x200, 0x650]) same(b.slice(0, n));
  });

  test('every cut and every flipped header byte keeps the tour inside the file and in step', () => {
    for (const f of ['tone.flac', 'presets/hires-24bit.flac', 'presets/stereo.flac', 'presets/tags-picture.flac']) {
      const b = load(f);
      for (let n = 4; n <= b.length; n += 7) same(b.slice(0, n), 1);
      for (let i = 4; i < 0xa2; i++) {
        const c = b.slice();
        c[i] ^= 0xff;
        same(c, 1);
      }
    }
  });

  test('no STREAMINFO: frames that defer to it say it is missing', () => {
    const b = flac(block(1, [0, 0, 0, 0], true), frame([0x80, 0x00, 0x00]));
    expect(say(b, 1)).toContain('The first block must be STREAMINFO, but this one is type 1');
    expect(say(b, 3)).toContain('sample rate code 0, taken from STREAMINFO, which this file lacks');
    expect(say(b, 4)).toContain('sample size code 0, taken from STREAMINFO, which this file lacks');
    expect(say(b, 4, 'tr')).toContain('STREAMINFO’dan alınır: bu dosyada yok');
    same(b);
  });

  test('a variable block size, a two-byte coded number and a rate in kHz', () => {
    // block size code 6 (8-bit value − 1), rate code 12 (8-bit kHz), coded number 0xC2 0x80 = 128
    const b = flac(SI(true), frame([0x6c, 0x00, 0xc2, 0x80, 15, 44], true));
    const s = tour(b).map((x) => x.say);
    expect(s[6]).toContain('blocking strategy 1, a variable block size');
    expect(s[9]).toContain('the first byte 0xC2 starts with 2 one bits, so 1 continuation byte of 6 bits follows');
    expect(s[9]).toContain('Sample number: 128');
    expect(at(b)[10]).toEqual([0x30, 2]);
    expect(s[10]).toContain('block size 15 + 1 = 16 samples, sample rate 44 kHz = 44,000 Hz');
    expect(s[12]).toContain('type 0, CONSTANT');
    // a CONSTANT subframe holds one raw value, no Rice-coded residual
    expect(s[12]).toContain('the rest is bit-packed, and it does not decode it');
    same(b);
  });

  test('a long run of blocks is summed up and the tour still reaches the frames', () => {
    const pads = Array.from({ length: 12 }, (_, i) => block(1, [0, 0], i === 11));
    const b = flac(SI(), ...pads, frame([0x10, 0x08, 0x00]), frame([0x10, 0x08, 0x01]));
    const s = tour(b);
    const sum = s.findIndex((x) => x.say.startsWith('The next 5 blocks (PADDING)'));
    expect(sum).toBe(13);
    expect(s[sum]!.o).toBe(42 + 6 * 7);
    // the step spans the whole run it sums up, to the end of the last block
    expect(s[sum]!.n).toBe(5 * 6);
    expect(s[sum]!.say).toContain(`The last of them is at ${'0x' + (42 + 6 * 11).toString(16).toUpperCase()}`);
    expect(s[sum]!.say).toContain('the audio frames start where it ends');
    expect(s.at(-1)!.say).toContain('The headers of 2 frames add up to 384 samples per channel, but STREAMINFO promises 32');
    same(b);
  });

  test('junk before the first frame, and a frame with no end in reach', () => {
    const junk = flac(SI(true), [1, 2, 3], frame([0x10, 0x08, 0x00]));
    expect(at(junk)[6]).toEqual([0x2a, 3]);
    expect(say(junk, 6)).toContain('Scan forward for the next one: it is at 0x2D, 3 bytes later.');
    same(junk);
    // maximum frame size 8: the search goes on past 72 bytes, up to the end of the file
    const lost = flac(SI(true, 8), frame([0x10, 0x08, 0x00]).slice(0, -2), new Array(200).fill(0));
    expect(at(lost).at(-1)).toEqual([0x2a, lost.length - 0x2a]);
    expect(say(lost, -1)).toContain('no next frame turns up in the rest of the file');
    same(lost);
  });

  test('hostile lengths: a block length past the end and an empty last block', () => {
    const huge = flac(SI(), block(4, [0, 0, 0, 0], true, 0xffffff));
    expect(say(huge, 6)).toContain('0x2A + 4 + 16,777,215 = 0x100002D, past the end of the file at 0x32');
    same(huge);
    const unmarked = flac(SI());
    expect(say(unmarked, 1)).toContain('the file ends there. No block was marked last, so the file has no audio frames.');
    same(unmarked);
  });

  test('a damaged first frame: the next frame is the first sync whose header passes CRC-8, not one found by its CRC-16', () => {
    const b = load('tone.flac').slice();
    b[0x150]! ^= 0x55;
    expect(say(b, 18)).toContain('0x5524, does not match');
    expect(say(b, 19)).toContain('With the CRC-16 not matching, this site takes the first sync code after the header whose own header passes CRC-8 as the next frame: 0x2A0.');
    expect(say(b, 19)).not.toContain('2 bytes before it are the CRC-16');
    same(b);
  });

  test('STREAMINFO that comes late is not called a second one, and a rate of 0 is not called invalid', () => {
    const late = flac(block(1, [0, 0]), SI(true), frame([0x10, 0x08, 0x00]));
    expect(say(late, 2)).toContain('STREAMINFO must be the first block, and here it comes later');
    expect(say(late, 2)).not.toContain('second');
    same(late);
    const zero = flac(block(0, info(16, 16, 0, 0, 0, 1, 16, 32), true), frame([0x10, 0x08, 0x00]));
    expect(say(zero, 4)).toContain('A sample rate of 0 is allowed only for non-audio data, and it gives no duration.');
    same(zero);
  });

  test('past the frame cap the last frame named is the last one walked', () => {
    const b = flac(SI(true), ...Array.from({ length: 5002 }, (_, i) => frame([0x10, 0x08, i & 127])));
    const s = tour(b);
    expect(s.at(-2)!.say).toContain('The last this site walks is at');
    expect(s.at(-1)!.say).toContain('This site walks at most 5,000 frames');
    same(b);
  });
});
