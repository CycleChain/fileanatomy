import { describe, expect, test } from 'bun:test';
import { wad, wadMatch } from '../../src/formats/wad';
import { FORMATS } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);
const vals = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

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
    expect(set(4, 7)).toBe(false); // directory runs past the end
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
});
