import { describe, expect, test } from 'bun:test';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/wav/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;

const u16 = (...x: number[]) => x.flatMap((v) => [v & 255, (v >> 8) & 255]);
const u32 = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
/** A chunk with its pad byte; `size` overrides the stored size. */
const chunk = (id: string, data: number[], size = data.length) => [...chars(id), ...u32(size), ...data, ...(data.length & 1 ? [0] : [])];
const riff = (...chunks: number[][]) => {
  const body = chunks.flat();
  return new Uint8Array([...chars('RIFF'), ...u32(body.length + 4), ...chars('WAVE'), ...body]);
};
const fmt = (tag: number, ch: number, sr: number, br: number, ba: number, bits: number, ext: number[] = []) => chunk('fmt ', [...u16(tag, ch), ...u32(sr), ...u32(br), ...u16(ba, bits), ...ext]);
const PCM16 = fmt(1, 1, 8000, 16000, 2, 16);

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
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('WAV read-order tour', () => {
  test('16-bit PCM: RIFF, fmt, over LIST, data, the first frame and the last', () => {
    const b = load('tone.wav');
    expect(at(b)).toEqual([[0, 12], [4, 4], [0xc, 8], [0x14, 16], [0x1c, 8], [0x24, 12], [0x5c, 8], [0x64, 2], [0x382, 2]]);
    const s = tour(b).map((x) => x.say);
    expect(s[1]).toContain('892 + 8 = 900');
    expect(s[4]).toContain('Both match');
    expect(s[5]).toContain('0x2C + 48 = 0x5C');
    expect(s[6]).toContain('800 / 2 = 400 frames. Duration: 400 / 8,000 = 0.05 s');
    expect(s[8]).toContain('0x64 + 399 × 2 = 0x382');
    expect(s[8]).toContain('0x384, the end of the file');
  });

  test('JUNK before the audio is told as room for ds64', () => {
    expect(tour(load('presets/broadcast.wav'))[2]!.say).toContain('room for a ds64 chunk');
  });

  test('8-bit PCM is unsigned', () => {
    const b = load('presets/u8-mono.wav');
    expect(at(b).slice(-3)).toEqual([[0x24, 8], [0x2c, 1], [0xcb, 1]]);
    expect(tour(b).at(-2)!.say).toContain('0x80 = 128');
  });

  test('float stereo: fact before data, one value per channel', () => {
    const b = load('presets/float-stereo.wav');
    expect(at(b).slice(-4)).toEqual([[0x26, 12], [0x32, 8], [0x3a, 8], [0x532, 8]]);
    expect(tour(b).at(-4)!.say).toContain('160 samples per channel');
    b.set([0, 0, 0x80, 0x3e, 0, 0, 0, 0xbf], 0x3a);
    expect(tour(b).at(-2)!.say).toContain('channel 1 00 00 80 3E = 0.25, channel 2 00 00 00 BF = −0.5');
    expect(tour(b, 'tr').at(-2)!.say).toContain('= 0,25, 2. kanal 00 00 00 BF = −0,5');
  });

  test('EXTENSIBLE: the sub-format GUID gives the codec before the sums are checked', () => {
    const b = load('presets/extensible-5.1.wav');
    expect(at(b).slice(3)).toEqual([[0x14, 16], [0x24, 24], [0x1c, 8], [0x3c, 8], [0x44, 18], [0x5d2, 18]]);
    expect(tour(b)[4]!.say).toContain('starts with 1 (PCM)');
    expect(tour(b)[4]!.say).toContain('names 6 speakers');
    b.set([0xff, 0xff, 0xff, 0, 0, 0x80], 0x44);
    expect(tour(b)[7]!.say).toContain('channel 1 FF FF FF = −1, channel 2 00 00 80 = −8,388,608');
    b[0x3b] = 0;
    expect(tour(b)[4]!.say).toContain('the codec is unknown');
    expect(tour(b)[5]!.say).toContain('cannot be checked while the codec is unknown');
    expect(last(b)).toContain('does not know the codec');
    expect(last(b)).not.toContain('not plain samples');
  });

  test('EXTENSIBLE: more valid bits than the sample holds is named', () => {
    const b = load('presets/extensible-5.1.wav');
    b[0x26] = 30;
    expect(tour(b)[4]!.say).toContain('claims 30 valid bits in a 24-bit sample, which cannot be');
    same(b);
  });

  test('IMA ADPCM: blocks, not frames; fact cuts the padding', () => {
    const b = load('presets/ima-adpcm.wav');
    expect(at(b).slice(4)).toEqual([[0x20, 8], [0x28, 12], [0x34, 8], [0x3c, 4]]);
    const s = tour(b).map((x) => x.say);
    expect(s[4]).toContain('(1,024 − 4 × 1) × 8 / (4 × 1) + 1 = 2,041');
    expect(s[4]).not.toContain('match');
    expect(s[6]).toContain('fact counts 400; the rest is padding. Duration: 400 / 8,000 = 0.05 s');
    expect(s[7]).toContain('sample value 0 with step index 0');
    // fact describes the whole file, so a truncated copy gives no duration from it
    expect(tour(b.slice(0, 0x100)).at(-2)!.say).not.toContain('Duration');
  });

  test('IMA ADPCM: counts that contradict each other give no false length', () => {
    const ima = (ch: number, spb: number, fact: number[], block: number[] = new Array(256).fill(0)) => riff(fmt(0x11, ch, 8000, 4000, 256, 4, u16(2, spb)), ...fact.map((x) => chunk('fact', u32(x))), chunk('data', [...block, ...block]));
    const spb = ima(1, 60000, []);
    expect(tour(spb)[4]!.say).toContain('= 505. The two do not agree.');
    expect(tour(spb)[5]!.say).not.toContain('Duration');
    const none = ima(1, 505, [0]);
    expect(tour(none)[6]!.say).toContain('1,010 samples per channel, which does not agree with the 0 in fact. Duration: 1,010 / 8,000');
    expect(tour(none)[6]!.say).not.toContain('padding');
    expect(tour(ima(1, 505, [900]))[6]!.say).toContain('fact counts 900; the rest is padding');
    const mute = ima(0, 505, []);
    expect(tour(mute)[5]!.say).not.toContain('Duration');
    expect(last(mute)).toContain('With 0 channels');
    expect(tour(ima(1, 505, [], [0, 0, 89, ...new Array(253).fill(0)])).at(-2)!.say).toContain('step table ends at 88');
    expect(tour(ima(3, 1, []))[4]!.say).toContain('= 163 (rounded down)');
    for (const b of [spb, none, mute]) same(b);
  });

  test('Microsoft ADPCM: header fields run over all channels, the later sample first', () => {
    const block = [0, 1, ...u16(16, 17, 100, 200, 90, 65446), ...new Array(6).fill(0)];
    const b = riff(fmt(2, 2, 8000, 13333, 20, 4, u16(2, 8)), chunk('data', [...block, ...block]));
    const s = tour(b);
    expect(s[4]!.say).toContain('(20 − 7 × 2) × 8 / (4 × 2) + 2 = 8');
    expect(s.at(-2)!.say).toContain('channel 1 uses predictor 0, step 16, and its first two samples are 90 and 100');
    expect(s.at(-2)!.say).toContain('channel 2 uses predictor 1, step 17, and its first two samples are −90 and 200');
    expect(s.at(-2)!.say).toContain('predicted from the two samples before it');
    expect(at(b).slice(-2)).toEqual([[0x30, 14], [0x44, 14]]);
    same(b);
  });

  test('A-law shows codes without a value; MP3 goes to its decoder', () => {
    const a = riff(fmt(6, 1, 8000, 8000, 1, 8, u16(0)), chunk('data', [0xd5, 0xd5]));
    expect(tour(a).at(-2)!.say).toContain('0xD5. Each code stands for');
    const m = riff(fmt(0x55, 2, 44100, 16000, 1, 0), chunk('data', new Array(32).fill(0xff)));
    expect(tour(m).at(-2)!.say).toContain('32 / 16,000 = 0.002 s');
    expect(last(m)).toContain('not plain samples');
    same(a);
    same(m);
  });

  test('data before fmt is remembered and decoded once fmt is read', () => {
    const b = riff(chunk('data', u16(1, 2)), PCM16);
    expect(at(b).slice(2)).toEqual([[0xc, 8], [0x18, 8], [0x20, 16], [0x28, 8], [0xc, 8], [0x14, 2], [0x16, 2]]);
    expect(tour(b)[2]!.say).toContain('no usable fmt chunk came before it');
    expect(tour(b)[7]!.say).toContain('01 00 = 1.');
    same(b);
  });

  test('an odd chunk gets a pad byte, and the walk past data is named', () => {
    const b = riff(PCM16, chunk('data', u16(1)), chunk('abcd', [1, 2, 3]), chunk('efgh', []));
    const s = tour(b);
    expect(s.at(-2)!.say).toContain('A player can stop at data');
    expect(s.at(-2)!.say).toContain('0x36 + 3 + 1 pad byte = 0x3A');
    expect(last(b)).toContain('0x42 + 0 = 0x42, the end of the file');
    expect(last(b)).not.toContain('A player can stop');
    same(b);
  });

  test('a pad byte that was left out is said, and the walk goes on right after the data', () => {
    const b = riff(PCM16, [...chars('data'), ...u32(3), 1, 2, 3], chunk('bext', [1, 2]));
    expect(tour(b).at(-2)!.say).toContain('0x2C + 3 = 0x2F, with no pad byte');
    expect(last(b)).toContain('bext chunk at 0x2F');
    expect(last(b)).toContain('the end of the file');
    same(b);
  });

  test('missing fmt, missing data, short fmt and no chunks are said, not passed over', () => {
    expect(last(riff(chunk('data', [1, 2])))).toContain('No usable fmt chunk was found');
    expect(last(riff(PCM16))).toContain('none of them was data');
    expect(last(riff())).toContain('No whole chunk header follows WAVE');
    const short = riff(chunk('fmt ', u16(1, 1)), chunk('data', [1, 2]));
    expect(tour(short)[2]!.say).toContain('at least 16 bytes');
    expect(last(short)).toContain('No usable fmt chunk was found');
    for (const b of [riff(chunk('data', [1, 2])), riff(PCM16), riff(), short]) same(b);
  });

  test('the first usable fmt and fact win over short ones', () => {
    const b = riff(chunk('fmt ', u16(1)), PCM16, chunk('fact', []), chunk('fact', u32(1)), chunk('data', u16(7)), PCM16);
    const s = tour(b).map((x) => x.say).join('\n');
    expect(s).toContain('too short to be used');
    expect(s).toContain(': 1 sample per channel');
    expect(s).toContain('07 00 = 7.');
    expect(s).toContain('keeps the first usable one');
    expect(s).not.toContain('No usable fmt');
    same(b);
  });

  test('bytes after the RIFF chunk are not taken for a damaged chunk', () => {
    const b = new Uint8Array([...riff(PCM16, chunk('data', u16(1))), ...chars('TAGTitle'), ...new Array(120).fill(32)]);
    expect(last(b)).toContain('outside the RIFF chunk');
    expect(last(b)).toContain('probably appended data');
    expect(last(b)).not.toContain('cut short');
    same(b);
  });

  test('a data size that was never written is not called an empty file', () => {
    const b = new Uint8Array([...riff(PCM16, chunk('data', [])), ...u16(1, 2, 3, 4, 5)]);
    b.fill(0, 4, 8);
    expect(tour(b)[5]!.say).toContain('the audio is in the 10 bytes after it');
    expect(last(b)).toContain('01 00 02 00 chunk at 0x2C');
    same(b);
  });

  test('floats that four digits do not hold are marked as rounded', () => {
    const f = new Uint8Array(new Float32Array([0.3, -0]).buffer);
    const b = riff(fmt(3, 2, 8000, 64000, 8, 32), chunk('data', [...f]));
    expect(last(b)).toContain('channel 1 9A 99 99 3E ≈ 0.3, channel 2 00 00 00 80 = 0.');
    same(b);
  });

  test('wrong sums, zero fields and an empty data chunk do not read as a success', () => {
    const odd = riff(fmt(1, 2, 8000, 16000, 3, 16), chunk('data', [1, 2, 3, 4, 5, 6, 7]));
    expect(tour(odd)[4]!.say).toContain('do not agree');
    expect(tour(odd)[5]!.say).toContain('7 / 3 = 2 frames, and 1 byte left over');
    expect(tour(odd)[6]!.say).toContain('cannot be told apart');
    const zero = riff(fmt(1, 0, 0, 0, 0, 0), chunk('data', [1, 2]));
    expect(tour(zero)[3]!.say).toContain('cannot be played');
    expect(tour(zero)[4]!.say).not.toContain('Both match');
    expect(last(zero)).toContain('block align of 0');
    const empty = riff(PCM16, chunk('data', []));
    expect(last(empty)).toContain('nothing to play');
    const bad = riff(fmt(0xfffe, 2, 8000, 32000, 4, 16, u16(0)), chunk('data', [1, 2]));
    expect(tour(bad)[4]!.say).toContain('missing or too short');
    for (const b of [odd, zero, empty, bad]) same(b);
  });

  test('sizes past the end and streaming placeholders', () => {
    const b = riff(PCM16, chunk('data', u16(1, 2, 3), 0xffffffff));
    b.fill(0xff, 4, 8);
    expect(tour(b)[1]!.say).toContain('placeholder');
    expect(tour(b)[5]!.say).toContain('size not known (stream), so the audio is the 6 bytes from 0x2C to the end of the file');
    expect(tour(b)[5]!.say).toContain('6 / 2 = 3 frames');
    expect(last(b)).toContain('The chunk ends at the end of the file, 0x32.');
    same(b);
    const tail = new Uint8Array([...riff(PCM16, chunk('data', u16(1))), 1, 2, 3]);
    expect(tour(tail)[1]!.say).toContain('The last 3 bytes of the file lie outside');
    expect(at(tail).at(-1)).toEqual([0x2e, 3]);
    same(tail);
  });

  test('long runs are summed up and the tour still ends with its last move', () => {
    const junk = (n: number) => Array.from({ length: n }, () => chunk('JUNK', [])).flat();
    const b = riff(junk(50), PCM16, junk(50), chunk('fact', u32(2)), junk(50), chunk('data', u16(5, 6)), junk(50));
    expect(tour(b).length).toBeLessThan(MAX_STEPS);
    expect(last(b)).toContain('The next 45 chunks (JUNK)');
    expect(last(b)).toContain('the end of the file');
    same(b);
    // zero bytes read as empty chunks, up to the parser's own limit
    const z = riff(PCM16, chunk('data', u16(1)), new Array(8 * 10_100).fill(0));
    expect(last(z)).toContain('at most 10,000 chunks');
    same(z);
  });

  test('every truncation of every sample keeps both languages on the same bytes', () => {
    for (const p of ['tone.wav', 'presets/u8-mono.wav', 'presets/float-stereo.wav', 'presets/extensible-5.1.wav', 'presets/ima-adpcm.wav', 'presets/broadcast.wav']) {
      const b = load(p);
      same(b);
      for (let n = 12; n < Math.min(b.length, 130); n++) same(b.slice(0, n));
      expect(tour(b.slice(0, 100))[1]!.say).toContain('shorter than the header says');
    }
    const cut = load('tone.wav').slice(0, 0x67);
    expect(tour(cut).at(-2)!.say).toContain('the file holds only 3');
    expect(at(cut).at(-1)).toEqual([0x64, 2]);
  });
});
