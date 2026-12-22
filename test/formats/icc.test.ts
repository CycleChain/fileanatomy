import { describe, expect, test } from 'bun:test';
import { icc, iccMatch } from '../../src/formats/icc';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('icc', () => {
  test('sample: v4 header, tag table, shared tone curve, valid profile ID', async () => {
    const b = await load('icc/sample.icc');
    expect(iccMatch(b)).toBe(true);
    const m = run(icc, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Profile size')?.val).toBe('584 byte');
    expect(field(m, 'Version')?.val).toBe('4.4.0');
    expect(field(m, 'Device class')?.val).toBe('mntr (display)');
    expect(field(m, 'Colour space')?.val).toBe('RGB');
    expect(field(m, 'Profile connection space')?.val).toBe('XYZ');
    expect(field(m, 'Creation date')?.val).toBe('2026-01-01 00:00:00');
    expect(field(m, 'Profile signature')?.val).toBe('acsp');
    expect(field(m, 'Rendering intent')?.val).toBe('0 (perceptual)');
    expect(field(m, 'PCS illuminant')?.val).toBe('X 0.9642, Y 1.0000, Z 0.8249');
    expect(field(m, 'Profile ID')?.val).toBe('0880E609B11B5BF0007B918E837FB58C · valid');
    expect(field(m, 'Profile ID')?.k).toBe('chk');
    expect(field(m, 'Tag count')?.val).toBe('10');
    expect(m.fields.filter((f) => f.name === 'Tag signature')).toHaveLength(10);
    expect(field(m, 'Text')?.val).toBe('File Anatomy sRGB sample');
    expect(m.fields.filter((f) => f.name === 'Text').map((f) => f.val)).toEqual(['File Anatomy sRGB sample', 'No copyright. Made for File Anatomy.']);
    expect(field(m, 'Function type')?.val).toBe('3 (sRGB-style: linear segment, then power)');
    expect(m.groups.map((g) => g.name)).toEqual([
      'Header',
      'Tag table',
      'desc · Profile description',
      'cprt · Copyright',
      'wtpt · Media white point',
      'chad · Chromatic adaptation',
      'rXYZ · Red colorant',
      'gXYZ · Green colorant',
      'bXYZ · Blue colorant',
      'rTRC, gTRC, bTRC · Red tone curve (shared)',
    ]);
  });

  test('a v2 profile: desc and text types, gamma curve, padding, no profile ID', async () => {
    const b = await load('icc/presets/gray-v2.icc');
    expect(iccMatch(b)).toBe(true);
    const m = run(icc, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Version')?.val).toBe('2.1.0');
    expect(field(m, 'Colour space')?.val).toBe('GRAY');
    expect(field(m, 'Profile ID')?.val).toBe('not computed (all zero)');
    expect(field(m, 'ASCII description')?.val).toBe('File Anatomy gamma 2.2 grey');
    expect(field(m, 'Text')?.val).toBe('No copyright. Made for File Anatomy.');
    expect(field(m, 'Gamma')?.val).toBe('2.20');
    expect(field(m, 'Padding')).toBeDefined();
  });

  test('a v4 input profile: flags, device attributes, curve tables, two languages', async () => {
    const b = await load('icc/presets/scanner.icc');
    const m = run(icc, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Device class')?.val).toBe('scnr (input)');
    expect(field(m, 'Profile flags')?.bits?.length).toBeGreaterThan(0);
    expect(field(m, 'Rendering intent')?.val).toBe('1 (media-relative colorimetric)');
    expect(m.fields.filter((f) => f.name === 'Curve points')).toHaveLength(3);
    expect(m.fields.filter((f) => f.name === 'Text').map((f) => f.val)).toContain('File Anatomy tarayıcı');
    expect(field(m, 'Signature value')?.val).toBe('scnr');
    expect(field(m, 'Profile ID')?.val).toEndWith('· valid');
  });

  test('a wrong profile ID, a tag past the end and appended bytes', async () => {
    const b = (await load('icc/sample.icc')).slice();
    b[0x50] ^= 1;
    expect(field(run(icc, b), 'Profile ID')?.bad).toBe('value');
    const c = (await load('icc/sample.icc')).slice();
    new DataView(c.buffer).setUint32(0x84 + 4, 0x10000);
    const mc = run(icc, c);
    expectCoverage(mc, c.length);
    expect(mc.fields.find((f) => f.name === 'Tag data offset')?.bad).toBe('eof');
    const s = await load('icc/sample.icc');
    const d = new Uint8Array(s.length + 7);
    d.set(s);
    const md = run(icc, d);
    expectCoverage(md, d.length);
    expect(md.fields.at(-1)?.tail).toBe(true);
    // first tag's data moved into the appended bytes: past the profile size, inside the file
    new DataView(d.buffer).setUint32(0x84 + 4, s.length);
    new DataView(d.buffer).setUint32(0x84 + 8, 4);
    expect(run(icc, d).fields.find((f) => f.name === 'Tag data offset')?.bad).toBe('value');
    // second tag's data starting inside the first's: a partial overlap, not a shared tag
    const e = s.slice();
    const v = new DataView(e.buffer);
    v.setUint32(0x84 + 16, v.getUint32(0x84 + 4) + 8);
    const me = run(icc, e);
    expectCoverage(me, e.length);
    expect(me.fields.filter((f) => f.name === 'Tag data offset')[1]?.bad).toBe('value');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('icc/sample.icc');
    const noSig = b.slice();
    noSig[36] = 0;
    expect(iccMatch(noSig)).toBe(false);
    expect(iccMatch(b.subarray(0, 100))).toBe(false);
    const tiny = b.slice();
    new DataView(tiny.buffer).setUint32(0, 64);
    expect(iccMatch(tiny)).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'icc') continue;
      expect(iccMatch(await load(f.sample))).toBe(false);
    }
  });

  test('Turkish run has the same offsets', async () => {
    const b = await load('icc/sample.icc');
    const en = run(icc, b);
    const tr = run(icc, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]?.name).toBe('Başlık');
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['icc/sample.icc', 'icc/presets/gray-v2.icc', 'icc/presets/scanner.icc']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(icc, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(icc, c), c.length);
    }
  });

  /** A version 2 profile of the given tags: signature, offset, size, data bytes at that offset. */
  const make = (size: number, tags: [string, number, number, string][]) => {
    const b = new Uint8Array(size);
    const v = new DataView(b.buffer);
    const put = (o: number, s: string) => b.set(Uint8Array.from(s, (c) => c.charCodeAt(0)), o);
    v.setUint32(0, size);
    b[8] = 2;
    put(36, 'acsp');
    v.setUint32(128, tags.length);
    for (const [i, [sig, o, n, data]] of tags.entries()) {
      put(132 + i * 12, sig);
      v.setUint32(136 + i * 12, o);
      v.setUint32(140 + i * 12, n);
      put(o, data);
    }
    return b;
  };

  test('a tag that lies inside another gets its own fields, and no covered byte is called unreferenced', () => {
    const b = make(0x100, [['desc', 0x9c, 95, 'desc\0\0\0\0\0\0\0\x05uCMY\0'], ['cprt', 0xb8, 12, 'text\0\0\0\0CC0\0']]);
    b.fill(7, 0xfb);
    const m = run(icc, b);
    expectCoverage(m, b.length);
    expect(m.fields.find((f) => f.o === 0xb8)).toMatchObject({ name: 'Type signature', val: 'text (textType)' });
    expect(field(m, 'Text')?.val).toBe('CC0');
    expect(m.fields.find((f) => f.o === 0xc4)).toMatchObject({ name: 'Tag data', n: 0xfb - 0xc4 });
    expect(m.fields.filter((f) => f.name === 'Unreferenced bytes').map((f) => [f.o, f.n])).toEqual([[0xfb, 5]]);
  });

  test('bytes left after a decoded type are not called an undecoded type', () => {
    const last = (data: string) => run(icc, make(0xa0, [['kTRC', 0x90, 16, data]])).fields.at(-1)!;
    expect(last('curv\0\0\0\0\0\0\0\x01\x01\0\0\0')).toMatchObject({ o: 0x9e, n: 2, name: 'Unused bytes' });
    expect(last('ncl2\0\0\0\0\0\0\0\x01\x01\0\0\0').desc).toContain('not decoded');
  });
});
