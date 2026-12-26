import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { faq } from '../../src/formats/faq/psd';
import { psd, psdMatch } from '../../src/formats/psd';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.psd', 'presets/large.psb', 'presets/layers-only.psd', 'presets/16-bit.psd', 'presets/indexed.psd', 'presets/cut.psd'].map((f) => 'psd/' + f);
const state = (b: Uint8Array) => diagnose(run(psd, b), b, translator('en')).status;
const all = (b: Uint8Array, name: string) => run(psd, b).fields.filter((f) => f.name === name).map((f) => f.val);
const steps = (b: Uint8Array, lang: Lang) => { const B = builder(translator(lang)); psd(b, B); return B.done(b).tour ?? []; };

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [...u16(n >>> 16), ...u16(n)];
const txt = (s: string) => [...Buffer.from(s, 'latin1')];
const head = (w: number, h: number, ch = 3, depth = 8, mode = 3, ver = 1) => [...txt('8BPS'), ...u16(ver), 0, 0, 0, 0, 0, 0, ...u16(ch), ...u32(h), ...u32(w), ...u16(depth), ...u16(mode)];
const tag = (key: string, data: number[]) => [...txt('8BIM' + key), ...u32(data.length), ...data];
/** A layer without pixels. */
const empty = (extra: number[]) => { const x = [...u32(0), ...u32(0), 0, 0, 0, 0, ...extra]; return [...u32(0), ...u32(0), ...u32(0), ...u32(0), 0, 0, ...txt('8BIMnorm'), 255, 0, 8, 0, ...u32(x.length), ...x]; };
/** A 1×1 grey document with these layer records and nothing else in the layer info. */
const doc = (count: number, records: number[]) => {
  const info = [...u16(count), ...records];
  if (info.length % 2) info.push(0);
  return new Uint8Array([...head(1, 1, 1, 8, 1), ...u32(0), ...u32(0), ...u32(info.length + 8), ...u32(info.length), ...info, ...u32(0), 0, 0, 7]);
};

