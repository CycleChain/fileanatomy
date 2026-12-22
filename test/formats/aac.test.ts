import { describe, expect, test } from 'bun:test';
import { aac, aacMatch } from '../../src/formats/aac';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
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

  test('CRC with several blocks: the block positions come before the CRC', () => {
    const f = frame(40, true);
    f[6]! |= 2; // 3 raw data blocks
    f.set([0, 9, 0, 18, 0xab, 0xcd], 7);
    const m = run(aac, cat(f, frame(30)));
    expectCoverage(m, 70);
    expect(field(m, 'Block positions')).toMatchObject({ o: 7, n: 4, val: '0x9, 0x12' });
    expect(field(m, 'CRC')).toMatchObject({ o: 11, n: 2, val: '0xABCD' });
  });

  test('a frame shorter than its own header does not reach into the next one', () => {
    const f = frame(9, true);
    f[6]! |= 3; // 4 raw data blocks need a 15-byte header
    const m = run(aac, cat(f, frame(30)));
    expectCoverage(m, 39);
    expect(m.fields.some((x) => x.name === 'Sync word' && x.o === 9)).toBe(true);
  });

  test('profile 3 is LTP in MPEG-4 and reserved in MPEG-2', () => {
    const f = frame(40);
    f[2]! |= 0xc0;
    expect(field(run(aac, f), 'Profile and sample rate')?.val).toContain('AAC LTP');
    f[1]! |= 8;
    expect(field(run(aac, f), 'Profile and sample rate')?.val).toContain('reserved in MPEG-2');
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

  test('an ID3v2 tag between frames: still AAC, the tag is mapped and sync is not lost', () => {
    const tag = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
    const long = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 3, 7, 7, 7]);
    const b = cat(tag, frame(20), long, frame(30), frame(30));
    expect(aacMatch(b)).toBe(true);
    const m = parse(b);
    expect(m.fmt).toBe('AAC');
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'ID3v2 header').map((f) => f.o)).toEqual([0, 30]);
    expect(field(m, 'ID3v2 frames')).toMatchObject({ o: 40, n: 3 });
    expect(m.fields.filter((f) => f.name === 'Sync word')).toHaveLength(3);
    expect(field(m, 'Non-audio data')).toBeUndefined();
    expect(diagnose(m, b, translator('en'))).toMatchObject({ status: 'healthy', findings: [] });
    const say = m.tour!.map((x) => x.say).join(' ');
    expect(say).toContain('ID3v2 tag between frames');
    expect(say).toContain('Whole frames: 3');
    expect(say).not.toContain('sync is lost');
    expect(parse(b, 'tr').tour).toHaveLength(m.tour!.length);
    // “TAG” of an ID3v1 tag, then a title that starts with “ID3v1”: no ID3v2 tag there
    const v1 = new Uint8Array(128);
    v1.set(new TextEncoder().encode('TAGID3v1 title'));
    const old = parse(cat(frame(20), frame(20), v1));
    expect(old.fmt).toBe('AAC');
    expect(field(old, 'ID3v2 header')).toBeUndefined();
    // two tags in front, as in a stream that was cut into pieces
    expect(parse(cat(tag, long, frame(20), frame(20))).fmt).toBe('AAC');
  });

  test('a long run of tags and frame headers stays fast', () => {
    const tag = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0]);
    const b = new Uint8Array(20 << 20);
    for (let p = 0; p + 10 <= b.length; p += 10) b.set(tag, p);
    b.set(frame(8000), 0);
    const t0 = performance.now();
    expectCoverage(parse(b), b.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('a file cut after the frames that are mapped one by one is still cut', () => {
    const f = frame(9);
    const b = new Uint8Array(5010 * 9);
    for (let p = 0; p < b.length; p += 9) b.set(f, p);
    const status = (x: Uint8Array) => diagnose(parse(x), x, translator('en')).status;
    expect(status(b)).toBe('healthy');
    expect(status(b.subarray(0, b.length - 1))).toBe('broken');
    expect(status(b.subarray(0, b.length - 5))).toBe('broken');
  });
});
