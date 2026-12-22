import { describe, expect, test } from 'bun:test';
import { jpeg } from '../../src/formats/jpeg';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('JPEG', async () => {
  const b = await load('sample.jpg');

  test('segments, JFIF, Exif and frame header', () => {
    const m = run(jpeg, b);
    expectCoverage(m, b.length);
    const names = [...new Set(m.groups.map((g) => g.name))];
    expect(names).toEqual(['SOI marker', 'APP0 segment · JFIF', 'APP1 segment · Exif', 'APP1 · Exif IFD0', 'Unmapped region', 'COM segment', 'DQT segment', 'SOF0 segment', 'DHT segment', 'SOS segment', 'Scan data', 'EOI marker']);
    expect(field(m, 'JFIF version')?.val).toBe('1.01');
    expect(field(m, 'Density units')?.val).toBe('1 · dots per inch');
    expect(field(m, 'Byte order')?.val).toBe('MM · big-endian');
    expect(field(m, 'Make')?.val).toBe('File Anatomy');
    expect(field(m, 'Make data')?.val).toBe('File Anatomy');
    expect(field(m, 'Software')?.val).toBe('PIL');
    expect(field(m, 'Orientation')?.val).toBe('1');
    expect(field(m, 'Comment')?.val).toBe('File Anatomy sample');
    expect(field(m, 'Width')?.val).toBe('16 px');
    expect(field(m, 'Height')?.val).toBe('8 px');
    expect(field(m, 'Component count')?.val).toBe('3');
    expect(m.fields.filter((f) => f.name === 'Quantization table')).toHaveLength(2);
    expect(m.fields.filter((f) => f.name === 'Symbols').map((f) => f.n)).toEqual([12, 162, 12, 162]);
    expect(field(m, 'Entropy-coded data')?.n).toBe(88);
    expect(m.fields.at(-1)?.val).toBe('FF D9 · EOI');
    // only the even-alignment pad byte after the Make string is unexplained
    expect(m.fields.filter((f) => f.k === 'gap').map((f) => [f.o, f.n])).toEqual([[93, 1]]);
  });

  test('arithmetic and lossless frames: the scan fields name their own tables, predictor and coding', () => {
    // [SOFn, coding, lossless]
    const kinds: [number, string, boolean][] = [[0xc0, 'Huffman', false], [0xc2, 'Huffman', false], [0xc3, 'Huffman', true], [0xc7, 'Huffman', true], [0xc9, 'arithmetic', false], [0xca, 'arithmetic', false], [0xcb, 'arithmetic', true], [0xcd, 'arithmetic', false], [0xce, 'arithmetic', false], [0xcf, 'arithmetic', true]];
    const f = b.findIndex((x, i) => x === 0xff && b[i + 1] === 0xc0);
    for (const [sof, coding, lossless] of kinds) {
      const c = b.slice();
      c[f + 1] = sof;
      const m = run(jpeg, c);
      const scan = m.fields.slice(m.fields.findIndex((x) => x.val === 'FF DA · SOS'));
      const text = JSON.stringify(scan);
      expect(text).toContain(coding);
      expect(text).not.toContain(coding === 'Huffman' ? 'rithmetic' : 'Huffman');
      const names = scan.map((x) => x.name);
      expect(names.includes('Spectral start')).toBe(!lossless);
      expect(names.includes('Successive approximation')).toBe(!lossless);
      expect(names.includes('Predictor') && names.includes('Point transform')).toBe(lossless);
      expect(scan.find((x) => x.name === 'Component 1')?.val).toBe(lossless ? 'DC 0' : 'DC 0 · AC 0');
      expect(/DCT/.test(scan.find((x) => x.name === 'Entropy-coded data')!.desc!)).toBe(!lossless);
      expect(text.includes('differences from the reference frame, with no prediction')).toBe(sof === 0xc7 || sof === 0xcf);
      const tr = run(jpeg, c, 'tr');
      expect(tr.fields.map((x) => [x.o, x.n, x.k])).toEqual(m.fields.map((x) => [x.o, x.n, x.k]));
      expect(JSON.stringify(tr.fields.slice(-12)).includes('Huffman')).toBe(coding === 'Huffman');
      expectCoverage(m, c.length);
    }
  });

  test('Turkish: same offsets, Turkish names', () => {
    const en = run(jpeg, b);
    const tr = run(jpeg, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(field(tr, 'Genişlik')?.val).toBe('16 px');
    expect(field(tr, 'İşaretçi')?.val).toBe('FF D8 · SOI');
    expect(tr.groups.some((g) => g.name === 'Tarama verisi')).toBe(true);
  });

  test('every truncation stays covered', () => {
    for (let n = 0; n <= b.length; n++) expectCoverage(run(jpeg, b.subarray(0, n)), n);
  });

  test('mutations do not throw', () => {
    for (const c of mutations(b, 300)) expectCoverage(run(jpeg, c), c.length);
  });

  test('restart markers and trailing data', () => {
    const sos = b.indexOf(0xda, 700) - 1;
    const scan = sos + 14;
    const c = new Uint8Array([...b.subarray(0, scan), 1, 2, 0xff, 0x00, 0xff, 0xd0, 3, 0xff, 0xff, 0xd9, 9, 9]);
    const m = run(jpeg, c);
    expectCoverage(m, c.length);
    expect(field(m, 'Entropy-coded data')?.val).toBe('7 byte · 1 RST');
    expect(field(m, 'Fill bytes')?.n).toBe(1);
    expect(field(m, 'Data after EOI')?.n).toBe(2);
  });

  test('20 MB scan and 20 MB of tiny segments parse quickly', () => {
    const big = new Uint8Array(20_000_000);
    big.set(b.subarray(0, 720));
    big.set([0xff, 0xd9], big.length - 2);
    let t0 = performance.now();
    let m = run(jpeg, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(field(m, 'Entropy-coded data')?.n).toBe(big.length - 722);

    const segs = new Uint8Array(20_000_000);
    segs.set([0xff, 0xd8]);
    for (let i = 2; i + 4 <= segs.length; i += 4) segs.set([0xff, 0xfe, 0, 2], i);
    t0 = performance.now();
    m = run(jpeg, segs);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, segs.length);
  });

  test('regression: a corrupt DHT or DQT length does not swallow the next marker', () => {
    const c = new Uint8Array([0xff, 0xd8, 0xff, 0xc4, 0, 20, 0, 255, ...new Array(15).fill(0), 1, 0xff, 0xfe, 0, 3, 65, 0xff, 0xd9]);
    const m = run(jpeg, c);
    expectCoverage(m, c.length);
    expect(field(m, 'Symbols')?.n).toBe(1);
    expect(field(m, 'Comment')?.val).toBe('A');
    expect(m.fields.at(-1)?.val).toBe('FF D9 · EOI');

    const d = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 11, 0x10, 0, 1, 0, 2, 0, 3, 0, 4, 0xff, 0xd9]);
    const q = run(jpeg, d);
    expectCoverage(q, d.length);
    expect(field(q, 'Quantization table')?.val).toBe('1 2 3 4 …');
    expect(q.fields.at(-1)?.val).toBe('FF D9 · EOI');
  });

  test('regression: unknown TIFF type, FLOAT values and binary APP ids', () => {
    // Exif with two IFD0 entries: tag 0x9999 of type 99, tag 0x9998 FLOAT 1.5
    const tiff = [0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 2, 0x99, 0x99, 0, 99, 0, 0, 0, 1, 0, 0, 0, 0, 0x99, 0x98, 0, 11, 0, 0, 0, 1, 0x3f, 0xc0, 0, 0, 0, 0, 0, 0];
    const app1 = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff];
    const app2 = [1, 2, 0, 9];
    const c = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, app1.length + 2, ...app1, 0xff, 0xe2, 0, 6, ...app2, 0xff, 0xd9]);
    const m = run(jpeg, c);
    expectCoverage(m, c.length);
    expect(field(m, 'Tag 0x9999')?.val).toBe('unknown type');
    expect(field(m, 'Tag 0x9998')?.val).toBe('1.5');
    expect(m.groups.some((g) => g.name === 'APP2 segment')).toBe(true);
    expect(run(jpeg, c, 'tr').fields.find((f) => f.name === 'Etiket 0x9999')?.val).toBe('bilinmeyen tür');
  });

  test('ASCII values that hold UTF-8 are read as UTF-8, others as Latin-1', () => {
    const val = (text: number[]) => {
      const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x0e, 1, 2, 0, text.length & 255, text.length >> 8, 0, 0, 26, 0, 0, 0, 0, 0, 0, 0, ...text];
      const L = tiff.length + 8;
      const c = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, L >> 8, L & 255, ...[...'Exif\0\0'].map((x) => x.charCodeAt(0)), ...tiff, 0xff, 0xd9]);
      return field(run(jpeg, c), 'ImageDescription')?.val;
    };
    expect(val([0xc2, 0xa9, 0x41, 0x42, 0x43, 0])).toBe('©ABC');
    expect(val([0xa9, 0x41, 0x42, 0x43, 0])).toBe('©ABC');
    // the 160-byte limit falls inside a two-byte character
    expect(val([0x41, ...Array.from({ length: 100 }, () => [0xc2, 0xa9]).flat(), 0])).toBe('A' + '©'.repeat(79));
  });

  test('Adobe APP14: a 5-byte name, then version, flags and the colour transform', () => {
    const c = (extra: number[]) => Uint8Array.from([0xff, 0xd8, 0xff, 0xee, 0, 14 + extra.length, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 0x64, 0xc0, 0, 0, 0, 1, ...extra, 0xff, 0xd9]);
    const m = run(jpeg, c([]));
    expectCoverage(m, 18 + 2);
    expect(m.groups.map((g) => g.name)).toContain('APP14 segment · Adobe');
    expect(field(m, 'Identifier')).toMatchObject({ n: 5, val: 'Adobe' });
    expect(field(m, 'Version')?.val).toBe('100');
    expect(field(m, 'Transform')?.val).toBe('1 · YCbCr');
    expect(field(run(jpeg, c([7, 8])), 'Extra data')?.n).toBe(2);
  });
});
