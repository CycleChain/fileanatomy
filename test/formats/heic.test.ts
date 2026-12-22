import { describe, expect, test } from 'bun:test';
import { at } from '../../src/core/bytes';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { heic } from '../../src/formats/heic';
import { avifMatch, heicMatch, movMatch, mp4 } from '../../src/formats/mp4';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const PRESETS = ['sample.heic', 'presets/single.heic', 'presets/alpha.heic', 'presets/hdr10.heic', 'presets/rotated.heic', 'presets/metadata.heic'];
/** Name and value of every field in the groups called `group`. */
const inGroup = (m: Model, group: string) => m.fields.filter((f) => m.groups[f.gi]!.name === group).map((f) => [f.name, f.val]);
const chars = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
const box = (type: string, ...body: number[]) => [0, 0, 0, body.length + 8, ...chars(type), ...body];
const ftyp = (major: string, ...more: string[]) => box('ftyp', ...chars(major), 0, 0, 0, 0, ...more.flatMap(chars));
const detect = (b: Uint8Array) => FORMATS.find((f) => f.match(b))?.key;

describe('heic', () => {
  // the expected values are those the samples were built from, checked with exiftool, sips and ffprobe
  test('sample: a grid of four tiles, a thumbnail and Exif, every byte in a named field', async () => {
    const b = await load('heic/sample.heic');
    const m = parse(b);
    expect([m.fmt, m.err]).toEqual(['HEIC', '']);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.k === 'gap' || f.name === 'Box data')).toEqual([]);
    expect(field(m, 'Handler type')?.val).toBe('pict');
    expect(m.fields.filter((f) => f.name === 'Item type').map((f) => f.val)).toEqual(['hvc1', 'hvc1', 'hvc1', 'hvc1', 'grid', 'hvc1', 'Exif']);
    expect(inGroup(m, 'Item 5 · grid')).toEqual([['Version', '0'], ['Flags', '0x0'], ['Rows', '2'], ['Columns', '2'], ['Output width', '120 px'], ['Output height', '100 px']]);
    expect(inGroup(m, 'meta › iref › dimg box').slice(2)).toEqual([['From item', '5'], ['Reference count', '4'], ['To items', '1, 2, 3, 4']]);
    expect(inGroup(m, 'meta › iref › thmb box').slice(2)).toEqual([['From item', '6'], ['Reference count', '1'], ['To items', '5']]);
    expect(field(m, 'Angle')?.val).toBe('0°');
    // each tile is one NAL unit: length, header, slice
    for (const id of [1, 2, 3, 4, 6]) {
      const [len, head, data, ...none] = m.fields.filter((f) => m.groups[f.gi]!.name === `Item ${id} · hvc1`);
      expect(none).toEqual([]);
      expect([head!.name, head!.val, head!.bits!.length, head!.le]).toEqual(['NAL unit header', '20 · IDR_N_LP', 4, false]);
      expect(len!.val).toBe(`${head!.n + data!.n} byte`);
    }
  });

  test('hvcC: configuration, bits, and the VPS, SPS and PPS as NAL units', async () => {
    const m = parse(await load('heic/sample.heic'));
    const f = m.fields.filter((x) => /hvcC box$/.test(m.groups[x.gi]!.name));
    const val = (name: string) => f.find((x) => x.name === name)?.val;
    expect([val('Profile'), val('Level'), val('Chroma format'), val('Luma bit depth'), val('Array count')]).toEqual(['3 · Main Still Picture', '30 · 1', '1 · 4:2:0', '8 bit', '3']);
    expect(f.filter((x) => x.name === 'Array of NAL units').slice(0, 3).map((x) => x.val)).toEqual(['32 · VPS_NUT', '33 · SPS_NUT', '34 · PPS_NUT']);
    expect(f.find((x) => x.name === 'Layers and NAL length size')!.bits!.map((x) => x.name)).toEqual(['constantFrameRate', 'numTemporalLayers', 'temporalIdNested', 'lengthSizeMinusOne']);
  });

  test('Exif item: the offset, the identifier, then TIFF tags; XMP as text', async () => {
    const b = await load('heic/presets/metadata.heic');
    const m = parse(b);
    const o = field(m, 'TIFF header offset')!;
    expect(o.val).toBe('6 byte');
    expect(at(b, o.o + 10, 'MM\0*')).toBe(true);
    expect(field(m, 'Byte order')).toMatchObject({ o: o.o + 10, val: 'MM · big-endian' });
    expect(['Make', 'Model', 'ExposureTime', 'GPSLatitude'].map((x) => field(m, x)?.val)).toEqual(['Example Phones', 'Sample Phone 1', '1/125 (0.008 s)', '12/1, 34/1, 5600/100']);
    expect(field(m, 'Content type')?.val).toBe('application/rdf+xml');
    expect(field(m, 'Metadata text')?.val).toStartWith('<x:xmpmeta');
    // the box parser alone, as MP4 and AVIF use it, keeps the TIFF part in one field
    const plain = run(mp4, b);
    expectCoverage(plain, b.length);
    expect(field(plain, 'TIFF data')?.o).toBe(o.o + 10);
  });

  test('alpha, light levels and transforms', async () => {
    const alpha = parse(await load('heic/presets/alpha.heic'));
    expect(field(alpha, 'Auxiliary type')?.val).toBe('urn:mpeg:hevc:2015:auxid:1');
    expect(alpha.fields.filter((f) => f.name === 'Chroma format').map((f) => f.val)).toEqual(['1 · 4:2:0', '0 · monochrome']);
    const hdr = parse(await load('heic/presets/hdr10.heic'));
    expect(['Major brand', 'Luma bit depth', 'Transfer characteristics', 'Maximum content light level', 'Green primary', 'White point', 'Maximum luminance', 'Minimum luminance'].map((x) => field(hdr, x)?.val))
      .toEqual(['heix', '10 bit', '16 · PQ', '1000 cd/m²', '0.1700, 0.7970', '0.3127, 0.3290', '1000 cd/m²', '0.005 cd/m²']);
    const turned = parse(await load('heic/presets/rotated.heic'));
    expect(['Width numerator', 'Height numerator', 'Vertical offset numerator', 'Angle', 'Axis'].map((x) => field(turned, x)?.val)).toEqual(['48', '40', '-2', '270°', '1 · left and right swap']);
  });

  test('matcher: AVIF first, HEIF brands next, films stay films', async () => {
    for (const f of FORMATS) expect([f.key, heicMatch(await load(f.sample))]).toEqual([f.key, f.key === 'heic']);
    for (const p of PRESETS) expect(detect(await load('heic/' + p))).toBe('heic');
    const of = (head: number[], next = 'meta') => detect(new Uint8Array([...head, ...box(next, 0, 0, 0, 0)]));
    for (const major of ['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx', 'hevm', 'hevs', 'mif1', 'msf1']) expect([major, of(ftyp(major, 'mif1'))]).toEqual([major, 'heic']);
    // mif1 alone names no codec and is still HEIF; with avif among the brands it is AVIF
    expect(of(ftyp('mif1'))).toBe('heic');
    expect(of(ftyp('mif1', 'avif', 'heic'))).toBe('avif');
    // a HEIF brand behind another major brand counts only when meta follows ftyp
    expect(of(ftyp('miaf', 'mif1'))).toBe('heic');
    expect(of(ftyp('isom', 'mif1'), 'moov')).toBe('mp4');
    expect(of(ftyp('isom', 'mp42'))).toBe('mp4');
    expect(of(ftyp('M4A ', 'isom'), 'moov')).toBe('mp4');
    expect(of(ftyp('crx ', 'isom'), 'moov')).toBe('mp4');
    expect(of(ftyp('qt  ', 'qt  '), 'moov')).toBe('mov');
    const b = await load('heic/sample.heic');
    expect([avifMatch(b), movMatch(b)]).toEqual([false, false]);
  });

  test('every sample is healthy, and nothing in it speaks of films', async () => {
    for (const p of PRESETS) {
      const b = await load('heic/' + p);
      const [en, tr] = [parse(b, 'en'), parse(b, 'tr')];
      expect([p, diagnose(en, b, translator('en'))]).toMatchObject([p, { status: 'healthy', findings: [] }]);
      expect(en.traits).toBeUndefined();
      expect(tr.fields.map((f) => [f.o, f.n, f.k, f.gi, f.bits?.length])).toEqual(en.fields.map((f) => [f.o, f.n, f.k, f.gi, f.bits?.length]));
      expect([...en.fields.map((f) => f.desc), ...en.tour!.map((s) => s.say)].join('\n')).not.toMatch(/MP4|M4A|track|audio|movie|\bplay|sample table/i);
      expect([...tr.fields.map((f) => f.desc), ...tr.tour!.map((s) => s.say)].join('\n')).not.toMatch(/MP4|M4A|\biz\b|\bses\b|film|oynat/i);
    }
  });

  test('meta after mdat gives the same items, and bytes no item points to are named', async () => {
    const b = await load('heic/presets/single.heic');
    const [meta, mdat] = [b.slice(32, 32 + 376), b.slice(32 + 376)];
    const v = new DataView(meta.buffer);
    v.setUint32(meta.length - 8, 40 + 4); // the extent of item 1, now after four stray bytes
    const c = new Uint8Array([...b.slice(0, 32), 0, 0, (mdat.length + 4) >> 8, (mdat.length + 4) & 255, ...chars('mdat'), 9, 9, 9, 9, ...mdat.slice(8), ...meta]);
    const m = run(heic, c);
    expectCoverage(m, c.length);
    expect(field(m, 'Unreferenced bytes')).toMatchObject({ o: 40, n: 4 });
    expect(m.fields.find((f) => m.groups[f.gi]!.name === 'Item 1 · hvc1')).toMatchObject({ o: 44, val: '241 byte' });
  });

  test('a NAL unit longer than its item is flagged; a cut file is told as cut', async () => {
    const b = await load('heic/presets/single.heic');
    const wrong = b.slice();
    wrong[b.length - 245 + 2] = 9;
    const m = parse(wrong);
    expect(m.fields.filter((f) => f.bad).map((f) => f.name)).toEqual(['NAL unit length']);
    const cut = b.slice(0, b.length - 50);
    const d = diagnose(parse(cut), cut, translator('en'));
    expect(d.status).toBe('broken');
    expect(d.findings.every((x) => x.why === 'cut')).toBe(true);
  });

  test('truncation and mutations of every preset keep coverage, in both languages alike', async () => {
    for (const p of PRESETS) {
      const b = await load('heic/' + p);
      const check = (c: Uint8Array) => {
        const [en, tr] = [run(heic, c), run(heic, c, 'tr')];
        expectCoverage(en, c.length);
        expect(tr.fields.map((f) => [f.o, f.n])).toEqual(en.fields.map((f) => [f.o, f.n]));
      };
      for (let n = 0; n <= b.length; n += 3) check(b.subarray(0, n));
      for (const c of mutations(b, 300)) check(c);
    }
  }, 30_000);

  test('many items over many mdat boxes finish at once', () => {
    const items = 1000, stores = 20_000;
    const loc = Array.from({ length: items }, (_, i) => [i >> 8, i & 255, 0, 0, 0, 4, ...[0, 1, 2, 3].flatMap(() => [0, 0, 0, 200, 0, 1, 0, 0])]).flat();
    const iloc = [0, 0, 0, 0, 0x44, 0, items >> 8, items & 255, ...loc];
    const n = iloc.length + 8;
    const meta = [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, ...chars('iloc'), ...iloc];
    const k = meta.length + 12;
    const b = new Uint8Array([...ftyp('heic'), k >>> 24, (k >>> 16) & 255, (k >>> 8) & 255, k & 255, ...chars('meta'), 0, 0, 0, 0, ...meta, ...Array.from({ length: stores }, () => box('mdat', 1, 2)).flat()]);
    const t0 = performance.now();
    expectCoverage(run(heic, b), b.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  /** A file with one item per entry of `iloc` (a version 1 table of 4-byte offsets and lengths, unless `sizes` says otherwise), then an mdat of `n` bytes. */
  const located = (count: number, sizes: number, entries: number[], n: number) => {
    const iloc = box('iloc', 1, 0, 0, 0, sizes, 0, count >> 8, count & 255, ...entries);
    const k = iloc.length + 12;
    const len = [n + 8, k, iloc.length].map((x) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
    return new Uint8Array([...ftyp('heic'), ...len[1]!, ...chars('meta'), 0, 0, 0, 0, ...len[2]!, ...iloc.slice(4), ...len[0]!, ...chars('mdat'), ...new Uint8Array(n)]);
  };

  test('extents of no width cost nothing, however many a table claims', () => {
    // ISO/IEC 14496-12, 8.11.3: offset, length, base and index sizes may all be 0, and extent_count goes up to 65,535
    const b = located(1000, 0, Array.from({ length: 1000 }, () => [0, 1, 0, 0, 0, 0, 255, 255]).flat(), 4);
    const t0 = performance.now();
    for (let i = 0; i < 10; i++) expectCoverage(run(heic, b), b.length);
    expect(performance.now() - t0).toBeLessThan(1000);
  });

  test('a data reference is not an offset in this file', () => {
    const at = 16 + 12 + 16 + 2 * 16 + 8;
    // item 1 lies in the file dref entry 1 names, item 2 in this one
    const b = located(2, 0x44, [0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0xff, 0, 0, 0, 0, 8, 0, 2, 0, 0, 0, 0, 0, 1, 0, 0, 0, at + 4, 0, 0, 0, 8], 12);
    const m = run(heic, b);
    expectCoverage(m, b.length);
    expect(m.fields.filter((f) => f.bad)).toEqual([]);
    expect(field(m, 'Item location')?.val).toBe('item 1 with data reference 1: 1 extent 0xFF00+8');
    expect(m.fields.slice(-2).map((f) => [f.o, f.n, f.name])).toEqual([[at, 4, 'Unreferenced bytes'], [at + 4, 8, 'Item data']]);
  });

  test('bytes are not called unreferenced when the item table was read only in part', () => {
    const at = 16 + 12 + 16 + 1001 * 16 + 8;
    const b = located(1001, 0x44, Array.from({ length: 1001 }, (_, i) => [i >> 8, i & 255, 0, 0, 0, 0, 0, 1, 0, 0, (at + i) >> 8, (at + i) & 255, 0, 0, 0, 1]).flat(), 1001);
    const m = run(heic, b);
    expectCoverage(m, b.length);
    expect(m.fields.at(-1)).toMatchObject({ o: at + 1000, n: 1, name: 'Media data' });
    expect(field(m, 'Unreferenced bytes')).toBeUndefined();
  });
});
