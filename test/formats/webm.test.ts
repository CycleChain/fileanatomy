import { describe, expect, test } from 'bun:test';
import { mkv, mkvMatch, webmMatch } from '../../src/formats/mkv';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('webm', () => {
  test('sample: VP8 and Opus tracks, blocks per track', async () => {
    const b = await load('webm/sample.webm');
    expect(webmMatch(b)).toBe(true);
    expect(mkvMatch(b)).toBe(false);
    const m = run(mkv, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'DocType value')?.val).toBe('webm');
    expect(m.fields.filter((f) => f.name === 'CodecID value').map((f) => f.val)).toEqual(['V_VP8', 'A_OPUS']);
    expect(field(m, 'SamplingFrequency value')?.val).toBe('48000');
    expect(new Set(m.fields.filter((f) => f.name === 'Track number').map((f) => f.val))).toEqual(new Set(['1', '2']));
  });

  test('matcher: WebM only', async () => {
    for (const f of FORMATS) if (f.key !== 'webm') expect(webmMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('webm/sample.webm');
    for (let n = 0; n <= b.length; n += 3) expectCoverage(run(mkv, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(mkv, c), c.length);
  });
});
