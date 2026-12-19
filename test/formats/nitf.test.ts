import { describe, expect, test } from 'bun:test';
import { nitf, nitfMatch } from '../../src/formats/nitf';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('nitf', () => {
  test('sample: file header, security, segment table, one 8-bit image', async () => {
    const b = await load('nitf/sample.ntf');
    expect(nitfMatch(b)).toBe(true);
    const m = run(nitf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.groups.map((g) => g.name)).toEqual(['File header', 'File security', 'Originator', 'Segment table', 'Image subheader 1', 'Image data 1']);
    expect(field(m, 'File profile name')?.val).toBe('NITF');
    expect(field(m, 'File version')?.val).toBe('02.10');
    expect(field(m, 'Complexity level')?.val).toBe('03 (up to 2048 × 2048 px, under 50 MB)');
    expect(field(m, 'Standard type')?.val).toBe('BF01');
    expect(field(m, 'File date and time')?.val).toBe('2026-01-01 00:00:00');
    expect(field(m, 'File title')?.val).toBe('File Anatomy NITF sample');
    expect(field(m, 'Security classification')?.val).toBe('U (unclassified)');
    expect(field(m, 'File length')?.val).toBe('907 byte');
    expect(field(m, 'Header length')?.val).toBe('404 byte');
    expect(field(m, 'Image segments')?.val).toBe('1');
    expect(field(m, 'Image subheader length')?.val).toBe('439 byte');
    expect(field(m, 'Image length')?.val).toBe('64 byte');
    expect(field(m, 'Image identifier 1')?.val).toBe('SAMPLE001');
    expect(field(m, 'Rows')?.val).toBe('8 px');
    expect(field(m, 'Columns')?.val).toBe('8 px');
    expect(field(m, 'Image representation')?.val).toBe('MONO');
    expect(field(m, 'Compression')?.val).toBe('NC (not compressed)');
    expect(field(m, 'Image mode')?.val).toBe('B (band interleaved by block)');
    expect(field(m, 'Bits per pixel')?.val).toBe('8 bit');
    const px = field(m, 'Image data');
    expect([px?.o, px?.n, px?.val]).toEqual([843, 64, '8 × 8 px × 1 band × 8 bit']);
  });

  test('presets: RGB pixel interleaved, a text segment, NSIF with geolocation, comment and DES', async () => {
    const rgb = await load('nitf/presets/rgb.ntf');
    const a = run(nitf, rgb);
    expectCoverage(a, rgb.length);
    expect(field(a, 'Bands')?.val).toBe('3');
    expect(a.fields.filter((f) => f.name === 'Band representation').map((f) => f.val)).toEqual(['R', 'G', 'B']);
    expect(field(a, 'Image mode')?.val).toBe('P (pixel interleaved)');
    expect(field(a, 'Image data')?.val).toBe('4 × 4 px × 3 band × 8 bit');

    const tx = await load('nitf/presets/text.ntf');
    const b = run(nitf, tx);
    expectCoverage(b, tx.length);
    expect(b.groups.map((g) => g.name).slice(-2)).toEqual(['Text subheader 1', 'Text 1']);
    expect(field(b, 'Text format')?.val).toBe('STA (standard ASCII)');
    expect(field(b, 'Text')?.val).toBe('Synthetic text segment for File Anatomy.');

    const ns = await load('nitf/presets/nsif.nsf');
    expect(nitfMatch(ns)).toBe(true);
    const c = run(nitf, ns);
    expectCoverage(c, ns.length);
    expect(c.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(c, 'File profile name')?.val).toBe('NSIF');
    expect(field(c, 'Image coordinate system')?.val).toBe('G (geographic)');
    expect(field(c, 'Image geolocation')?.n).toBe(60);
    expect(field(c, 'Image comment 1')?.val).toBe('Synthetic image comment.');
    expect(field(c, 'DES identifier')?.val).toBe('TEST_DES');
    expect(field(c, 'DES data')?.val).toBe('22 byte');
  });

  test('bytes past the file length are trailing data', async () => {
    const s = await load('nitf/sample.ntf');
    const b = new Uint8Array(s.length + 5);
    b.set(s);
    const m = run(nitf, b);
    expectCoverage(m, b.length);
    const last = m.fields.at(-1)!;
    expect([last.name, last.o, last.tail]).toEqual(['Trailing data', s.length, true]);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('nitf/sample.ntf');
    const v2 = s.slice();
    v2.set(new TextEncoder().encode('NITF02.00'));
    expect(nitfMatch(v2)).toBe(false);
    const st = s.slice();
    st.set(new TextEncoder().encode('XX01'), 11);
    expect(nitfMatch(st)).toBe(false);
    expect(nitfMatch(new TextEncoder().encode('NITF is a format'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'nitf') expect(nitfMatch(await load(f.sample))).toBe(false);
  });

  test('a Turkish run gives the same offsets', async () => {
    const b = await load('nitf/sample.ntf');
    const en = run(nitf, b);
    const tr = run(nitf, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]!.name).toBe('Dosya başlığı');
    expect(field(tr, 'Satırlar')?.val).toBe('8 px');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['nitf/sample.ntf', 'nitf/presets/nsif.nsf']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(nitf, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(nitf, c), c.length);
    }
  });
});

describe('nitf hostile counts', () => {
  test('a non-digit count is marked wrong; a segment table past the end is short', async () => {
    const s = await load('nitf/sample.ntf');
    const bad = s.slice();
    bad.set(new TextEncoder().encode('0 1'), 360); // NUMI
    const m = run(nitf, bad);
    expectCoverage(m, bad.length);
    expect(field(m, 'Image segments')?.bad).toBe('value');
    const huge = s.slice();
    huge.set(new TextEncoder().encode('999'), 360);
    const h = run(nitf, huge);
    expectCoverage(h, huge.length);
    expect(h.short).toBe(huge.length);
  });
});
