import { describe, expect, test } from 'bun:test';
import { wav } from '../../src/formats/wav';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('WAV', () => {
  test('sample: RIFF header, fmt, LIST INFO, data', async () => {
    const b = await load('tone.wav');
    const m = run(wav, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['RIFF header', 'fmt chunk', 'LIST chunk', 'data chunk']);
    expect(field(m, 'RIFF size')?.val).toBe('892 byte');
    expect(field(m, 'Format tag')?.val).toBe('0x1 · PCM');
    expect(field(m, 'Channels')?.val).toBe('1');
    expect(field(m, 'Sample rate')?.val).toBe('8000 Hz');
    expect(field(m, 'Bits per sample')?.val).toBe('16 bit');
    expect(field(m, 'Title')?.val).toBe('File Anatomy tone');
    expect(field(m, 'Software')?.val).toBe('mkwav.py');
    expect(field(m, 'Sample data')?.val).toBe('800 byte · 400 frames · 0.050 s');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('LIST: non-INFO types are not described as adtl; sub-chunks past the cap stay mapped', () => {
    const riff = (list: number[]) => {
      const b = new Uint8Array(12 + 8 + list.length);
      const dv = new DataView(b.buffer);
      b.set(Buffer.from('RIFF'), 0);
      dv.setUint32(4, b.length - 8, true);
      b.set(Buffer.from('WAVELIST'), 8);
      dv.setUint32(16, list.length, true);
      b.set(list, 20);
      return b;
    };
    let b = riff([...Buffer.from('exif')]);
    let m = run(wav, b);
    expect(field(m, 'List type')?.desc).not.toContain('adtl');
    const subs: number[] = [];
    for (let i = 0; i < 1001; i++) subs.push(...Buffer.from('ISFT'), 0, 0, 0, 0);
    b = riff([...Buffer.from('INFO'), ...subs]);
    m = run(wav, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Remaining list data')?.val).toBe('8 byte');
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('tone.wav');
    const en = run(wav, b, 'en');
    const tr = run(wav, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('RIFF başlığı');
    expect(field(tr, 'Örnekleme hızı')?.val).toBe('8000 Hz');
    expect(field(tr, 'Başlık')?.val).toBe('File Anatomy tone');
  });

  test('every truncation and 300 mutations stay covered', async () => {
    const b = await load('tone.wav');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(wav, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(wav, c), c.length);
  });

  test('large inputs stay fast', async () => {
    const b = await load('tone.wav');
    // 20 MB data chunk
    const big = new Uint8Array(20 << 20);
    const dataAt = 92;
    big.set(b.subarray(0, dataAt + 8));
    const dv = new DataView(big.buffer);
    dv.setUint32(dataAt + 4, big.length - dataAt - 8, true);
    let t0 = performance.now();
    let m = run(wav, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    // 20 MB of empty JUNK chunks: the chunk cap must hold
    const junk = new Uint8Array(20 << 20);
    junk.set(b.subarray(0, 12));
    for (let p = 12; p + 8 <= junk.length; p += 8) junk.set([74, 85, 78, 75], p);
    t0 = performance.now();
    m = run(wav, junk);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, junk.length);
  });
});
