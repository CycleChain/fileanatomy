import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { mkv, mkvMatch, webmMatch } from '../../src/formats/mkv';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** An element with a 1-byte size (n < 127) or an unknown size. */
const el = (id: number[], body: Uint8Array | number[], unknown = false) => new Uint8Array([...id, unknown ? 0xff : 0x80 | body.length, ...body]);
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of xs) out.set(x, (p += x.length) - x.length);
  return out;
};
const ebml = (doc: string) => el([0x1a, 0x45, 0xdf, 0xa3], el([0x42, 0x82], [...new TextEncoder().encode(doc)]));

describe('mkv', () => {
  test('sample: EBML header, SeekHead, Info, Tracks, Tags, Cluster, Cues', async () => {
    const b = await load('mkv/sample.mkv');
    expect(mkvMatch(b)).toBe(true);
    expect(webmMatch(b)).toBe(false);
    const m = run(mkv, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['EBML', 'Segment', 'SeekHead', 'Void', 'Info', 'Tracks', 'Tags', 'Cluster', 'Cues']);
    expect(field(m, 'DocType value')?.val).toBe('matroska');
    expect(field(m, 'Title value')?.val).toBe('File Anatomy sample');
    expect(field(m, 'Duration value')?.val).toBe('1000 (1.000 s)');
    expect(field(m, 'CodecID value')?.val).toBe('V_MJPEG');
    expect(field(m, 'TrackType value')?.val).toBe('1 (video)');
    expect(field(m, 'SeekID value')?.val).toBe('0x1549A966 (Info)');
    expect(m.fields.filter((f) => f.name === 'Frame data')).toHaveLength(2);
    expect(field(m, 'Block flags')?.val).toBe('0x80 keyframe');
  });

  test('unknown-size Segment and Clusters end at the next Cluster', () => {
    const block = el([0xa3], [0x81, 0x00, 0x05, 0x80, 1, 2, 3]);
    const cluster = () => el([0x1f, 0x43, 0xb6, 0x75], cat(el([0xe7], [0x10]), block), true).subarray(0, 4 + 1 + 3 + 9);
    const b = cat(ebml('matroska'), new Uint8Array([0x18, 0x53, 0x80, 0x67, 0xff]), cluster(), cluster());
    const m = run(mkv, b);
    expectCoverage(m, b.length);
    expect(m.groups.filter((g) => g.name === 'Cluster')).toHaveLength(2);
    expect(m.fields.filter((f) => f.name === 'Relative timestamp').map((f) => f.val)).toEqual(['5', '5']);
  });

  test('bad IDs, truncated sizes and the element cap', () => {
    const bad = cat(ebml('matroska'), new Uint8Array([0x00, 1, 2]));
    expectCoverage(run(mkv, bad), bad.length);
    expect(field(run(mkv, bad), 'Unreadable data')?.n).toBe(3);
    const many = cat(ebml('matroska'), ...Array.from({ length: 25000 }, () => el([0xec], [])));
    const m = run(mkv, many);
    expectCoverage(m, many.length);
    expect(field(m, 'More elements')).toBeDefined();
  });

  test('bytes after a known-size Segment that start no element of the format are trailing data', () => {
    const whole = cat(ebml('matroska'), el([0x18, 0x53, 0x80, 0x67], el([0xec], [0, 0])));
    for (const tail of [new TextEncoder().encode('GARBAGE~GARBAGE~'), new Uint8Array([0, 1, 2])]) {
      const b = cat(whole, tail);
      const m = run(mkv, b);
      expectCoverage(m, b.length);
      expect(field(m, 'Trailing data')).toMatchObject({ o: whole.length, n: tail.length, tail: true });
      expect(diagnose(m, b, translator('en')).status).toBe('healthy');
    }
    for (const next of [el([0xec], [0, 0]), whole, el([0x1f, 0x43, 0xb6, 0x75], [0xe7, 0x81, 0])]) expect(field(run(mkv, cat(whole, next)), 'Trailing data')).toBeUndefined();
  });

  test('a Segment whose size ends inside a child, or that lies inside the EBML header, is not a healthy file with trailing data', () => {
    const status = (b: Uint8Array) => diagnose(run(mkv, b), b, translator('en')).status;
    const seg = el([0x18, 0x53, 0x80, 0x67], el([0xec], [0, 0, 0, 0, 0, 0]));
    expect(status(cat(ebml('matroska'), seg))).toBe('healthy');
    const small = seg.slice();
    small[4]! -= 3;
    expect(status(cat(ebml('matroska'), small))).toBe('suspicious');
    const swallowed = cat(ebml('matroska'), seg, new Uint8Array(4));
    swallowed[4]! += seg.length;
    expect(status(swallowed)).toBe('broken');
  });

  test('matcher: Matroska only', async () => {
    expect(mkvMatch(ebml('matroska'))).toBe(true);
    expect(mkvMatch(ebml('webm'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'mkv') expect(mkvMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('mkv/sample.mkv');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(mkv, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(mkv, c), c.length);
  });
});
