import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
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

  const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
  const u32 = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
  const chunk = (id: string, data: number[], size = data.length) => [...Buffer.from(id), ...u32(size), ...data];
  const fmt = (tag: number, byteRate: number, align: number, ext: number[] = []) => chunk('fmt ', [tag & 255, tag >> 8, 1, 0, ...u32(8000), ...u32(byteRate), align & 255, align >> 8, 8, 0, ...ext]);
  const file = (chunks: number[][], size?: number) => {
    const body = chunks.flat();
    return new Uint8Array([...Buffer.from('RIFF'), ...u32(size ?? body.length + 4), ...Buffer.from('WAVE'), ...body]);
  };
  const status = (b: Uint8Array) => diagnose(run(wav, b), b, translator('en')).status;

  test('an odd chunk without its pad byte does not shift the chunks after it', () => {
    const data = chunk('data', [1, 2, 3]);
    const bext = chunk('bext', [65, 66]);
    let b = file([fmt(1, 8000, 1), data, bext]);
    let m = run(wav, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'Chunk ID').map((f) => f.val)).toEqual(['fmt ', 'data', 'bext']);
    expect(field(m, 'Pad byte')).toBeUndefined();
    expect(m.fields.filter((f) => f.name === 'Chunk size')[1]!.val).toBe('3 byte · no pad byte');
    expect(status(b)).toBe('healthy');
    b = file([fmt(1, 8000, 1), data, [0], bext]);
    m = run(wav, b);
    expect(m.fields.filter((f) => f.name === 'Chunk ID')).toHaveLength(3);
    expect(field(m, 'Pad byte')?.val).toBe('0x00');
    expect(status(b)).toBe('healthy');
  });

  test('a size of 0xFFFFFFFF is a stream placeholder, another size past the end is not', () => {
    const samples = [1, 2, 3, 4, 5, 6, 7, 8];
    const b = file([fmt(1, 8000, 1), chunk('data', samples, 0xffffffff)], 0xffffffff);
    const m = run(wav, b);
    expectCoverage(m, b.length);
    expect(field(m, 'RIFF size')?.val).toContain('not known (stream)');
    expect(field(m, 'Sample data')).toMatchObject({ n: 8, val: '8 byte · 8 frames · 0.001 s' });
    expect(diagnose(m, b, translator('en'))).toMatchObject({ status: 'healthy', findings: [] });
    expect(status(file([fmt(1, 8000, 1), chunk('data', samples, 100)], 0xffffffff))).toBe('broken');
  });

  test('bytes past the RIFF end that form no chunk are trailing data', () => {
    const whole = file([fmt(1, 8000, 1), chunk('data', [1, 2, 3, 4])]);
    for (const tail of ['GARBAGE~GARBAGE~', 'end']) {
      const b = new Uint8Array([...whole, ...Buffer.from(tail)]);
      const m = run(wav, b);
      expectCoverage(m, b.length);
      expect(field(m, 'Trailing data')).toMatchObject({ o: whole.length, n: tail.length, tail: true });
      expect(status(b)).toBe('suspicious');
    }
    // a whole chunk there is a common writer mistake and stays a chunk
    const b = new Uint8Array([...whole, ...chunk('LIST', [...Buffer.from('INFO')])]);
    expect(field(run(wav, b), 'List type')?.val).toBe('INFO');
    // audio that runs past the end is a cut file whatever the RIFF size says
    expect(status(file([fmt(1, 8000, 1), chunk('data', [1, 2], 100)], 28))).toBe('broken');
  });

  test('a WAV appended to a WAV is embedded, not a chunk; an AVI, WebP or AIFF appended to its own kind too', async () => {
    const rf64 = await load('rf64/sample.wav');
    const inner = await load('tone.wav');
    const odd = file([fmt(1, 8000, 1), chunk('data', [1, 2, 3])]);
    const found = (b: Uint8Array) => parse(b).traits?.filter((x) => x.kind === 'embedded').map((x) => [x.name, x.o, x.n]);
    for (const first of [inner, rf64, odd, new Uint8Array([...odd, 0])]) for (const [name, next] of [['WAV', inner], ['RF64 / BW64', rf64]] as const) {
      const b = new Uint8Array([...first, ...next]);
      const m = run(wav, b);
      expectCoverage(m, b.length);
      expect(m.fields.filter((f) => f.tail)).toMatchObject([{ o: first.length, n: next.length }]);
      expect(m.fields.some((f) => f.val === 'RIFF' && f.o > 0)).toBe(false);
      expect(found(b)).toEqual([[name, first.length, next.length]]);
      expect(status(b)).toBe('suspicious');
      const [en, tr] = (['en', 'tr'] as const).map((l) => parse(b, l).tour!);
      expect(en!.map((s) => [s.o, s.n])).toEqual(tr!.map((s) => [s.o, s.n]));
      expect(en!.find((s) => s.o === first.length)?.say).toContain('another WAVE file begins');
    }
    for (const [path, name] of [['avi/sample.avi', 'AVI'], ['webp/sample.webp', 'WebP'], ['aiff/sample.aiff', 'AIFF']] as const) {
      const one = await load(path);
      expect(found(new Uint8Array([...one, ...one]))).toEqual([[name, one.length, one.length]]);
    }
  });

  test('a RIFF size that is too small does not end the chunk walk', () => {
    const b = file([fmt(1, 8000, 1), chunk('data', [1, 2, 3, 4]), chunk('LIST', chars('INFO')), chunk('Zz01', [1, 2])], 28);
    const m = run(wav, b);
    expect(m.fields.filter((f) => f.name === 'Chunk ID').map((f) => f.val)).toEqual(['fmt ', 'data', 'LIST', 'Zz01']);
    expect(m.fields.some((f) => f.tail)).toBe(false);
  });

  test('a float sample that is not a number is said in words', () => {
    const b = file([fmt(3, 32000, 4), chunk('data', [0, 0, 0xc0, 0x7f, 0, 0, 0x80, 0x7f])]);
    b[34] = 32; // bits per sample
    const say = parse(b).tour!.map((s) => s.say).join('\n');
    expect(say).toContain('00 00 C0 7F = not a usable number');
    expect(say).not.toMatch(/NaN|Infinity|∞/);
  });

  test('sample data counts frames, blocks or neither, by codec', () => {
    const val = (...c: number[][]) => field(run(wav, file(c)), 'Sample data')?.val;
    expect(val(fmt(0x55, 0, 1152), chunk('data', new Array(2304).fill(1)))).toBe('2304 byte');
    expect(val(fmt(0x55, 1000, 1), chunk('data', new Array(2000).fill(1)))).toBe('2000 byte · 2.000 s');
    expect(val(fmt(0x11, 4000, 4), chunk('data', new Array(8).fill(0)))).toBe('8 byte · 2 blocks · 0.002 s');
    const guid = [22, 0, 8, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71];
    expect(val(fmt(0xfffe, 8000, 1, guid), chunk('data', [1, 2]))).toBe('2 byte · 2 frames · 0.000 s');
  });

  test('bext fields: version 2 loudness, 7FFF as not used; JUNK that has room for ds64 says so', async () => {
    const b = await load('wav/presets/broadcast.wav');
    const m = run(wav, b);
    expectCoverage(m, b.length);
    // EBU Tech 3285: signed, × 100; offsets inside bext: loudness at 412, reserved 180 bytes, 602 in all
    expect(field(m, 'Integrated loudness')).toMatchObject({ o: 56 + 412, n: 2, val: '-23.00 LUFS' });
    expect(field(m, 'Loudness range')?.val).toBe('6.50 LU');
    expect(field(m, 'Maximum short-term loudness')?.val).toBe('not used');
    expect(field(m, 'Reserved')).toMatchObject({ o: 56 + 422, n: 180 });
    expect(field(m, 'Origination date')?.val).toBe('2026-12-22');
    expect(field(m, 'Chunk data')?.desc).toContain('ds64');
    expect(status(b)).toBe('healthy');
    const tr = run(wav, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
    // too small for ds64, or after the audio: plain filler
    for (const c of [[chunk('JUNK', new Array(20).fill(0))], [chunk('data', [1, 2]), chunk('JUNK', new Array(28).fill(0))]]) expect(field(run(wav, file(c)), 'Chunk data')?.desc).not.toContain('ds64');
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
