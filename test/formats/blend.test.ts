import { describe, expect, test } from 'bun:test';
import { blend, blendMatch } from '../../src/formats/blend';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));

describe('blend', () => {
  test('sample: header, blocks named by SDNA and ID name, DNA1, ENDB', async () => {
    const b = await load('blend/sample.blend');
    expect(blendMatch(b)).toBe(true);
    const m = run(blend, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Blender version')?.val).toBe('0502 · 5.2');
    expect(field(m, 'Header size')?.desc).toContain('Blender 5.0 and later');
    expect(field(run(blend, b, 'tr'), 'Başlık boyutu')?.desc).toContain('Blender 5.0 ve sonrası');
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'GLOB', 'OB · FileAnatomy', 'ME · Cube', 'MA · Orange', 'DNA1', 'ENDB']);
    expect(m.fields.some((f) => f.val === 'Mesh · MECube')).toBe(true);
    expect(m.fields.some((f) => /^\d+ structs$/.test(f.val))).toBe(true);
  });

  test('matcher: old 12-byte header too, nothing else', async () => {
    expect(blendMatch(new TextEncoder().encode('BLENDER-v300REND'))).toBe(true);
    expect(blendMatch(new TextEncoder().encode('BLENDER is a word'))).toBe(false);
    for (const f of FORMATS) if (f.key !== 'blend') expect(blendMatch(await load(f.sample))).toBe(false);
  });

  test('truncation and mutations keep coverage', async () => {
    const b = await load('blend/sample.blend');
    for (let n = 0; n <= b.length; n += 997) expectCoverage(run(blend, b.subarray(0, n)), n);
    for (const c of mutations(b, 200)) expectCoverage(run(blend, c), c.length);
  });

  test('the old address keeps all 64 bits', () => {
    const block = (code: string) => {
      const h = new Uint8Array(32);
      h.set(new TextEncoder().encode(code));
      h.set([0x00, 0xf2, 0x86, 0x7f, 0xcd, 0x2b, 0xac, 0x58], 8);
      return h;
    };
    const b = new Uint8Array([...new TextEncoder().encode('BLENDER17-01v0502'), ...block('DATA'), ...block('ENDB')]);
    expect(field(run(blend, b), 'Old address')?.val).toBe('0x58AC2BCD7F86F200');
    const old = new Uint8Array([...new TextEncoder().encode('BLENDER-v300ENDB'), 0, 0, 0, 0, ...block('').subarray(8, 16), 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(field(run(blend, old), 'Old address')?.val).toBe('0x58AC2BCD7F86F200');
  });

  test('SDNA index 0 marks raw data, not the first struct of the catalogue', () => {
    const e = new TextEncoder();
    const u32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, n >>> 24];
    const block = (code: string, sdna: number, count: number, data: number[]) => [...e.encode(code), ...u32(data.length), 0, 0, 0, 0, ...u32(sdna), ...u32(count), ...data];
    const pad = (a: number[]) => [...a, ...new Array(-a.length & 3).fill(0)];
    const dna = [
      ...e.encode('SDNANAME'), ...u32(2), ...pad([...e.encode('*next\0*prev\0')]),
      ...e.encode('TYPE'), ...u32(2), ...pad([...e.encode('Link\0Item\0')]),
      ...e.encode('TLEN'), 8, 0, 8, 0,
      ...e.encode('STRC'), ...u32(2), 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 0, 0,
    ];
    const b = Uint8Array.from([...e.encode('BLENDER_v279'), ...block('DATA', 0, 1, new Array(20).fill(1)), ...block('DATA', 1, 1, new Array(8).fill(2)), ...block('DNA1', 0, 1, dna), ...block('ENDB', 0, 0, [])]);
    const m = run(blend, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.name === 'SDNA index').map((f) => f.val)).toEqual(['0', '1 · Item', '0', '0']);
    expect(m.fields.filter((f) => f.name === 'Block data').map((f) => f.val)).toEqual(['20 byte', 'Item', '2 structs']);
    expect(verdict(b).status).toBe('healthy');
  });
});
