import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { avi, aviMatch } from '../../src/formats/avi';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const enc = (s: string) => new TextEncoder().encode(s);
function chunk(id: string, data: Uint8Array) {
  const b = new Uint8Array(8 + data.length + (data.length & 1));
  b.set(enc(id));
  new DataView(b.buffer).setUint32(4, data.length, true);
  b.set(data, 8);
  return b;
}
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of xs) out.set(x, (p += x.length) - x.length);
  return out;
};
const list = (id: string, type: string, ...xs: Uint8Array[]) => chunk(id, cat(enc(type), ...xs));

describe('avi', () => {
  test('sample: headers, stream formats, movi chunks, index', async () => {
    const b = await load('avi/sample.avi');
    expect(aviMatch(b)).toBe(true);
    const m = run(avi, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['RIFF AVI', 'LIST hdrl', 'LIST strl', 'LIST strl', 'JUNK', 'LIST movi', 'Index']);
    expect(field(m, 'Microseconds per frame')?.val).toBe('500000 µs (2.000 fps)');
    expect(field(m, 'Stream type')?.val).toBe('vids (video)');
    expect(field(m, 'Handler')?.val).toBe('MJPG');
    expect(field(m, 'Compression')?.val).toBe('MJPG');
    expect(field(m, 'Format tag')?.val).toBe('0x1 (PCM)');
    expect(field(m, 'Sample rate')?.val).toBe('8000 Hz');
    expect(m.fields.filter((f) => f.name === 'Stream 0 compressed video frame')).toHaveLength(2);
    expect(m.fields.filter((f) => f.name === 'Index entry')).toHaveLength(10);
    expect(field(m, 'Pad byte')?.o).toBe(10305);
  });

  test('INFO text, odd sizes, unknown chunks and trailing bytes', () => {
    const b = cat(list('RIFF', 'AVI ', list('LIST', 'INFO', chunk('ISFT', enc('File Anatomy\0'))), chunk('zzzz', new Uint8Array(3))), new Uint8Array([9, 9]));
    new DataView(b.buffer).setUint32(4, b.length - 10, true);
    const m = run(avi, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Software')?.val).toBe('File Anatomy');
    expect(field(m, 'Chunk data')?.n).toBe(3);
    expect(field(m, 'Trailing data')?.n).toBe(2);
  });

  test('strf: the palette and codec data after the fixed header are mapped', () => {
    const file = (type: string, strf: Uint8Array) => {
      const strh = new Uint8Array(56);
      strh.set(enc(type));
      return list('RIFF', 'AVI ', list('LIST', 'hdrl', list('LIST', 'strl', chunk('strh', strh), chunk('strf', strf))));
    };
    const extra = (type: string, strf: Uint8Array) => {
      const b = file(type, strf);
      const m = run(avi, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
      expect(diagnose(m, b, translator('en')).status).toBe('healthy');
      return m;
    };
    const vids = new Uint8Array(40 + 1024).fill(7);
    vids.set([8, 0], 14);
    expect(field(extra('vids', vids), 'Palette')?.n).toBe(1024);
    vids.set([24, 0], 14);
    expect(field(extra('vids', vids), 'Codec data')?.n).toBe(1024);
    const auds = new Uint8Array(30).fill(1);
    auds.set([12, 0], 16);
    expect(field(extra('auds', auds), 'Codec data')?.n).toBe(12);
    // a header cut short has no codec data
    expect(field(run(avi, file('vids', vids.subarray(0, 38))), 'Codec data')).toBeUndefined();
  });

  test('a long movi list is capped', () => {
    const one = chunk('00dc', new Uint8Array(2));
    const b = list('RIFF', 'AVI ', list('LIST', 'movi', ...Array.from({ length: 6000 }, () => one)));
    const m = run(avi, b);
    expectCoverage(m, b.length);
    expect(field(m, 'More chunks')?.n).toBe(1000 * 10);
  });

  test('an appended RIFF file that is not an AVIX form is trailing data, not more AVI chunks', async () => {
    const avib = await load('avi/sample.avi');
    const wav = await load('wav/tone.wav');
    const m = run(avi, cat(avib, wav));
    expectCoverage(m, avib.length + wav.length);
    expect(field(m, 'Trailing data')).toMatchObject({ o: avib.length, n: wav.length, tail: true });
    expect(m.groups.some((g) => g.name.startsWith('RIFF WAVE'))).toBe(false);
  });

  test('matcher: RIFF AVI only', async () => {
    expect(aviMatch(enc('RIFF\0\0\0\0WAVE'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'avi') expect(aviMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('avi/sample.avi');
    for (let n = 0; n <= b.length; n += n < 400 ? 1 : 97) expectCoverage(run(avi, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(avi, c), c.length);
  });
});
