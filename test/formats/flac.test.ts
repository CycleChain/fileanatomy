import { describe, expect, test } from 'bun:test';
import { flac } from '../../src/formats/flac';
import { expectCoverage, field, load, mutations, run } from '../helpers';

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
});
