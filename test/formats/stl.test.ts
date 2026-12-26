import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { stl, stlMatch } from '../../src/formats/stl';
import { faq } from '../../src/formats/faq/stl';
import { KINDS } from '../../src/formats/kinds';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.stl', ...['ascii', 'magics', 'viscam', 'cut'].map((f) => `presets/${f}.stl`)].map((f) => 'stl/' + f);
const state = (b: Uint8Array) => diagnose(run(stl, b), b, translator('en')).status;
const val = (b: Uint8Array, name: string) => field(run(stl, b), name)?.val;
const steps = (b: Uint8Array, lang: 'en' | 'tr') => { const B = builder(translator(lang)); stl(b, B); return B.done(b).tour ?? []; };
const u8 = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));
const join = (...a: Uint8Array[]) => new Uint8Array(Buffer.concat(a));
/** The sample with float `i` (0-11) of triangle `k` replaced. */
const patch = (b: Uint8Array, k: number, i: number, x: number) => { const c = b.slice(); new DataView(c.buffer).setFloat32(84 + 50 * k + 4 * i, x, true); return c; };
const count = (b: Uint8Array, n: number) => { const c = b.slice(); new DataView(c.buffer).setUint32(80, n, true); return c; };
/** A binary file of the sample's triangles, `n` in all. */
async function many(n: number) {
  const s = await load('stl/sample.stl');
  const b = new Uint8Array(84 + 50 * n);
  b.set(s.subarray(0, 80));
  for (let i = 0; i < n; i++) b.set(s.subarray(84 + 50 * (i % 8), 134 + 50 * (i % 8)), 84 + 50 * i);
  return count(b, n);
}

