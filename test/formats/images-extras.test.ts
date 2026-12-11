import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Field, Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { loadPresets } from '../../src/site/presets';
import { partValue } from '../../src/view/bits';
import { expectCoverage, load } from '../helpers';

const KEYS = ['png', 'jpeg', 'gif', 'bmp', 'avif', 'ico', 'svg', 'tga', 'dds'];
const fmtName = (key: string) => FORMATS.find((f) => f.key === key)!.name;
const problems = (m: Model, b: Uint8Array) => diagnose(m, b, translator('en')).findings.filter((x) => x.level !== 'info');

/** Value of the named bit part of a field, read the way the bits panel reads it. */
const part = (b: Uint8Array, f: Field, name: string) => {
  const bit = f.bits?.find((x) => x.name === name);
  if (!bit) throw new Error(`${f.name} has no bit ${name}`);
  return partValue(b.subarray(f.o, f.o + f.n), f.le ?? true, bit);
};
const find = (m: Model, name: string, group?: string) => m.fields.find((f) => f.name === name && (!group || m.groups[f.gi]!.name.startsWith(group)))!;

describe('image presets', () => {
  for (const key of KEYS)
    test(`every ${key} preset parses whole and healthy`, async () => {
      const list = await loadPresets(key);
      expect(list.length).toBeGreaterThanOrEqual(3);
      expect(list[0]!.id).toBe('sample');
      for (const p of list) {
        const b = await load(`${key}/${p.file}`);
        const m = parse(b, 'en');
        expect([p.id, m.fmt, m.err]).toEqual([p.id, fmtName(key), '']);
        expectCoverage(m, b.length);
        expect(problems(m, b)).toEqual([]);
        if (p.id === 'sample') continue; // the JPEG sample keeps one byte of Exif padding unmapped
        expect(m.fields.filter((f) => f.k === 'gap' || f.bad).map((f) => [p.id, f.name])).toEqual([]);
        expect(b.length).toBeLessThan(4096);
      }
    });
});

describe('image truncation', () => {
  const files = [...KEYS.map((k) => FORMATS.find((f) => f.key === k)!.sample), 'webp/sample.webp', 'webp/presets/animated.webp', 'jpeg/presets/progressive.jpg', 'gif/presets/animated.gif', 'tga/presets/rle.tga', 'dds/presets/dx10-cube.dds', 'avif/presets/alpha.avif', 'svg/presets/doctype.svg', 'bmp/presets/rle8.bmp'];
  for (const file of files)
    test(`${file} cut at 30/60/90% is broken, whole is healthy`, async () => {
      const b = await load(file);
      expect(problems(parse(b, 'en'), b)).toEqual([]);
      for (const k of [0.3, 0.6, 0.9]) {
        const c = b.subarray(0, Math.floor(b.length * k));
        const m = parse(c, 'en');
        // a headerless TGA or a prolog-only SVG cut early is not recognised at all, which is not a false healthy
        if (m.raw) continue;
        expect([k, diagnose(m, c, translator('en')).status]).toEqual([k, 'broken']);
      }
    });
});

