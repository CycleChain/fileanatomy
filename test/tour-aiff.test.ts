import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';

const load = (path: string) => new Uint8Array(readFileSync('samples/aiff/' + path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);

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

describe('AIFF read-order tour', () => {
  test('sample: FORM, COMM and its rate, the chunks between, then the sound', () => {
    const b = load('sample.aiff');
    expect(at(b)).toEqual([[0, 12], [4, 4], [0xc, 16], [0x1c, 10], [0x26, 8], [0x40, 8], [0x6c, 8], [0x88, 8], [0xac, 16], [0xbc, 800], [0xbc, 2], [0x3da, 2]]);
    const s = tour(b).map((x) => x.say);
    expect(s[1]).toContain('980 + 8 = 988');
    expect(s[3]).toContain('16,395 − 16,383 = 12');
    expect(s[3]).toContain('gives 8,000 Hz');
    expect(s[6]).toContain('from marker 1 to marker 2: frames 0 to 400');
    expect(s[9]).toContain('400 frames × 1 × 2 bytes = 800');
    expect(s[9]).toContain('Duration: 400 / 8,000 = 0.05 s');
    expect(s[11]).toContain('0xBC + 399 × 2 = 0x3DA');
  });

  test('byte order follows the compression type', () => {
    const b = load('presets/sowt-stereo.aifc');
    b.set([0xfe, 0xff, 0x00, 0x01], 84);
    expect(tour(b).at(-2)!.say).toContain('channel 1 FE FF = −2, channel 2 00 01 = 256');
    b.set(Buffer.from('twos'), 50);
    expect(tour(b).at(-2)!.say).toContain('channel 1 FE FF = −257, channel 2 00 01 = 1');
  });

  test('a float sample that is not a number is said in words', () => {
    const b = load('presets/float32.aifc');
    b.set([0x7f, 0xc0, 0, 0], 84); // the first sample; afinfo puts the audio at 84
    const say = tour(b).map((s) => s.say).join('\n');
    expect(say).toContain('7F C0 00 00 = not a usable number');
    expect(say).not.toContain('NaN');
  });

  test('24-bit block-aligned, float and ima4', () => {
    let b = load('presets/pcm24-aligned.aiff');
    b.set([0x80, 0, 0], 512);
    expect(tour(b).at(-2)!.say).toContain('80 00 00 = −8,388,608');
    expect(tour(b).some((s) => s.say.includes('0x36 + 458 = 0x200'))).toBe(true);
    b = load('presets/float32.aifc');
    b.set([0xbe, 0x80, 0, 0], 84);
    expect(tour(b).at(-2)!.say).toContain('BE 80 00 00 = −0.25');
    expect(tour(b, 'tr').at(-2)!.say).toContain('= −0,25');
    b = load('presets/ima4.aifc');
    // top 9 bits: the predictor, low 7: the step index
    b.set([0xff, 0x85], 72);
    expect(tour(b).at(-2)!.say).toContain('sample value −128 with step index 5');
    expect(tour(b).at(-3)!.say).toContain('640 / 8,000 = 0.08 s');
  });

  test('damaged files keep a tour that agrees in both languages', () => {
    for (const f of ['sample.aiff', 'presets/sowt-stereo.aifc', 'presets/float32.aifc', 'presets/pcm24-aligned.aiff', 'presets/ima4.aifc']) {
      const b = load(f);
      same(b);
      for (let n = 20; n < b.length; n += 7) same(b.slice(0, n));
    }
    const b = load('sample.aiff');
    b.set(Buffer.from('XXXX'), 12);
    expect(tour(b).at(-1)!.say).toContain('No COMM chunk');
    same(b);
  });
});
