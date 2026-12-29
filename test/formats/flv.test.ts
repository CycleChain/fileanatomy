import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { flv, flvMatch } from '../../src/formats/flv';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const PRESETS = ['sample', 'presets/h263-mp3', 'presets/screen', 'presets/enhanced-vp9', 'presets/enhanced-opus', 'presets/cut'];
const be = (n: number, x: number) => Array.from({ length: n }, (_, i) => Math.floor(x / 256 ** (n - 1 - i)) & 255);
const tag = (type: number, data: number[], time = 0) => [type, ...be(3, data.length), ...be(3, time % 2 ** 24), Math.floor(time / 2 ** 24), 0, 0, 0, ...data, ...be(4, 11 + data.length)];
const file = (...tags: number[][]) => Uint8Array.from([0x46, 0x4c, 0x56, 1, 5, 0, 0, 0, 9, 0, 0, 0, 0, ...tags.flat()]);
const str = (s: string) => [...be(2, s.length), ...new TextEncoder().encode(s)];
const status = (b: Uint8Array) => diagnose(run(flv, b), b, translator('en')).status;

describe('flv', () => {
  test('sample: header, onMetaData, decoder configurations and frames', async () => {
    const b = await load('flv/sample.flv');
    expect(flvMatch(b)).toBe(true);
    const m = run(flv, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
    expect(status(b)).toBe('healthy');
    expect(m.groups.slice(0, 5).map((g) => g.name)).toEqual(['Header', 'Body', 'Tag 1: script data', 'Tag 2: video', 'Tag 3: audio']);
    expect(field(m, 'Contents flags')?.val).toBe('audio + video');
    expect(field(m, 'Event name')?.val).toBe('"onMetaData"');
    expect(field(m, 'width')?.val).toBe('64 px');
    expect(field(m, 'videocodecid')?.val).toBe('7 (H.264 (AVC))');
    expect(field(m, 'filesize')?.val).toBe(`${b.length} byte`);
    expect(field(m, 'H.264 profile')?.val).toBe('100 (High)');
    expect(field(m, 'SPS')?.n).toBe(25);
    expect(field(m, 'AudioSpecificConfig')?.val).toBe('AAC LC, 44100 Hz, mono');
    expect(field(m, 'Composition time')?.n).toBe(3);
  });

  test('every preset is whole but the cut one', async () => {
    for (const p of PRESETS) {
      const b = await load(`flv/${p}.flv`);
      const m = run(flv, b);
      expectCoverage(m, b.length);
      expect(m.fields.filter((f) => f.k === 'gap' || /Undecoded|Truncated|not a tag/.test(f.name))).toEqual([]);
      expect([p, status(b)]).toEqual([p, p.endsWith('cut') ? 'broken' : 'healthy']);
    }
  });

  test('older codecs and Enhanced RTMP', async () => {
    const old = run(flv, await load('flv/presets/h263-mp3.flv'));
    expect(field(old, 'Video header')?.val).toBe('Sorenson H.263, key frame');
    expect(field(old, 'Audio header')?.val).toBe('MP3, 22 kHz, 16 bit, mono');
    expect(field(run(flv, await load('flv/presets/screen.flv')), 'Block and picture size')?.val).toContain('48 × 32 px');
    const vp9 = run(flv, await load('flv/presets/enhanced-vp9.flv'));
    expect(field(vp9, 'Video header')?.val).toBe('Enhanced RTMP, key frame, sequence start');
    expect(field(vp9, 'Codec (FourCC)')?.val).toBe('vp09');
    expect(field(vp9, 'videocodecid')?.val).toContain('(vp09)');
    expect(vp9.fields.some((f) => f.val === '"colorInfo"')).toBe(true);
    expect(field(run(flv, await load('flv/presets/enhanced-opus.flv')), 'Codec (FourCC)')?.val).toBe('Opus');
    // HEVC frames carry a signed composition time after the FourCC, VP9 frames do not
    const hevc = run(flv, file(tag(9, [0x91, ...'hvc1'].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c)).concat([0xff, 0xff, 0xd8, 1, 2]))));
    expect(field(hevc, 'Composition time')?.val).toBe('-40 ms');
    expect(field(hevc, 'Compressed video frame')?.n).toBe(2);
  });

  test('AMF0: every value type, numbers in one field, and a value that breaks off', () => {
    const data = [2, ...str('x'), 3, ...str('a'), 1, 1, ...str('b'), 5, ...str('c'), 10, 0, 0, 0, 2, 0, ...be(8, 0), 0, ...be(8, 0), ...str('d'), 11, ...be(10, 0), ...str('e'), 12, 0, 0, 0, 1, 0x7a, ...str('f'), 7, 0, 1, 0, 0, 9];
    const b = file(tag(18, data));
    const m = run(flv, b);
    expectCoverage(m, b.length);
    expect(['a', 'b', 'c', 'c: numbers', 'd', 'e', 'f'].map((n) => field(m, n)?.val)).toEqual(['true', 'null', 'array of 2', '0, 0', '1970-01-01T00:00:00.000Z', '"z"', 'reference 1']);
    expect(field(m, 'End of the list')?.n).toBe(3);
    const c = run(flv, file(tag(18, [2, ...str('x'), 3, ...str('a'), 99, 1, 2])));
    expect(c.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(c, 'Undecoded script data')?.n).toBe(3);
  });

  test('extended time, wrong back pointer, encrypted tag, unknown tag, trailing data', () => {
    expect(field(run(flv, file(tag(8, [0x2f, 1], 2 ** 24 + 5))), 'Timestamp')?.val).toBe('16777221 ms');
    const bad = file(tag(8, [0x2f, 1]), tag(8, [0x2f, 1]));
    bad[bad.length - 1] = 9;
    expect(run(flv, bad).fields.at(-1)).toMatchObject({ bad: 'warn', val: '9 byte · expected 13' });
    expect(field(run(flv, file(tag(8 | 32, [0xaf, 1, 2, 3]))), 'Filtered data')?.n).toBe(2);
    expect(run(flv, file(tag(15, [1, 2]))).groups.at(-1)?.name).toBe('Tag 1: type 15');
    const junk = run(flv, Uint8Array.from([...file(tag(8, [0x2f, 1])), ...new Array(40).fill(0x55)]));
    expect(junk.fields.at(-1)).toMatchObject({ n: 40, tail: true });
  });

  test('formats with a fixed rate, VP6, a long AAC object type, an MPEG-2 TS start', () => {
    const head = (x: number) => field(run(flv, file(tag(8, [x, 1]))), 'Audio header')?.val;
    expect([0xb2, 0x42, 0x4f, 0x5f].map(head)).toEqual(['Speex 16 kHz mono', 'Nellymoser 16 kHz mono', 'Nellymoser 16 kHz mono', 'Nellymoser 8 kHz mono']);
    const vp6 = run(flv, file(tag(9, [0x15, 0x12, 0, 0, 4, 1, 2, 3, 4, 5, 6])));
    expect(field(vp6, 'Picture crop')?.val).toBe('1 px off the width, 2 px off the height');
    expect([field(vp6, 'Compressed video frame')?.n, field(vp6, 'Compressed alpha channel')?.n]).toEqual([4, 2]);
    expect(field(run(flv, file(tag(9, [0x14, 0x12, 1, 2]))), 'Compressed video frame')?.n).toBe(2);
    expect(field(run(flv, file(tag(8, [0xaf, 0, 0xf9, 0x48, 0x80]))), 'AudioSpecificConfig')?.val).toBe('object type 42, 44100 Hz, channel layout 4');
    expect(field(run(flv, file(tag(9, [0x95, 0x61, 0x76, 0x30, 0x31, 0x80, 4, 1, 2]))), 'Decoder configuration')?.n).toBe(4);
  });

  test('H.264 headers that are cut do not pass for something else', () => {
    const short = run(flv, file(tag(9, [0x17, 1, 0])));
    expect(field(short, 'Truncated data')?.n).toBe(2);
    const sps = run(flv, file(tag(9, [0x17, 0, 0, 0, 0, 1, 100, 0, 31, 255, 0xe1, 0, 25, 0x67, 100, 0, 31])));
    expect(field(sps, 'Truncated data')?.n).toBe(6);
    expect(field(sps, 'PPS count')).toBeUndefined();
    expect(field(run(flv, file(tag(18, [2, ...str('x'), 3, ...str('constructor'), 0, ...be(8, 0), 0, 0, 9]))), 'constructor')?.val).toBe('0');
  });

  test('a long file is capped', () => {
    const b = file(...Array.from({ length: 5010 }, () => tag(8, [0x2f])));
    const m = run(flv, b);
    expectCoverage(m, b.length);
    expect(field(m, 'More tags')?.n).toBe(10 * 16);
    expect(status(b)).toBe('healthy');
    // what lies past the cap is still checked
    expect(status(b.subarray(0, b.length - 20))).toBe('broken');
    expect(status(b.slice().fill(0x55, b.length - 40))).toBe('suspicious');
  });

  test('matcher: FLV only', async () => {
    for (const f of FORMATS) if (f.key !== 'flv') expect(flvMatch(await load(f.sample))).toBe(false);
  });

  test('truncations and mutations keep coverage, and both languages the same fields', async () => {
    for (const p of PRESETS) {
      const b = await load(`flv/${p}.flv`);
      for (let n = 0; n <= b.length; n += n < 500 ? 1 : 61) expectCoverage(run(flv, b.subarray(0, n)), n);
      for (const c of mutations(b, 200)) {
        const m = run(flv, c);
        expectCoverage(m, c.length);
        expect(m.fields.some((f) => /NaN|Infinity|undefined/.test(f.val + f.name))).toBe(false);
        expect(run(flv, c, 'tr').fields.map((f) => f.o)).toEqual(m.fields.map((f) => f.o));
      }
    }
  });
});
