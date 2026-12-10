import { describe, expect, test } from 'bun:test';
import { webp } from '../../src/formats/webp';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('WebP', () => {
  test('sample: RIFF header, VP8X, ALPH, VP8, XMP', async () => {
    const b = await load('sample.webp');
    const m = run(webp, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['RIFF header', 'VP8X chunk', 'ALPH chunk', 'VP8 chunk', 'XMP chunk']);
    expect(field(m, 'File size')?.val).toBe('228 byte');
    expect(field(m, 'Feature flags')?.val).toBe('0x14 · alpha, XMP');
    expect(field(m, 'Canvas width')?.val).toBe('8 px');
    expect(field(m, 'Start code')?.val).toBe('9D 01 2A');
    expect(field(m, 'Width')?.val).toBe('8 px');
    expect(field(m, 'Height')?.val).toBe('8 px');
    expect(field(m, 'Frame tag')?.val).toStartWith('0x1D0 · key frame');
    expect(field(m, 'XMP packet')?.val).toStartWith('<x:xmpmeta');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('sample.webp');
    const en = run(webp, b);
    const tr = run(webp, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[1]!.name).toBe('VP8X bloğu');
    expect(field(tr, 'Tuval genişliği')?.val).toBe('8 px');
  });

  test('lossless, animated frames and trailing bytes', () => {
    const anmf = [...'ANMF'].map((c) => c.charCodeAt(0));
    const vp8l = [...'VP8L', 5, 0, 0, 0, 0x2f, 3, 0xc0, 0, 0x10, 0].map((c) => (typeof c === 'string' ? c.charCodeAt(0) : c));
    const frame = [...anmf, 16 + vp8l.length, 0, 0, 0, 1, 0, 0, 2, 0, 0, 3, 0, 0, 1, 0, 0, 100, 0, 0, 2, ...vp8l];
    const body = [...'WEBP'].map((c) => c.charCodeAt(0)).concat(frame);
    const b = new Uint8Array([...'RIFF'].map((c) => c.charCodeAt(0)).concat([body.length, 0, 0, 0], body, [9, 9]));
    const m = run(webp, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Frame X')?.val).toBe('2 px');
    expect(field(m, 'Duration')?.val).toBe('100 ms');
    expect(field(m, 'Image info')?.val).toBe('4×4 px · alpha · version 0');
    expect(field(m, 'Pad byte')).toBeDefined();
    expect(m.groups.map((g) => g.name)).toContain('Frame · VP8L chunk');
    expect(field(m, 'After RIFF')?.n).toBe(2);
  });

  test('regression: ALPH compression 2 and 3 are invalid, not lossless', async () => {
    const b = (await load('sample.webp')).slice();
    b[0x26] = 0x02;
    expect(field(run(webp, b), 'Alpha header')?.val).toContain('compression invalid');
    expect(field(run(webp, await load('sample.webp')), 'Alpha header')?.val).toBe('0x1 · compression lossless, filter none, preprocessing 0');
  });

  test('every truncation parses and stays covered', async () => {
    const b = await load('sample.webp');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(webp, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('sample.webp');
    for (const c of mutations(b, 300)) expectCoverage(run(webp, c), c.length);
  });

  test('20 MB of tiny chunks stays fast and capped', async () => {
    const b = new Uint8Array(20_000_000);
    b.set(await load('sample.webp'));
    new DataView(b.buffer).setUint32(4, b.length - 8, true);
    for (let p = 236; p + 8 <= b.length; p += 8) b.set([74, 85, 78, 75], p);
    const t0 = performance.now();
    const m = run(webp, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
  });
});
