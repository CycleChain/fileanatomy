import { describe, expect, test } from 'bun:test';
import { wad, wadMatch } from '../../src/formats/wad';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);
const vals = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
/** A PWAD of the given lumps with its directory at the end; `off` replaces a lump's offset. */
const pwad = (lumps: { name: string; data: Uint8Array | number[]; off?: number }[]) => {
  const dir = 12 + lumps.reduce((n, l) => n + l.data.length, 0);
  const b = new Uint8Array(dir + 16 * lumps.length);
  const d = new DataView(b.buffer);
  const e = new TextEncoder();
  b.set(e.encode('PWAD'));
  d.setUint32(4, lumps.length, true);
  d.setUint32(8, dir, true);
  let p = 12;
  lumps.forEach((l, i) => {
    b.set(l.data, p);
    d.setUint32(dir + 16 * i, l.off ?? p, true);
    d.setUint32(dir + 16 * i + 4, l.data.length, true);
    b.set(e.encode(l.name), dir + 16 * i + 8);
    p += l.data.length;
  });
  return b;
};

describe('wad', () => {
  test('sample: PWAD header, one-sector MAP01 lumps, directory with a marker', async () => {
    const b = await load('wad/sample.wad');
    expect(wadMatch(b)).toBe(true);
    const m = run(wad, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(field(m, 'Identification')?.val).toBe('PWAD (patch WAD)');
    expect(field(m, 'Lump count')?.val).toBe('6 lumps');
    expect(field(m, 'Directory offset')?.val).toBe('0xFA');
    expect(names(m)).toEqual(['Header', 'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS', 'Directory']);
    expect(vals(m, 'Lump name')).toEqual(['MAP01 (marker)', 'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS']);
    expect(vals(m, 'Lump size')).toEqual(['0 byte', '20 byte', '56 byte', '120 byte', '16 byte', '26 byte']);
    expect(vals(m, 'Thing position')).toEqual(['(64, 64)', '(192, 192)']);
    expect(vals(m, 'Thing angle')).toEqual(['90°', '180°']);
    expect(vals(m, 'Thing type')).toEqual(['1 (player 1 start)', '2014']);
    expect(field(m, 'Thing flags')?.val).toBe('0x7: skill 1-2, skill 3, skill 4-5');
    expect(field(m, 'Thing flags')?.bits).toBeDefined();
    expect(vals(m, 'Vertex')).toEqual(['(0, 0)', '(0, 256)', '(256, 256)', '(256, 0)']);
    expect(field(m, 'Linedef vertices')?.val).toBe('0 to 1');
    expect(field(m, 'Linedef flags')?.val).toBe('0x1: impassable');
    expect(field(m, 'Sidedefs')?.val).toBe('right 0, left none');
    expect(field(m, 'Middle texture')?.val).toBe('WALL01');
    expect(field(m, 'Upper texture')?.val).toBe('- (none)');
    expect(field(m, 'Floor flat')?.val).toBe('FLOOR01');
    expect(field(m, 'Ceiling height')?.val).toBe('128 units');
    expect(field(m, 'Light level')?.val).toBe('160');
    expect(field(m, 'Lump offset')?.o).toBe(0xfa);
  });

  test('IWAD preset: PLAYPAL first colour and the rest of the palette', async () => {
    const b = await load('wad/presets/iwad-playpal.wad');
    expect(wadMatch(b)).toBe(true);
    const m = run(wad, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Identification')?.val).toBe('IWAD (internal WAD)');
    expect(names(m)).toEqual(['Header', 'PLAYPAL', 'Directory']);
    expect(field(m, 'First colour')?.val).toBe('#204060 (32, 64, 96)');
    expect(field(m, 'Palette data')?.n).toBe(765);
  });

  test('directory before the lumps maps the same lumps', async () => {
    const b = await load('wad/presets/dir-first.wad');
    expect(wadMatch(b)).toBe(true);
    const m = run(wad, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Directory offset')?.val).toBe('0xC');
    expect(names(m)).toEqual(['Header', 'Directory', 'THINGS', 'LINEDEFS', 'SIDEDEFS', 'VERTEXES', 'SECTORS']);
    expect(vals(m, 'Vertex')).toHaveLength(4);
  });

  test('sprite namespace preset: S_START and S_END markers around one lump', async () => {
    const b = await load('wad/presets/sprites.wad');
    expect(wadMatch(b)).toBe(true);
    const m = run(wad, b);
    expectCoverage(m, b.length);
    expect(vals(m, 'Lump name')).toEqual(['S_START (marker)', 'TESTA0', 'S_END (marker)']);
    expect(field(m, 'Lump data')?.n).toBe(16);
  });

  test('a lump past the end is flagged, appended bytes are trailing, holes are unreferenced', async () => {
    const s = await load('wad/sample.wad');
    const c = s.slice();
    new DataView(c.buffer).setUint32(0xfa + 16 * 5 + 4, 4000, true); // SECTORS size
    const m = run(wad, c);
    expectCoverage(m, c.length);
    expect(m.fields.find((f) => f.name === 'Lump size' && f.bad)).toBeDefined();
    const t = new Uint8Array(s.length + 7);
    t.set(s);
    const mt = run(wad, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.tail).toBe(true);
    const h = s.slice();
    new DataView(h.buffer).setUint32(0xfa + 16 * 1, 0, true); // THINGS points at the header
    const mh = run(wad, h);
    expectCoverage(mh, h.length);
    expect(mh.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(mh, 'Unreferenced bytes')?.n).toBe(20);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('wad/sample.wad');
    const set = (o: number, v: number) => {
      const c = s.slice();
      new DataView(c.buffer).setUint32(o, v, true);
      return wadMatch(c);
    };
    expect(set(0, 0x44415758)).toBe(false); // XWAD
    expect(set(4, 7)).toBe(true); // directory runs past the end: a cut WAD
    expect(set(4, 0x01000000)).toBe(false); // a big-endian count
    expect(set(8, 0x20202020)).toBe(false); // text
    expect(set(8, 4)).toBe(false); // directory inside the header
    expect(wadMatch(s.subarray(0, 11))).toBe(false);
    expect(wadMatch(new TextEncoder().encode('PWAD is a text line, not a header'))).toBe(false);
    for (const f of FORMATS) {
      if (f.key === 'wad') continue;
      expect(wadMatch(await load(f.sample))).toBe(false);
    }
  });

  test('truncation at every length and mutations keep coverage; Turkish keeps the offsets', async () => {
    const b = await load('wad/sample.wad');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(wad, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(wad, c), c.length);
    const en = run(wad, b);
    const tr = run(wad, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.groups[0]?.name).toBe('Başlık');
    expect(tr.fields.find((f) => f.o === 4)?.name).toBe('Lump sayısı');
  });

  test('the directory is mapped whole even when the map records alone would fill the field cap', () => {
    const maps = Array.from({ length: 16 }, () => [{ name: 'THINGS', data: new Uint8Array(20_000) }, { name: 'LINEDEFS', data: new Uint8Array(28_000) }, { name: 'SIDEDEFS', data: new Uint8Array(60_000) }]).flat();
    const b = pwad(maps);
    const m = parse(b);
    expectCoverage(m, b.length);
    expect(m.full).toBeFalsy();
    expect(vals(m, 'Lump name')).toHaveLength(48);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.fields.length).toBeLessThan(101_000);
    expect(verdict(b).status).toBe('healthy');
  });

  test('a WAD cut anywhere after its header is recognised and broken', () => {
    const b = pwad([{ name: 'DATA', data: new Uint8Array(100).fill(7) }]);
    expect(verdict(b).status).toBe('healthy');
    for (let n = 12; n < b.length; n++) {
      const c = b.subarray(0, n);
      expect([n, parse(c).fmt, verdict(c).status, verdict(c).summary]).toEqual([n, 'Doom WAD', 'broken', 'The file looks truncated: it ends before its structure does.']);
      expectCoverage(run(wad, c), n);
      expect(run(wad, c).fields.some((f) => f.tail)).toBe(false);
    }
  });

  test('a lump inside the header and a linedef with a missing vertex are reported', () => {
    expect(verdict(pwad([{ name: 'THINGS', data: new Array(10).fill(0), off: 4 }]))).toMatchObject({ status: 'suspicious', findings: [{ title: 'Unexpected value: Lump offset (Directory)' }] });
    const map = (end: number) => pwad([{ name: 'MAP01', data: [] }, { name: 'LINEDEFS', data: [0, 0, end, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 0xff, 0xff] }, { name: 'VERTEXES', data: new Array(8).fill(0) }]);
    expect(verdict(map(1)).status).toBe('healthy');
    expect(verdict(map(9))).toMatchObject({ status: 'broken', findings: [{ why: 'value', title: 'Unexpected value: Linedef vertices (LINEDEFS)' }] });
  });
});