describe('image bit fields', () => {
  test('PNG colour type and chunk type letters', async () => {
    const b = await load('png/presets/rgba.png');
    const m = parse(b, 'en');
    const ct = find(m, 'Colour type');
    expect([part(b, ct, 'Palette'), part(b, ct, 'Colour'), part(b, ct, 'Alpha channel')]).toEqual([0, 1, 1]);
    const ihdr = find(m, 'Chunk type', 'IHDR');
    expect(part(b, ihdr, 'Ancillary')).toBe(0);
    const s = await load('png/sample.png');
    const text = find(parse(s, 'en'), 'Chunk type', 'tEXt');
    expect([part(s, text, 'Ancillary'), part(s, text, 'Private'), part(s, text, 'Safe to copy')]).toEqual([1, 0, 1]);
  });

  test('JPEG table, component and scan nibbles', async () => {
    const b = await load('jpeg/presets/progressive.jpg');
    const m = parse(b, 'en');
    expect(part(b, find(m, 'Precision / table id'), 'Pq')).toBe(0);
    expect(m.fields.filter((f) => f.name === 'Class / table id').map((f) => part(b, f, 'Tc'))).toContain(1);
    const c = find(m, 'Component 1', 'SOF2');
    expect([part(b, c, 'H'), part(b, c, 'V')]).toEqual([2, 2]);
    expect(m.fields.filter((f) => f.name === 'Successive approximation').some((f) => part(b, f, 'Al') > 0)).toBe(true);
    const y = await load('jpeg/presets/yuv444.jpg');
    const c444 = find(parse(y, 'en'), 'Component 2', 'SOF0');
    expect([part(y, c444, 'H'), part(y, c444, 'V')]).toEqual([1, 1]);
  });

  test('GIF packed flags', async () => {
    const b = await load('gif/presets/interlaced.gif');
    const m = parse(b, 'en');
    const lsd = find(m, 'Packed flags', 'Logical screen');
    expect([part(b, lsd, 'Global colour table'), part(b, lsd, 'Table size')]).toEqual([1, 1]);
    expect(part(b, find(m, 'Packed flags', 'Image #1'), 'Interlaced')).toBe(1);
    const a = await load('gif/presets/animated.gif');
    expect(part(a, find(parse(a, 'en'), 'Packed flags', 'Graphic control'), 'Disposal method')).toBe(2);
    const tr = await load('gif/presets/transparent.gif');
    expect(part(tr, find(parse(tr, 'en'), 'Packed flags', 'Graphic control'), 'Transparent colour')).toBe(1);
  });

  test('TGA image descriptor', async () => {
    const b = await load('tga/presets/alpha.tga');
    const d = find(parse(b, 'en'), 'Image descriptor');
    expect([part(b, d, 'Alpha bits'), part(b, d, 'Top to bottom'), part(b, d, 'Right to left')]).toEqual([8, 1, 0]);
  });

  test('DDS flags, caps and DX10 misc flags', async () => {
    const b = await load('dds/presets/dx10-cube.dds');
    const m = parse(b, 'en');
    expect(part(b, find(m, 'Pixel format flags'), 'FOURCC')).toBe(1);
    expect(part(b, find(m, 'Caps 2'), 'CUBEMAP')).toBe(1);
    expect(part(b, find(m, 'Caps 2'), '-Z')).toBe(1);
    expect(part(b, find(m, 'Misc flags'), 'TEXTURECUBE')).toBe(1);
    expect(part(b, find(m, 'Misc flags 2'), 'Alpha mode')).toBe(1);
    const s = await load('dds/sample.dds');
    const sm = parse(s, 'en');
    expect([part(s, find(sm, 'Flags'), 'MIPMAPCOUNT'), part(s, find(sm, 'Caps'), 'MIPMAP')]).toEqual([1, 1]);
  });

  test('AVIF av1C and iloc bits', async () => {
    const mono = await load('avif/presets/mono.avif');
    const m = parse(mono, 'en');
    const c = find(m, 'Tier, depth, chroma');
    expect([part(mono, c, 'monochrome'), part(mono, c, 'chroma_subsampling_x'), part(mono, c, 'high_bitdepth')]).toEqual([1, 1, 0]);
    expect(part(mono, find(m, 'Marker and version'), 'marker')).toBe(1);
    const d10 = await load('avif/presets/depth10.avif');
    const dm = parse(d10, 'en');
    expect(part(d10, find(dm, 'Tier, depth, chroma'), 'high_bitdepth')).toBe(1);
    expect(part(d10, find(dm, 'Profile and level'), 'seq_profile')).toBe(1);
    expect(part(d10, find(dm, 'Field sizes'), 'length_size')).toBeGreaterThan(0);
  });
});
