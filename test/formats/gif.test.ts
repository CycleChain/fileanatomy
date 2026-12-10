import { describe, expect, test } from 'bun:test';
import { gif } from '../../src/formats/gif';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('GIF', async () => {
  const b = await load('sample.gif');

  test('header, screen, extensions and two frames', () => {
    const m = run(gif, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Header',
      'Logical screen descriptor',
      'Global colour table',
      'Application extension · NETSCAPE2.0',
      'Comment extension',
      'Graphic control extension',
      'Image #1',
      'Image #1 data',
      'Graphic control extension',
      'Image #2',
      'Local colour table',
      'Image #2 data',
      'Trailer',
    ]);
    expect(field(m, 'Version')?.val).toBe('89a');
    expect(field(m, 'Canvas width')?.val).toBe('8 px');
    expect(field(m, 'Colour table')?.val).toBe('4 colours · 12 byte');
    expect(field(m, 'Loop count')?.val).toBe('0 · forever');
    expect(field(m, 'Comment')?.val).toBe('File Anatomy sample');
    expect(field(m, 'Delay')?.val).toBe('200 ms');
    expect(m.fields.filter((f) => f.name === 'Width').map((f) => f.val)).toEqual(['8 px', '6 px']);
    expect(field(m, 'LZW data sub-blocks')?.val).toBe('24 byte · 1 sub-blocks');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish: same offsets, Turkish names', () => {
    const en = run(gif, b);
    const tr = run(gif, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[1]!.name).toBe('Mantıksal ekran tanımlayıcısı');
    expect(field(tr, 'Döngü sayısı')?.val).toBe('0 · sonsuz');
    expect(field(tr, 'Alt blok no')?.val).toBe('1 · döngü');
  });

  test('every truncation stays covered', () => {
    for (let n = 0; n <= b.length; n++) expectCoverage(run(gif, b.subarray(0, n)), n);
  });

  test('mutations do not throw', () => {
    for (const c of mutations(b, 300)) expectCoverage(run(gif, c), c.length);
  });

  test('20 MB of image sub-blocks and 20 MB of empty extensions parse quickly', () => {
    const big = new Uint8Array(20_000_000).fill(255);
    big.set(b.subarray(0, 86));
    const tail = big.length - 2 - ((big.length - 88) % 256);
    big.set([0, 0x3b], tail);
    let t0 = performance.now();
    let m = run(gif, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(field(m, 'LZW data sub-blocks')?.n).toBe(tail - 86);

    const ext = new Uint8Array(20_000_000);
    ext.set(b.subarray(0, 25));
    for (let i = 25; i + 3 <= ext.length; i += 3) ext.set([0x21, 0xfe, 0], i);
    t0 = performance.now();
    m = run(gif, ext);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, ext.length);
  });
});