describe('stl', () => {
  test('sample: header, count, triangles, bounding box', async () => {
    const b = await load('stl/sample.stl');
    const m = run(stl, b);
    expect(b.length).toBe(484);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Triangles · 8 · 30 × 20 × 15']);
    expect(val(b, 'Header')).toBe('Wedge 30 x 20 x 15, made for File Anatomy');
    expect(val(b, 'Triangle count')).toBe('8 · matches the file size');
    expect(field(m, 'Triangle count')!.desc).toContain('from (10, 10, 10) to (40, 30, 25)');
    expect(val(b, 'Triangle 8 · normal')).toBe('0.447214, 0, 0.894427 · matches the vertices');
    expect(val(b, 'Triangle 8 · vertex 2')).toBe('10, 30, 25');
    expect(field(m, 'Triangle 8 · attribute')).toMatchObject({ o: 482, n: 2, val: '0' });
    expect(run(stl, b, 'tr').groups[1]!.name).toBe('Üçgenler · 8 · 30 × 20 × 15');
  });

  test('presets: recognised, covered, the same in both languages; only the cut one is broken', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(stlMatch(b), f).toBe(true);
      const en = run(stl, b);
      const tr = run(stl, b, 'tr');
      expectCoverage(en, b.length);
      expect(tr.fields.map((x) => [x.o, x.n, x.bad])).toEqual(en.fields.map((x) => [x.o, x.n, x.bad]));
      expect(steps(b, 'tr').map((x) => [x.o, x.n])).toEqual(steps(b, 'en').map((x) => [x.o, x.n]));
      expect(steps(b, 'en').length).toBeGreaterThan(3);
      expect(state(b), f).toBe(f.endsWith('cut.stl') ? 'broken' : 'healthy');
    }
    expect(val(await load('stl/presets/cut.stl'), 'Triangle count')).toBe('8 · the file holds only 4');
  });

  test('the sample follows the rules of the format: closed, positive, every edge used once in each direction', async () => {
    const b = await load('stl/sample.stl');
    const v = new DataView(b.buffer);
    const edges = new Set<string>();
    for (let i = 0; i < 8; i++) {
      const p = [1, 2, 3].map((k) => [0, 4, 8].map((x) => v.getFloat32(84 + 50 * i + 12 * k + x, true)));
      expect(p.flat().every((x) => x > 0)).toBe(true);
      for (let k = 0; k < 3; k++) edges.add(`${p[k]} > ${p[(k + 1) % 3]}`);
    }
    expect(edges.size).toBe(24);
    for (const e of edges) expect(edges.has(e.split(' > ').reverse().join(' > '))).toBe(true);
  });

  test('colours: Magics and VisCAM place red and blue the other way round', async () => {
    const m = await load('stl/presets/magics.stl');
    expect(val(m, 'Object colour')).toBe('#c8c8c8 · alpha 255');
    expect(val(m, 'Material')).toContain('#282828');
    expect(val(m, 'Triangle 1 · attribute')).toBe('0x8000 · the object colour');
    expect(val(m, 'Triangle 8 · attribute')).toBe('0x21F · #ff8400');
    const c = await load('stl/presets/viscam.stl');
    expect(val(c, 'Triangle 8 · attribute')).toBe('0xFE00 · #ff8400');
    expect(val(c, 'Header')).toBe('solid wedge');
    const odd = (await load('stl/sample.stl')).slice();
    odd[132] = 7;
    expect(val(odd, 'Triangle 1 · attribute')).toBe('0x7 · not zero, and not marked as a colour');
  });

  test('ASCII: names, vertices, several solids, CR line ends, one line, upper case', async () => {
    const b = await load('stl/presets/ascii.stl');
    const s = Buffer.from(b).toString('latin1');
    const m = run(stl, b);
    expect(m.groups.map((g) => g.name)).toEqual(['solid · wedge']);
    expect(field(m, 'Facet 8 · end')?.val).toBe('normal matches the vertices');
    expect(steps(b, 'en').some((x) => x.say.includes('30 × 20 × 15'))).toBe(true);
    const two = u8(s + s.replaceAll('wedge', 'second'));
    expect(run(stl, two).groups.map((g) => g.name)).toEqual(['solid · wedge', 'solid · second']);
    expect(steps(two, 'en').at(-1)!.say).toContain('2 solids');
    for (const x of [s.replaceAll('\n', '\r'), s.replaceAll('\n', '\r\n'), s.replaceAll(/\s+/g, ' '), s.toUpperCase(), '\xef\xbb\xbf' + s]) {
      const c = u8(x);
      expect(stlMatch(c)).toBe(true);
      expect(state(c), x.slice(0, 30)).toBe('healthy');
      expectCoverage(run(stl, c), c.length);
      expect(run(stl, c).fields.filter((f) => /^Facet 8 · vertex/.test(f.name))).toHaveLength(3);
    }
  });

  test('ASCII damage: a cut, a missing vertex, unusable numbers, other text, trailing data', async () => {
    const s = Buffer.from(await load('stl/presets/ascii.stl')).toString('latin1');
    expect(state(u8(s.slice(0, 500)))).toBe('broken');
    expect(val(u8(s.replace('      vertex 40 30 10\n', '')), 'Facet 1 · end')).toBe('2 vertices, a triangle needs 3');
    for (const bad of ['nan', '1.#IND', '1e999', '']) {
      const c = u8(s.replace('vertex 40 30 10', `vertex 40 30 ${bad}`));
      expect(val(c, 'Facet 1 · vertex 3')).toBe('40, 30, not a usable number');
      expect(state(c)).toBe('suspicious');
    }
    expect(field(run(stl, u8(s.replace('endloop', 'colour red'))), 'Unknown statement')).toMatchObject({ val: 'colour red', bad: 'warn' });
    const t = u8(s + 'more bytes');
    expect(field(run(stl, t), 'Trailing data')).toMatchObject({ n: 10, tail: true });
    expect(state(t)).toBe('suspicious');
  });

  test('ASCII: “outer” without “loop” is not a statement', async () => {
    const s = Buffer.from(await load('stl/presets/ascii.stl')).toString('latin1');
    for (const x of ['outer', 'outer l@op', 'outer loop 3']) {
      const b = u8(s.replace('outer loop', x));
      expect(field(run(stl, b), 'Unknown statement')).toMatchObject({ val: x, bad: 'warn' });
      expect(state(b)).toBe('suspicious');
    }
  });

  test('normals are compared with the vertices', async () => {
    const b = await load('stl/sample.stl');
    const n = (c: Uint8Array) => val(c, 'Triangle 1 · normal');
    expect(n(patch(b, 0, 2, 1))).toBe('0, 0, 1 · points the other way than the vertex order says');
    expect(n(patch(patch(b, 0, 0, 1), 0, 2, 0))).toBe('1, 0, 0 · does not match the vertices');
    expect(n(patch(b, 0, 2, -5))).toBe('0, 0, -5 · right direction, but its length is not 1');
    expect(state(patch(b, 0, 2, 1))).toBe('suspicious');
    // a normal that was left out is common and no fault
    expect(n(patch(b, 0, 2, 0))).toBe('0, 0, 0 · left out, to be computed from the vertices');
    expect(state(patch(b, 0, 2, 0))).toBe('healthy');
    const nan = patch(b, 0, 4, NaN);
    expect(val(nan, 'Triangle 1 · vertex 1')).toBe('10, not a usable number, 10');
    expect(state(nan)).toBe('suspicious');
    const point = b.slice();
    point.fill(0, 96, 132);
    expect(n(point)).toContain('the three vertices are one point');
  });

  test('size and count that disagree', async () => {
    const b = await load('stl/sample.stl');
    const tail = join(b, u8('note'));
    expect(stlMatch(tail)).toBe(true);
    expect(val(tail, 'Triangle count')).toBe('8 · 4 bytes follow the last triangle');
    expect(field(run(stl, tail), 'Trailing data')).toMatchObject({ o: 484, n: 4, tail: true });
    expect(state(tail)).toBe('suspicious');
    const low = count(b, 3);
    expect(stlMatch(low)).toBe(true);
    expect(val(low, 'Triangle count')).toBe('3 · the file holds 8');
    expect(val(low, 'Triangles not counted')).toBe('250 byte · 5 triangles');
    const high = count(b, 0xffffffff);
    expect(stlMatch(high)).toBe(true);
    expect(val(high, 'Triangle count')).toBe('4,294,967,295 · the file holds only 8');
    expect(state(high)).toBe('broken');
    // 84 bytes ending in four zeros can be any cut file: an empty model counts only when its header names the format
    const empty = count(b.slice(0, 84), 0);
    expect(stlMatch(empty)).toBe(false);
    empty.set(new TextEncoder().encode('STL export'));
    expect(stlMatch(empty)).toBe(true);
    expect(state(empty)).toBe('suspicious');
    for (const c of [tail, low, high, empty]) expectCoverage(run(stl, c), c.length);
  });

  test('other files are not claimed', async () => {
    expect(stlMatch(new Uint8Array(84))).toBe(false);
    expect(stlMatch(new Uint8Array(500))).toBe(false);
    expect(stlMatch(new Uint8Array(500).fill(255))).toBe(false);
    expect(stlMatch(u8('solid state drives are fast\n'.repeat(9)))).toBe(false);
    // the size fits, but the numbers are small integers, not coordinates
    const ints = new Uint8Array(134);
    ints[80] = 1;
    for (let i = 84; i < 134; i += 4) ints[i] = 3;
    expect(stlMatch(ints)).toBe(false);
    for await (const f of new Bun.Glob('**/*').scan('samples')) {
      if (f.startsWith('stl/')) continue;
      expect(stlMatch(new Uint8Array(await Bun.file('samples/' + f).arrayBuffer())), f).toBe(false);
    }
    // and no other matcher takes an STL, whatever its place in the list
    for (const f of FILES) { const b = await load(f); expect(KINDS.filter((k) => (k.key as string) !== 'stl' && k.match(b)).map((k) => k.key), f).toEqual([]); }
  });

  test('large files: fields are capped, every triangle is still counted and checked', async () => {
    const b = await many(6000);
    const flipped = patch(b, 5500, 2, 1);
    const m = run(stl, flipped);
    expectCoverage(m, b.length);
    expect(m.fields.length).toBe(2 + 5000 * 5 + 1);
    expect(m.fields.at(-1)!.val).toMatch(/^1,000 triangles · 1 × (points the other way|does not match)/);
    expect(state(b)).toBe('healthy');
    expect(state(flipped)).toBe('suspicious');
    const s = Buffer.from(await load('stl/presets/ascii.stl')).toString('latin1');
    const text = u8('solid x\n' + s.slice(12, 1045).repeat(700) + 'endsolid x\n');
    const a = run(stl, text);
    expectCoverage(a, text.length);
    expect(a.fields.length).toBe(35_001);
    expect(steps(text, 'en').some((x) => x.say.includes('5,600 triangles'))).toBe(true);
    expect(state(text)).toBe('healthy');
  });

  test('never throws: every truncation and many mutations, all bytes mapped, no raw NaN', async () => {
    for (const f of FILES) {
      const b = await load(f);
      const cases = [...Array.from({ length: b.length }, (_, n) => b.slice(0, n)), ...mutations(b, 400)];
      for (const c of cases) {
        stlMatch(c);
        const en = run(stl, c);
        const tr = run(stl, c, 'tr');
        expectCoverage(en, c.length);
        expect(tr.fields.length).toBe(en.fields.length);
        expect(steps(c, 'tr').length).toBe(steps(c, 'en').length);
        const said = [...en.fields.flatMap((x) => (x.k === 'str' || x.name === 'Unknown statement' || /solid/.test(x.name) ? [] : [x.val, x.desc])), ...en.groups.map((g) => g.name.startsWith('solid') ? '' : g.name), ...steps(c, 'en').map((x) => x.say)].join('\n');
        expect(said).not.toMatch(/\bNaN\b|Infinity|undefined/);
      }
    }
    // a binary file cut anywhere after its header is not healthy
    const s = await load('stl/sample.stl');
    for (let n = 1; n < s.length; n++) expect(state(s.slice(0, n)), String(n)).toBe('broken');
  }, 60_000);

  test('questions in both languages', () => {
    const [en, tr] = [faq(translator('en')), faq(translator('tr'))];
    expect(en.length).toBeGreaterThanOrEqual(6);
    en.forEach((x, i) => { expect(tr[i]!.q).not.toBe(x.q); expect(tr[i]!.a).not.toBe(x.a); });
  });
});
