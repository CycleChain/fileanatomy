import { describe, expect, test } from 'bun:test';
import { wmf, wmfMatch } from '../../src/formats/wmf';
import { FORMATS } from '../../src/formats';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);

describe('wmf', () => {
  test('sample: placeable header, META_HEADER, drawing records, META_EOF', async () => {
    const b = await load('wmf/sample.wmf');
    expect(wmfMatch(b)).toBe(true);
    const m = run(wmf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(names(m)).toEqual([
      'Placeable header',
      'Header',
      'META_SETMAPMODE',
      'META_SETWINDOWORG',
      'META_SETWINDOWEXT',
      'META_CREATEPENINDIRECT',
      'META_SELECTOBJECT',
      'META_CREATEBRUSHINDIRECT',
      'META_SELECTOBJECT',
      'META_RECTANGLE',
      'META_ELLIPSE',
      'META_MOVETO',
      'META_LINETO',
      'META_SETBKMODE',
      'META_TEXTOUT',
      'META_DELETEOBJECT',
      'META_DELETEOBJECT',
      'META_EOF',
    ]);
    expect(field(m, 'Key')?.val).toBe('0x9AC6CDD7');
    expect(field(m, 'Bounding box')?.val).toBe('(0, 0) – (1000, 1000)');
    expect(field(m, 'Units per inch')?.val).toBe('1440 (twips)');
    expect(field(m, 'Checksum')?.val).toBe('0x52B1 · valid');
    expect(field(m, 'Type')?.val).toBe('1 (memory metafile)');
    expect(field(m, 'Version')?.val).toBe('0x0300 (Windows 3.0, DIBs)');
    expect(field(m, 'File size')?.val).toBe('97 words (194 byte) · matches');
    expect(field(m, 'Object count')?.val).toBe('2');
    expect(field(m, 'Largest record')?.val).toBe('12 words');
    expect(field(m, 'Function')?.val).toBe('0x0103 META_SETMAPMODE');
    expect(field(m, 'Map mode')?.val).toBe('8 (MM_ANISOTROPIC)');
    expect(field(m, 'Pen style')?.val).toBe('0x0000: PS_SOLID');
    expect(field(m, 'Pen style')?.bits?.length).toBe(3);
    expect(field(m, 'Pen width')?.val).toBe('2');
    expect(field(m, 'Colour')?.val).toBe('#C02020');
    expect(field(m, 'Brush style')?.val).toBe('0 (BS_SOLID)');
    expect(field(m, 'Text')?.val).toBe('File Anatomy');
    const rect = m.groups[names(m).indexOf('META_RECTANGLE')]!.fs.map((i) => [m.fields[i]!.name, m.fields[i]!.val]);
    expect(rect.slice(2)).toEqual([['Bottom', '60'], ['Right', '90'], ['Top', '10'], ['Left', '10']]);
    expect(field(m, 'Record size')?.val).toBe('4 words (8 byte)');
  });

  test('presets: no placeable header, polygons, a stretched DIB', async () => {
    const plain = await load('wmf/presets/plain.wmf');
    expect(wmfMatch(plain)).toBe(true);
    const p = run(wmf, plain);
    expectCoverage(p, plain.length);
    expect(names(p)[0]).toBe('Header');
    expect(field(p, 'Version')?.val).toBe('0x0100 (Windows 2.0)');
    expect(field(p, 'Pen style')?.val).toBe('0x0001: PS_DASH');

    const shapes = await load('wmf/presets/shapes.wmf');
    const s = run(wmf, shapes);
    expectCoverage(s, shapes.length);
    expect(s.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(s, 'Point count')?.val).toBe('3');
    expect(field(s, 'Points')?.val).toBe('(10, 10) (190, 10) (100, 180)');
    expect(field(s, 'Pen style')?.val).toBe('0x0201: PS_DASH, PS_ENDCAP_FLAT');
    expect(names(s)).toContain('META_ROUNDRECT');

    const dib = await load('wmf/presets/dib.wmf');
    const d = run(wmf, dib);
    expectCoverage(d, dib.length);
    expect(d.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(d, 'Raster operation')?.val).toBe('0x00CC0020 (SRCCOPY)');
    expect(field(d, 'DIB header')?.val).toBe('2 × 2 px, 24 bit');
    expect(field(d, 'DIB pixels')?.n).toBe(16);
  });

  test('a wrong checksum, a short record size and appended bytes', async () => {
    const b = (await load('wmf/sample.wmf')).slice();
    b[20] ^= 1;
    expect(run(wmf, b).fields.find((f) => f.name === 'Checksum')?.bad).toBe('value');
    const z = (await load('wmf/sample.wmf')).slice();
    z[40] = 1; // first record size 1 word: below the 3-word minimum
    const mz = run(wmf, z);
    expectCoverage(mz, z.length);
    expect(field(mz, 'Record size')?.bad).toBe('value');
    const s = await load('wmf/sample.wmf');
    const tail = new Uint8Array(s.length + 5);
    tail.set(s);
    const mt = run(wmf, tail);
    expectCoverage(mt, tail.length);
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('a long record stream is capped and still covered', () => {
    const n = 6000;
    const b = new Uint8Array(18 + n * 8 + 6);
    const v = new DataView(b.buffer);
    [1, 9, 0x300].forEach((x, i) => v.setUint16(i * 2, x, true));
    v.setUint32(6, b.length / 2, true);
    for (let i = 0; i < n; i++) {
      v.setUint32(18 + i * 8, 4, true);
      v.setUint16(22 + i * 8, 0x012d, true);
    }
    v.setUint32(18 + n * 8, 3, true);
    const m = run(wmf, b);
    expectCoverage(m, b.length);
    expect(field(m, 'More records')?.n).toBe((n - 5000) * 8 + 6);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    expect(wmfMatch(new Uint8Array([1, 0, 9, 0, 0, 2, 0, 0]))).toBe(false); // version 0x0200, too short
    expect(wmfMatch(new Uint8Array(40))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'wmf') continue;
      expect(wmfMatch(await load(f.sample))).toBe(false);
    }
  });

  test('Turkish gives the same offsets', async () => {
    for (const s of ['sample.wmf', 'presets/shapes.wmf', 'presets/dib.wmf']) {
      const b = await load('wmf/' + s);
      const en = run(wmf, b);
      const tr = run(wmf, b, 'tr');
      expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
      expect(names(tr)[0]).not.toBe(names(en)[0]);
    }
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const s of ['sample.wmf', 'presets/dib.wmf']) {
      const b = await load('wmf/' + s);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(wmf, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(wmf, c), c.length);
    }
  });
});

test('a file size that counts the placeable header too is accepted only when it is the whole file', () => {
  const make = (words: number, eof = 0) => {
    const b = new Uint8Array(54);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0x9ac6cdd7, true);
    v.setUint16(14, 1440, true);
    let x = 0;
    for (let i = 0; i < 20; i += 2) x ^= v.getUint16(i, true);
    v.setUint16(20, x, true);
    [1, 9, 0x300].forEach((n, i) => v.setUint16(22 + i * 2, n, true));
    v.setUint32(28, words, true);
    v.setUint32(34, 4, true);
    [4, 0, 0x0103, 8, 3, 0, eof].forEach((n, i) => v.setUint16(40 + i * 2, n, true));
    return b;
  };
  const d = (b: Uint8Array) => {
    const m = run(wmf, b);
    expectCoverage(m, b.length);
    return diagnose(m, b, translator('en'));
  };
  expect(d(make(16)).status).toBe('healthy');
  expect([d(make(27)).status, d(make(27)).findings]).toEqual(['healthy', []]);
  expect(field(run(wmf, make(27)), 'File size')?.val).toBe('27 words (54 byte) · counts the 22-byte placeable header too');
  expect(d(make(28)).status).toBe('broken');
  expect(d(make(27, 0x0103)).status).toBe('broken'); // no META_EOF at the end
  const plain = make(27).slice(22); // no placeable header to count
  expect(d(plain).status).toBe('broken');
});
