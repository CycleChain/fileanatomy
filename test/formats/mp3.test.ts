import { describe, expect, test } from 'bun:test';
import { FORMATS } from '../../src/formats';
import { mp3 } from '../../src/formats/mp3';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('MP3', () => {
  test('sample: ID3v2, Info frame, MPEG frames, ID3v1', async () => {
    const b = await load('tone.mp3');
    const m = run(mp3, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'ID3v2 tag header',
      'TIT2 frame · Title',
      'ID3v2 padding',
      ...Array.from({ length: 7 }, (_, i) => `Frame ${i + 1}`),
      'ID3v1 tag',
    ]);
    expect(field(m, 'Version')?.val).toBe('2.3.0');
    expect(field(m, 'Tag size')?.val).toBe('39 byte');
    expect(m.fields.filter((f) => f.name === 'Title').map((f) => f.val)).toEqual(['File Anatomy tone', 'File Anatomy tone']);
    expect(field(m, 'Sync / version / layer')?.val).toBe('0xFFE3 · MPEG-2.5 Layer III');
    expect(field(m, 'Channel mode')?.val).toBe('mono');
    expect(field(m, 'VBR header')?.val).toBe('Info');
    expect(field(m, 'Frame count')?.val).toBe('6');
    expect(field(m, 'Byte count')?.val).toBe('648 byte');
    expect(m.fields.filter((f) => f.name === 'Bitrate / sample rate').map((f) => f.val)).toEqual(['24 kbps · 8000 Hz', ...Array(6).fill('8 kbps · 8000 Hz')]);
    expect(field(m, 'Genre')?.val).toBe('255 · none');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('matcher: UTF-16LE text is not MP3, a frame header is', () => {
    const { match } = FORMATS.find((f) => f.key === 'mp3')!;
    expect(match(new Uint8Array([0xff, 0xfe, 0x22, 0, 0x6b, 0, 0x65, 0, 0x79, 0, 0x22, 0, 0x0a, 0]))).toBe(false);
    expect(match(new Uint8Array([0xff, 0xfb, 0x90, 0, 0, 0, 0, 0]))).toBe(true);
  });

  test('Layer III CRC-16 is checked', () => {
    // first 15 bytes of a frame written by `lame -p` (error protection on)
    const b = Uint8Array.from(Buffer.from('ffe248c417480035731e70095a1801', 'hex'));
    let m = run(mp3, b);
    expectCoverage(m, b.length);
    expect(field(m, 'CRC-16')?.val).toBe('0x1748 · valid');
    b[8]! ^= 1;
    m = run(mp3, b);
    expect(field(m, 'CRC-16')?.val).toBe('0x1748 · MISMATCH');
  });

  test('trailing bytes too short for a header are non-audio, not capped frames', async () => {
    const s = await load('tone.mp3');
    const b = Uint8Array.from([...s.subarray(0, s.length - 128), 0, 0]);
    const m = run(mp3, b);
    expectCoverage(m, b.length);
    expect(m.fields.at(-1)!.name).toBe('Non-audio data');
    expect(field(m, 'Remaining frames')).toBeUndefined();
  });

  test('WXXX: encoding byte, then description and URL', () => {
    const body = [0, 0, ...Buffer.from('https://x.test')];
    const frame = [...Buffer.from('WXXX'), 0, 0, 0, body.length, 0, 0, ...body];
    const b = Uint8Array.from([...Buffer.from('ID3'), 3, 0, 0, 0, 0, 0, frame.length, ...frame]);
    const m = run(mp3, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Text encoding')?.val).toBe('0 · Latin-1');
    expect(field(m, 'URL')?.val).toBe('https://x.test');
  });

  test('Turkish: same offsets, Turkish names', async () => {
    const b = await load('tone.mp3');
    const en = run(mp3, b, 'en');
    const tr = run(mp3, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('ID3v2 etiket başlığı');
    expect(tr.groups[3]!.name).toBe('Çerçeve 1');
    expect(field(tr, 'Kanal kipi')?.val).toBe('mono');
    expect(field(tr, 'Tür')?.val).toBe('255 · yok');
  });

  test('every truncation and 300 mutations stay covered', async () => {
    const b = await load('tone.mp3');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(mp3, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(mp3, c), c.length);
  });

  test('large inputs stay fast', async () => {
    const b = await load('tone.mp3');
    // 20 MB: the 8 kbps frames repeated after the tag (about 290 000 frames)
    const frame = b.subarray(265, 337);
    const big = new Uint8Array(20 << 20);
    big.set(b.subarray(0, 265));
    let p = 265;
    for (; p + frame.length <= big.length; p += frame.length) big.set(frame, p);
    let t0 = performance.now();
    let m = run(mp3, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(m.groups.at(-1)!.name).toBe('Remaining frames');
    // 20 MB of 0xFF: sync-like bytes but no valid header
    const ff = new Uint8Array(20 << 20).fill(0xff);
    t0 = performance.now();
    m = run(mp3, ff);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, ff.length);
    // ID3v2 tag declaring a huge size and frame count
    const tag = new Uint8Array(20 << 20);
    tag.set([0x49, 0x44, 0x33, 3, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f]);
    for (let q = 10; q + 10 <= tag.length; q += 10) tag.set([0x54, 0x58, 0x58, 0x58], q);
    t0 = performance.now();
    m = run(mp3, tag);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, tag.length);
  });
});