describe('psd', () => {
  test('sample: header, resources, layers, a group, a mask and the merged image', async () => {
    const b = await load(FILES[0]!);
    const m = run(psd, b);
    expect(psdMatch(b)).toBe(true);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Version')?.val).toBe('1 · PSD');
    expect([field(m, 'Width')?.val, field(m, 'Height')?.val, field(m, 'Colour mode')?.val]).toEqual(['24 px', '16 px', '3 · RGB']);
    expect(all(b, 'Resource ID')).toEqual(['1005 · Resolution', '1060 · XMP metadata', '1024 · Target layer', '1044 · Seed for layer IDs', '1057 · Version info']);
    expect(all(b, 'Unicode layer name')).toEqual(['Background', '</Layer group>', 'Sun', 'Light', 'Note ☀']);
    expect(all(b, 'Layer name').at(-1)).toBe('Note ?');
    expect(m.groups.map((g) => g.name)).toContain('Layer 3 · Sun (in Light)');
    expect(all(b, 'Blend mode')).toEqual(['norm · normal', 'norm · normal', 'norm · normal', 'pass · pass through', 'mul  · multiply']);
    expect(all(b, 'Flags').at(-1)).toBe('0xA · hidden');
    expect(all(b, 'Divider type')).toEqual(['3 · bottom of a group, hidden', '1 · open group']);
    expect(all(b, 'Layer mask')).toEqual(['24 byte']);
    expect(all(b, 'Red: row sizes')).toEqual(['16 × 2 byte · 2', '8 × 2 byte · 2–7', '16 × 2 byte · 2–7']);
    expect(state(b)).toBe('healthy');
    expect(run(psd, b, 'tr').groups[0]!.name).toBe('Dosya başlığı');
    expect(run(psd, b, 'tr').groups.map((g) => g.name)).toContain('Katman 3 · Sun (Light içinde)');
  });

  test('presets: recognised, covered, the same in both languages; only the cut one is broken', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(psdMatch(b)).toBe(true);
      const en = run(psd, b);
      expectCoverage(en, b.length);
      expect(run(psd, b, 'tr').fields.map((x) => [x.o, x.n, x.bad])).toEqual(en.fields.map((x) => [x.o, x.n, x.bad]));
      expect(steps(b, 'tr').map((x) => [x.o, x.n])).toEqual(steps(b, 'en').map((x) => [x.o, x.n]));
      expect(steps(b, 'en').map((x) => x.o)).toEqual(steps(b, 'en').map((x) => x.o).sort((x, y) => x - y));
      expect([f, state(b)]).toEqual([f, f.endsWith('cut.psd') ? 'broken' : 'healthy']);
    }
  });

  test('PSB: the same document with wider lengths', async () => {
    const [small, large] = [await load(FILES[0]!), await load(FILES[1]!)];
    for (const n of ['Unicode layer name', 'Channel ID', 'Blend mode', 'Red', 'Layer mask']) expect(all(large, n)).toEqual(all(small, n));
    expect(field(run(psd, large), 'Version')?.val).toBe('2 · PSB');
    expect(field(run(psd, large), 'Length of the layer section')?.n).toBe(8);
    expect(all(large, 'Red: row sizes')[0]).toBe('16 × 4 byte · 2');
  });

  test('16 bits: layers in the block Lr16; an image that is not the real one; a colour table', async () => {
    const deep = await load('psd/presets/16-bit.psd');
    expect(all(deep, 'Block key')[0]).toBe('Lr16 · Layers, 16 bits per channel');
    expect(all(deep, 'Unicode layer name')).toEqual(['Background', 'Sun']);
    expect(all(deep, 'Compression')).toContain('3 · ZIP with prediction');
    const hollow = run(psd, await load('psd/presets/layers-only.psd'));
    expect(field(hollow, 'Real merged image')?.val).toBe('0 · no');
    expect(hollow.fields.at(-3)?.desc).toContain('not the real picture');
    const flat = run(psd, await load('psd/presets/indexed.psd'));
    expect(field(flat, 'Colour table: green')).toMatchObject({ o: 30 + 256, n: 256 });
    expect(field(flat, 'Colours used in the table')?.val).toBe('8');
  });

  test('damage shows: pixels, row sizes, lengths, counts, header values', async () => {
    const b = await load(FILES[0]!);
    const at = (o: number, ...v: number[]) => { const c = b.slice(); c.set(v, o); return c; };
    const [red, rowSizes] = ['Red', 'Red: row sizes'].map((n) => run(psd, b).fields.filter((f) => f.name === n));
    expect(state(at(red![0]!.o, 0xe0))).toBe('broken');
    expect(state(at(red!.at(-1)!.o, 0xe0))).toBe('broken');
    expect(state(at(rowSizes![0]!.o + 1, 9))).toBe('broken');
    expect(state(at(4, 0, 3))).toBe('broken');
    expect(state(at(14, 0, 1))).toBe('broken');
    expect(state(at(24, 0, 5))).toBe('broken');
    const count = field(run(psd, b), 'Layer count')!.o;
    for (const n of [4, 6, 0x7fff]) expect([n, state(at(count, ...u16(n)))]).toEqual([n, 'broken']);
    expect(all(at(count, ...u16(-5)), 'Layer count')).toEqual(['-5 · 5 layers, first alpha is the transparency']);
    const deep = (await load('psd/presets/16-bit.psd')).slice();
    deep[field(run(psd, deep), 'Red')!.o + 20]! ^= 0xff;
    expect(state(deep)).toBe('broken');
    const more = new Uint8Array(b.length + 9).fill(65);
    more.set(b);
    expect(state(more)).toBe('suspicious');
    expect(run(psd, more).fields.at(-1)).toMatchObject({ n: 9, tail: true });
  });

  test('a divider without its group is reported', () => {
    expect(state(doc(2, [...empty(tag('lsct', u32(3))), ...empty(tag('lsct', u32(1)))]))).toBe('healthy');
    expect(state(doc(1, empty(tag('lsct', u32(3)))))).toBe('suspicious');
    expect(state(doc(1, empty(tag('lsct', u32(2)))))).toBe('suspicious');
  });

  test('mask data of 18 or 19 bytes, shorter than the specification has, is read and does not throw', () => {
    for (const n of [17, 18, 19, 20]) {
      const x = [...u32(n), ...u32(1), ...u32(2), ...u32(3), ...u32(4), 255, 0, 0, 0].slice(0, 4 + n);
      const extra = [...x, ...u32(0), 0, 0, 0, 0];
      const b = doc(1, [...u32(0), ...u32(0), ...u32(0), ...u32(0), 0, 0, ...txt('8BIMnorm'), 255, 0, 8, 0, ...u32(extra.length), ...extra]);
      expectCoverage(run(psd, b), b.length);
      expect(all(b, 'Mask rectangle')).toEqual(n < 18 ? [] : ['top 1, left 2, bottom 3, right 4']);
    }
  });

  test('a layer section too short for its first length does not run into the merged image', () => {
    const b = new Uint8Array([...head(1, 1, 1, 8, 1), ...u32(0), ...u32(0), ...u32(2), 9, 9, 0, 0, 7]);
    const m = run(psd, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Unreadable layer data')).toMatchObject({ o: 38, n: 2, bad: 'error' });
    expect(field(m, 'Grey')).toMatchObject({ o: 42, n: 1 });
  });

  test('a raw grey image can be drawn; a broken number is said in words', () => {
    const res = [...txt('8BIM'), ...u16(1064), 0, 0, ...u32(12), ...u32(1), 0x7f, 0xf8, 0, 0, 0, 0, 0, 0];
    const b = new Uint8Array([...head(4, 2, 1, 8, 1), ...u32(0), ...u32(res.length), ...res, ...u32(0), 0, 0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const B = builder(translator('en'));
    psd(b, B);
    expect(B.done(b).raster).toMatchObject({ w: 4, h: 2, o: b.length - 8, stride: 4, enc: 'grey' });
    expect(all(b, 'Pixel aspect ratio')).toEqual(['not a usable number']);
    expect(state(b)).toBe('healthy');
  });

  test('the matcher needs the signature and version 1 or 2', () => {
    for (const d of readdirSync('samples')) {
      if (d === 'psd') continue;
      for (const f of readdirSync('samples/' + d, { recursive: true, withFileTypes: true })) if (f.isFile()) expect([f.name, psdMatch(new Uint8Array(readFileSync(`${f.parentPath}/${f.name}`)))]).toEqual([f.name, false]);
    }
    for (const x of [[], txt('8BPS'), [...txt('8BPS'), 0, 3], [...txt('8BPS'), 1, 1], txt('8BIM\0\x01')]) expect(psdMatch(new Uint8Array(x))).toBe(false);
  });

  test('every cut is broken; cuts and mutations never throw, stay covered and show no broken value', async () => {
    for (const f of FILES) {
      const b = await load(f);
      const cases = [...mutations(b, 250)];
      // the header and the lengths are where a changed byte does most
      for (let i = 0; i < Math.min(b.length, 700); i++) { const c = b.slice(); c[i] = i % 2 ? 0xff : 0x80; cases.push(c); }
      for (let n = 0; n < b.length; n += Math.max(1, Math.floor(b.length / 150))) {
        const x = b.subarray(0, n);
        cases.push(x);
        if (n) expect([f, n, state(x)]).toEqual([f, n, 'broken']);
      }
      expect(state(b.subarray(0, b.length - 1))).toBe('broken');
      for (const x of cases) {
        psdMatch(x);
        const [en, tr] = [run(psd, x), run(psd, x, 'tr')];
        if (x.length) expectCoverage(en, x.length);
        expect(tr.fields.length).toBe(en.fields.length);
        expect(steps(x, 'tr').length).toBe(steps(x, 'en').length);
        for (const y of [...en.fields, ...tr.fields]) if (/\b(NaN|Infinity|undefined)\b|e\+/.test(`${y.name} ${y.val}`)) throw new Error(`${f}: ${y.name} = ${y.val}`);
      }
    }
  });

  test('hostile counts, nesting and long tables cost little', () => {
    const timed = (b: Uint8Array, max = 120_000) => {
      const t0 = performance.now();
      const m = run(psd, b);
      expect(performance.now() - t0).toBeLessThan(1500);
      expect(m.fields.length).toBeLessThan(max);
      expectCoverage(m, b.length);
      return m;
    };
    // layers past the cap, each with a name block
    const many = Array(30_000).fill(empty(tag('luni', [0, 0, 0, 1, 0, 65]))).flat();
    const m = timed(doc(30_000, many));
    expect(field(m, 'More layer records')?.val).toBe('29500 layers');
    // tagged blocks and image resources past their caps
    const blocks = timed(doc(1, empty(Array(60_000).fill(tag('lyid', u32(1))).flat())));
    expect(field(blocks, 'More tagged blocks')?.val).toBe('48000 blocks');
    const res = Array(60_000).fill([...txt('8BIM'), ...u16(1020), 0, 0, 0, 0, 0, 0]).flat();
    const full = timed(new Uint8Array([...head(1, 1, 1, 8, 1), ...u32(0), ...u32(res.length), ...res, ...u32(0), 0, 0, 7]));
    expect(field(full, 'More image resources')?.val).toBe('58000 blocks');
    // layers inside a layer are not followed
    let nest = [...u16(0)];
    for (let i = 0; i < 300; i++) nest = [...u16(1), ...empty(tag('Lr16', nest))];
    timed(doc(1, nest.slice(2)));
    // a huge picture of tiny rows
    const rle = new Uint8Array([...head(30_000, 30_000, 56), ...u32(0), ...u32(0), ...u32(0), 0, 1, ...Array(4_000_000).fill(0)]);
    timed(rle);
    // every channel claims the rest of the file as ZIP
    timed(new Uint8Array([...head(3000, 3000), ...u32(0), ...u32(0), ...u32(0), 0, 2, 0x78, 0x9c, ...Array(200_000).fill(0)]));
  });

  test('faq: the same questions in both languages', () => {
    const [en, tr] = [faq(translator('en')), faq(translator('tr'))];
    expect(en.length).toBe(tr.length);
    expect(en.length).toBeGreaterThanOrEqual(6);
  });
});
