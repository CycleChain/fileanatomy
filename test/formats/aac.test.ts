import { describe, expect, test } from 'bun:test';
import { aac, aacMatch } from '../../src/formats/aac';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

/** One ADTS frame of n bytes: MPEG-4 LC, 44.1 kHz stereo, optional CRC. */
function frame(n: number, crc = false) {
  const b = new Uint8Array(n);
  b[0] = 0xff;
  b[1] = crc ? 0xf0 : 0xf1;
  b[2] = (1 << 6) | (4 << 2);
  b[3] = (2 << 6) | (n >> 11);
  b[4] = (n >> 3) & 0xff;
  b[5] = ((n & 7) << 5) | 0x1f;
  b[6] = 0xfc;
  return b;
}
const cat = (...xs: Uint8Array[]) => {
  const out = new Uint8Array(xs.reduce((s, x) => s + x.length, 0));
  let p = 0;
  for (const x of xs) out.set(x, (p += x.length) - x.length);
  return out;
};

describe('aac', () => {
  test('sample: five ADTS frames', async () => {
    const b = await load('aac/sample.aac');
    expect(aacMatch(b)).toBe(true);
    const m = run(aac, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['Frame 0', 'Frame 1', 'Frame 2', 'Frame 3', 'Frame 4']);
    expect(field(m, 'Sync word')?.val).toBe('FFF, MPEG-4, no CRC');
    expect(field(m, 'Profile and sample rate')?.val).toBe('AAC LC, 22050 Hz');
    expect(field(m, 'Channels and frame length')?.val).toBe('1 channel (mono), 209 byte, VBR, 1 block');
    expect(field(m, 'Raw data block')?.n).toBe(202);
  });

  test('ID3v2 tag, CRC and junk between frames', () => {
    const id3 = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4]);
    const b = cat(id3, frame(20, true), new Uint8Array([1, 2, 3]), frame(30), frame(30));
    expect(aacMatch(b)).toBe(false); // junk right after the first frame
    const m = run(aac, b);
    expectCoverage(m, b.length);
    expect(field(m, 'ID3v2 header')?.val).toBe('ID3v2.4.0');
    expect(field(m, 'ID3v2 frames')?.n).toBe(4);
    expect(field(m, 'CRC')?.n).toBe(2);
    expect(field(m, 'Channels and frame length')?.val).toBe('2 channels (stereo), 20 byte, VBR, 1 block');
    expect(field(m, 'Non-audio data')?.n).toBe(3);
  });

  test('matcher: needs two frames or one that fills the file; never MP3', async () => {
    expect(aacMatch(frame(40))).toBe(true);
    expect(aacMatch(cat(frame(40), new Uint8Array(10)))).toBe(false);
    const mp3 = frame(40);
    mp3[1] = 0xfb; // layer 01
    expect(aacMatch(cat(mp3, mp3))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'aac') expect(aacMatch(await load(f.sample))).toBe(false);
  });

  test('many frames are capped', () => {
    const one = frame(8);
    const b = cat(...Array.from({ length: 6000 }, () => one));
    const m = run(aac, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Remaining frames')?.n).toBe(1000 * 8);
  });

  test('truncation at every length and mutations keep coverage', async () => {
    const b = await load('aac/sample.aac');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(aac, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(aac, c), c.length);
  });
});
