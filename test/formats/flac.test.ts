import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { flac } from '../../src/formats/flac';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const check = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
const TAG = [0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0];

describe('FLAC', () => {
  test('sample: metadata blocks and frames with CRCs', async () => {
    const b = await load('tone.flac');
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'FLAC signature',
      'STREAMINFO block',
      'SEEKTABLE block',
      'VORBIS_COMMENT block',
      'PADDING block',
      'Frame 1',
      'Frame 2',
      'Frame 3',
      'Frame 4',
    ]);
    expect(field(m, 'Maximum block size')?.val).toBe('512 samples');
    expect(field(m, 'Stream properties')?.val).toBe('8000 Hz · 1 ch · 16 bit · 1600 samples · 0.200 s');
    expect(field(m, 'Comment')?.val).toBe('TITLE=File Anatomy tone');
    expect(field(m, 'Comment count')?.val).toBe('1');
    expect(field(m, 'Seek point 1 · samples')?.val).toBe('512');
    const crc8 = m.fields.filter((f) => f.name === 'CRC-8');
    const crc16 = m.fields.filter((f) => f.name === 'CRC-16');
    expect(crc8).toHaveLength(4);
    expect(crc16).toHaveLength(4);
    for (const c of crc16) expect(c.val).toEndWith('valid');
    expect(m.fields.filter((f) => f.name === 'Frame number').map((f) => f.val)).toEqual(['0', '1', '2', '3']);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a corrupted frame shows a CRC-16 mismatch', async () => {
    const b = (await load('tone.flac')).slice();
    b[400]! ^= 0x55;
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'CRC-16').map((f) => f.val.endsWith('MISMATCH'))).toContain(true);
  });

  test('a damaged first frame header: skipped bytes are named, later frames still map', async () => {
    const b = (await load('tone.flac')).slice();
    const start = run(flac, b).fields.find((f) => f.name === 'Sync code')!.o;
    b[start] = 0;
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    const u = field(m, 'Unparsed data')!;
    expect(u.o).toBe(start);
    expect(m.fields.filter((f) => f.name === 'CRC-16')).toHaveLength(3);
  });

  test('PICTURE: every ID3 picture type is named', () => {
    const body = [0, 0, 0, 7, 0, 0, 0, 9, ...Buffer.from('image/png'), 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 24, 0, 0, 0, 0, 0, 0, 0, 4, 1, 2, 3, 4];
    const b = Uint8Array.from([...Buffer.from('fLaC'), 0x86, 0, 0, body.length, ...body]);
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Picture type')?.val).toBe('7 · lead artist');
    expect(field(m, 'MIME')?.val).toBe('image/png');
    expect(field(m, 'Picture data')?.val).toBe('4 byte');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('tone.flac');
    const en = run(flac, b, 'en');
    const tr = run(flac, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('FLAC imzası');
    expect(tr.groups[5]!.name).toBe('Çerçeve 1');
    expect(field(tr, 'Akış özellikleri')?.val).toBe('8000 Hz · 1 kanal · 16 bit · 1600 örnek · 0.200 s');
  });

  test('every truncation and 300 mutations stay covered', async () => {
    const b = await load('tone.flac');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(flac, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(flac, c), c.length);
  });

  test('large inputs stay fast', async () => {
    const b = await load('tone.flac');
    // 20 MB: frames 1–3 repeated after the metadata
    const head = b.subarray(0, 155);
    const frames = b.subarray(155, 1540);
    const big = new Uint8Array(20 << 20);
    big.set(head);
    let p = head.length;
    for (; p + frames.length <= big.length; p += frames.length) big.set(frames, p);
    let t0 = performance.now();
    let m = run(flac, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(m.groups.at(-1)!.name).toBe('Remaining frames');
    // 20 MB of valid frame headers whose CRC-16 never matches, maximum frame size unknown
    const noise = new Uint8Array(20 << 20);
    noise.set(head);
    noise.fill(0, 15, 18);
    const fh = b.subarray(155, 161);
    for (let q = 155; q + 8 <= noise.length; q += 8) noise.set(fh, q);
    t0 = performance.now();
    m = run(flac, noise);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, noise.length);
  });

  test('ID3v2 tags in front: still FLAC, each tag a field of its own, the tour starts after them', async () => {
    const s = await load('tone.flac');
    const long = [...TAG.slice(0, 9), 5, 1, 2, 3, 4, 5];
    for (const tag of [TAG, long, [...long, ...TAG]]) {
      const b = new Uint8Array([...tag, ...s]);
      const m = parse(b);
      expect(m.fmt).toBe('FLAC');
      expectCoverage(m, b.length);
      expect(field(m, 'ID3v2 header')).toMatchObject({ o: 0, n: 10, val: 'ID3v2.4.0' });
      expect(field(m, 'Signature')?.o).toBe(tag.length);
      expect(field(m, 'Stream properties')?.val).toBe('8000 Hz · 1 ch · 16 bit · 1600 samples · 0.200 s');
      expect(check(b)).toMatchObject({ status: 'healthy', findings: [] });
      const steps = m.tour!.map((x) => [x.o, x.n]);
      expect(steps.slice(1)).toEqual(parse(s).tour!.map((x) => [x.o + tag.length, x.n]));
      expect(parse(b, 'tr').tour).toHaveLength(m.tour!.length);
      expect(m.tour!.map((x) => x.say).join()).toContain('Duration: 1,600 / 8,000');
    }
    expect(field(run(flac, new Uint8Array([...long, ...s])), 'ID3v2 frames')).toMatchObject({ o: 10, n: 5 });
    // a tag with no FLAC after it is not FLAC
    expect(parse(new Uint8Array([...TAG, ...new Array(200).fill(0)])).fmt).not.toBe('FLAC');
  });

  test('frames larger than the STREAMINFO maximum are found all the same', async () => {
    const b = (await load('tone.flac')).slice();
    const whole = run(flac, b);
    b.set([0, 0, 20], 15); // maximum frame size
    const m = run(flac, b);
    expect(m.fields.map((f) => [f.o, f.n])).toEqual(whole.fields.map((f) => [f.o, f.n]));
    expect(field(m, 'Unparsed data')).toBeUndefined();
    expect(check(b).status).toBe('healthy');
    expect(parse(b).tour!.map((x) => x.say).join()).toContain('goes on past it');
  });

  test('an ID3v1 tag at the end is a field of its own, not part of the last frame', async () => {
    const b = await load('tone.flac');
    const x = new Uint8Array(b.length + 128);
    x.set(b);
    x.set([0x54, 0x41, 0x47], b.length);
    const m = run(flac, x);
    expectCoverage(m, x.length);
    expect(m.fields.at(-1)).toMatchObject({ name: 'ID3v1 tag', o: b.length, n: 128 });
    expect(check(x).status).toBe('healthy');
    // cut audio in front of the tag is still a cut
    const c = new Uint8Array(x.length - 40);
    c.set(b.subarray(0, b.length - 40));
    c.set(x.subarray(b.length), b.length - 40);
    expect(check(c).status).toBe('broken');
  });

  test('a whole last frame below the STREAMINFO minimum is not a cut', async () => {
    const b = (await load('tone.flac')).slice();
    b.set([0, 8, 0], 12); // minimum frame size 2048, larger than every frame
    expect(check(b).status).toBe('healthy');
  });

  test('bytes after the last frame that belong to no frame are reported', async () => {
    const s = await load('tone.flac');
    const b = new Uint8Array(s.length + 5000).fill(0x41);
    b.set(s);
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Unparsed data')?.k).toBe('gap');
    expect(check(b).status).toBe('suspicious');
  });

  test('a total of 0 samples means the length is unknown', async () => {
    const b = (await load('tone.flac')).slice();
    b[21]! &= 0xf0;
    b.fill(0, 22, 26);
    expect(field(run(flac, b), 'Stream properties')?.val).toBe('8000 Hz · 1 ch · 16 bit · length unknown');
    expect(field(run(flac, b, 'tr'), 'Akış özellikleri')?.val).toBe('8000 Hz · 1 kanal · 16 bit · uzunluk bilinmiyor');
  });

  test('STREAMINFO missing or not first, and a comment count the block does not hold, are findings', async () => {
    const s = await load('tone.flac');
    const without = new Uint8Array([...s.subarray(0, 4), ...s.subarray(42)]);
    expect(check(without)).toMatchObject({ status: 'suspicious', findings: [{ why: 'value', o: 4 }] });
    const si = s.slice(4, 42);
    const seek = 4 + ((s[43]! << 16) | (s[44]! << 8) | s[45]!);
    const late = new Uint8Array([...s.subarray(0, 4), ...s.subarray(42, 42 + seek), ...si, ...s.subarray(42 + seek)]);
    expect(check(late)).toMatchObject({ status: 'suspicious', findings: [{ why: 'value', o: 4 }] });
    const count = run(flac, s).fields.find((f) => f.name === 'Comment count')!;
    const c = s.slice();
    c[count.o] = 16;
    expect(check(c)).toMatchObject({ status: 'suspicious', findings: [{ why: 'value', o: count.o }] });
    expect(parse(c).tour!.map((x) => x.say).join()).toContain('holds only 1');
  });

  /** Frames of 192 samples, 9 bytes each, after a STREAMINFO that gives their total. */
  const many = (n: number) => {
    const b = new Uint8Array(42 + n * 9);
    b.set([0x66, 0x4c, 0x61, 0x43, 0x80, 0, 0, 34]);
    b.set([0x0a, 0xc4, 0x42, 0xf0], 18);
    new DataView(b.buffer).setUint32(22, n * 192);
    const crc = (o: number, len: number, bits: number, poly: number) => {
      let c = 0;
      for (let i = o; i < o + len; i++) {
        c ^= b[i]! << (bits - 8);
        for (let k = 0; k < 8; k++) c = (c >> (bits - 1)) & 1 ? (c << 1) ^ poly : c << 1;
        c &= 2 ** bits - 1;
      }
      return c;
    };
    for (let i = 0, o = 42; i < n; i++, o += 9) {
      b.set([0xff, 0xf8, 0x19, 0x18, i & 127], o);
      b[o + 5] = crc(o, 5, 8, 0x07);
      new DataView(b.buffer).setUint16(o + 7, crc(o, 7, 16, 0x8005));
    }
    return b;
  };

  test('frames past the first 5,000 are one field, but a cut or a damaged one is still found', () => {
    const b = many(5200);
    const m = run(flac, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Remaining frames')).toMatchObject({ o: 42 + 5000 * 9, n: 200 * 9, val: '1800 byte' });
    expect(check(b)).toMatchObject({ status: 'healthy', findings: [] });
    expect(check(b.subarray(0, 42 + 5100 * 9))).toMatchObject({ status: 'broken', findings: [{ why: 'cut' }] });
    expect(check(b.subarray(0, 42 + 5100 * 9 - 4)).status).toBe('broken');
    b[42 + 5050 * 9 + 6]! ^= 1;
    expect(check(b)).toMatchObject({ status: 'broken', findings: [{ why: 'chk', o: 42 + 5000 * 9 }] });
    expect(field(run(flac, b, 'tr'), 'Kalan çerçeveler')?.val).toBe('1800 byte · 1 tanesinde CRC-16 UYUŞMUYOR');
  });

  test('a damaged frame header does not make the STREAMINFO maximum wrong', () => {
    const b = many(20);
    b.set([0, 0, 9], 15); // the maximum frame size is right
    b.fill(1, 42 + 5 * 9, 42 + 15 * 9);
    expect(check(b).status).toBe('broken');
    expect(parse(b).tour!.map((x) => x.say).join()).not.toContain('the maximum is wrong');
  });
});
