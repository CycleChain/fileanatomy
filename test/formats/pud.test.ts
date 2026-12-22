import { describe, expect, test } from 'bun:test';
import { pud, pudMatch } from '../../src/formats/pud';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { FORMATS, parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const names = (m: ReturnType<typeof run>) => m.groups.map((g) => g.name);
const vals = (m: ReturnType<typeof run>, name: string) => m.fields.filter((f) => f.name === name).map((f) => f.val);

const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en'));
const section = (name: string, ...data: number[]) => [...new TextEncoder().encode(name), data.length & 255, data.length >> 8, 0, 0, ...data];
/** A 4 × 2 map with the given MTXM length and unit x position. */
const small = (tiles: number, x: number) => Uint8Array.from([
  ...section('TYPE', ...new TextEncoder().encode('WAR2 MAP'), 0, 0, 10, 255, 1, 2, 3, 4),
  ...section('DIM ', 4, 0, 2, 0),
  ...section('MTXM', ...new Array(tiles).fill(0)),
  ...section('UNIT', x, 0, 0, 0, 0, 0, 0, 0),
]);

describe('pud', () => {
  test('sample: 32x32 map, named sections, players, two units', async () => {
    const b = await load('pud/sample.pud');
    expect(pudMatch(b)).toBe(true);
    const m = run(pud, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.short).toBeUndefined();
    expect(names(m)).toEqual(['TYPE', 'VER', 'DESC', 'OWNR', 'ERA', 'DIM', 'SIDE', 'SGLD', 'SLBR', 'SOIL', 'AIPL', 'MTXM', 'SQM', 'OILM', 'REGM', 'UNIT']);
    expect(field(m, 'File type')?.val).toBe('WAR2 MAP');
    expect(field(m, 'Unknown')?.val).toBe('0xFF0A');
    expect(field(m, 'ID tag')?.val).toBe('0x5D4C3B2A');
    expect(field(m, 'Version')?.val).toBe('17 (Warcraft II)');
    expect(field(m, 'Description')?.val).toBe('Synthetic 32x32 test map');
    const own = vals(m, 'Player controller');
    expect(own).toHaveLength(16);
    expect(own.slice(0, 3)).toEqual(['player 1: human', 'player 2: computer', 'player 3: nobody']);
    expect(own[15]).toBe('neutral: nobody');
    expect(vals(m, 'Player race').slice(0, 2)).toEqual(['player 1: human', 'player 2: orc']);
    expect(vals(m, 'Player race')[15]).toBe('neutral: neutral');
    expect(field(m, 'Terrain')?.val).toBe('0 (forest)');
    expect(field(m, 'Map width')?.val).toBe('32 tiles');
    expect(field(m, 'Map height')?.val).toBe('32 tiles');
    expect(field(m, 'Tile map')?.val).toBe('1024 tiles');
    expect(field(m, 'Tile map')?.n).toBe(2048);
    expect(vals(m, 'Section length').slice(0, 3)).toEqual(['16 byte', '2 byte', '32 byte']);
    expect(vals(m, 'Unit position')).toEqual(['(4, 4)', '(26, 26)']);
    expect(vals(m, 'Unit type')).toEqual(['0x5E (human start location)', '0x5C (gold mine)']);
    expect(vals(m, 'Unit owner')).toEqual(['player 1', 'neutral']);
    expect(vals(m, 'Unit value')).toEqual(['0 (passive)', '4 (10000 gold)']);
  });

  test('expansion preset: version 19, ERAX winter, oil patch and an active peon', async () => {
    const b = await load('pud/presets/expansion.pud');
    expect(pudMatch(b)).toBe(true);
    const m = run(pud, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Version')?.val).toBe('19 (Beyond the Dark Portal)');
    expect(names(m)).toContain('ERAX');
    expect(names(m)).not.toContain('OILM');
    expect(field(m, 'Terrain')?.val).toBe('1 (winter)');
    expect(field(m, 'Map width')?.val).toBe('16 tiles');
    expect(vals(m, 'Unit type')).toContain('0x5D (oil patch)');
    expect(vals(m, 'Unit value')).toEqual(['0 (passive)', '0 (passive)', '2 (5000 oil)', '1 (active)']);
  });

  test('ALOW preset: an undecoded section stays one field', async () => {
    const b = await load('pud/presets/allow.pud');
    const m = run(pud, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(names(m)).toContain('ALOW');
    expect(field(m, 'Terrain')?.val).toBe('3 (swamp)');
    expect(m.fields.find((f) => f.name === 'Section data' && f.n === 384)).toBeDefined();
  });

  test('a section past the end is flagged; bytes after the last section are trailing', async () => {
    const s = await load('pud/sample.pud');
    const c = s.subarray(0, s.length - 3);
    const m = run(pud, c);
    expectCoverage(m, c.length);
    expect(m.short).toBeDefined();
    expect(m.fields.find((f) => f.name === 'Section length' && f.bad)).toBeDefined();
    const t = new Uint8Array(s.length + 5);
    t.set(s);
    const mt = run(pud, t);
    expectCoverage(mt, t.length);
    expect(mt.fields.at(-1)?.tail).toBe(true);
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const s = await load('pud/sample.pud');
    const c = s.slice();
    c[12] = 0x33; // WAR3 MAP
    expect(pudMatch(c)).toBe(false);
    expect(pudMatch(s.subarray(0, 15))).toBe(false);
    expect(pudMatch(new TextEncoder().encode('TYPE of WAR2 MAP is text'))).toBe(false);
    for (const f of FORMATS.filter((f) => f.key !== 'pud')) expect(pudMatch(await load(f.sample))).toBe(false);
  });

  test('truncation at every length and mutations keep coverage; Turkish keeps the offsets', async () => {
    const b = await load('pud/sample.pud');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(pud, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(pud, c), c.length);
    const en = run(pud, b);
    const tr = run(pud, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
    expect(tr.fields.find((f) => f.o === 4)?.name).toBe('Bölüm uzunluğu');
  });

  test('a tile map of the wrong size and a unit outside the map are reported', () => {
    expect(verdict(small(16, 3))).toMatchObject({ status: 'healthy', findings: [] });
    expect(verdict(small(2, 3))).toMatchObject({ status: 'suspicious', findings: [{ title: 'Unexpected value: Section length (MTXM)' }] });
    expect(verdict(small(16, 250))).toMatchObject({ status: 'suspicious', findings: [{ why: 'value', title: 'Unexpected value: Unit position (UNIT)' }] });
  });
});
