import { describe, expect, test } from 'bun:test';
import { load as compile, parseWith } from '../../scripts/check-ksy';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Model } from '../../src/core/model';
import { FORMATS, parse } from '../../src/formats';
import { udf, udfEntries, udfMatch } from '../../src/formats/udf';
import { expectCoverage, field, load, mutations, run } from '../helpers';

// The volumes are written by a script from ECMA-167 and OSTA UDF; sample, v102 and metadata were also
// checked with fsck_udf and mounted on macOS, which gives the names, sizes and contents expected here.
const FILES = ['sample.udf', 'presets/v102.iso', 'presets/metadata.udf', 'presets/virtual.udf', 'presets/sparable.udf'];
const HELLO = 'Hello from a UDF volume.\n';
const status = (b: Uint8Array) => diagnose(parse(b, 'en'), b, translator('en')).status;
/** The first field of this name in groups whose name starts so. */
const inGroup = (m: Model, group: string, name: string) => m.fields.find((f) => f.name === name && m.groups[f.gi]!.name.startsWith(group));
const bytesOf = (m: Model, b: Uint8Array, path: string) =>
  Buffer.concat(m.fields.filter((f) => f.name === 'File data' && m.groups[f.gi]!.name === `File ${path}`).map((f) => b.subarray(f.o, f.o + f.n)));

/** CRC-16 of ECMA-167 3/7.2.6, bit by bit, to give changed descriptors a right tag again. */
function crc(b: Uint8Array, o: number, n: number) {
  let c = 0;
  for (let i = o; i < o + n; i++) {
    c ^= b[i]! << 8;
    for (let k = 0; k < 8; k++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff;
  }
  return c;
}
function retag(b: Uint8Array, o: number) {
  const v = new DataView(b.buffer, b.byteOffset);
  v.setUint16(o + 8, crc(b, o + 16, v.getUint16(o + 10, true)), true);
  b[o + 4] = 0;
  b[o + 4] = b.subarray(o, o + 16).reduce((s, x) => s + x, 0) & 255;
}

describe('udf', () => {
  test('the CRC used in these tests gives the value the standard prints', () => {
    expect(crc(Uint8Array.of(0x70, 0x6a, 0x77), 0, 3)).toBe(0x3299);
  });

  test('sample: descriptors, tree and contents, every checksum right', async () => {
    const b = await load('udf/sample.udf');
    const m = run(udf, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap' || /MISMATCH/.test(f.val))).toBe(false);
    expect(m.fields.filter((f) => f.name === 'Standard identifier').map((f) => [f.o, f.val])).toEqual([[0x8001, 'BEA01'], [0x8801, 'NSR03'], [0x9001, 'TEA01']]);
    expect(field(m, 'Volume identifier')?.val).toBe('FILE ANATOMY');
    expect(field(m, 'Logical block size')?.val).toBe('512 byte');
    expect(field(m, 'Domain identifier')?.val).toBe('*OSTA UDF Compliant · UDF 2.01');
    expect(field(m, 'Integrity type')?.val).toBe('1 · close');
    expect([field(m, 'Number of files')?.val, field(m, 'Number of directories')?.val]).toEqual(['3', '2']);
    expect(field(m, 'Recording time')?.val).toBe('2026-12-22 12:00:00 +0300');
    expect(bytesOf(m, b, 'hello.txt').toString()).toBe(HELLO);
    expect(bytesOf(m, b, 'docs/güneş.txt').toString()).toBe('Güneş: bu adda 8 bite sığmayan bir harf var.\n');
    expect(m.groups.filter((g) => g.name.startsWith('Anchor')).map((g) => g.o)).toEqual([256 * 512, 257 * 512]);
  });

  test('contents of every volume, through each kind of partition', async () => {
    const lists = {
      'sample.udf': [['docs', -1], ['hello.txt', 25], ['docs/notes.md', 994], ['docs/güneş.txt', 49]],
      'presets/v102.iso': [['report.txt', 994], ['holes.bin', 1636], ['latest', 15]],
      'presets/metadata.udf': [['docs', -1], ['hello.txt', 25], ['docs/notes.md', 994]],
      'presets/virtual.udf': [['docs', -1], ['hello.txt', 25], ['docs/notes.md', 994]],
      'presets/sparable.udf': [['docs', -1], ['hello.txt', 25], ['docs/notes.md', 994]],
    };
    const notes = bytesOf(run(udf, await load('udf/sample.udf')), await load('udf/sample.udf'), 'docs/notes.md').toString();
    expect(notes).toStartWith('# Notes\n\nUDF is the file system of DVDs');
    for (const [f, list] of Object.entries(lists)) {
      const b = await load('udf/' + f);
      const m = run(udf, b);
      expectCoverage(m, b.length);
      expect([f, udfMatch(b), parse(b, 'en').fmt, status(b)]).toEqual([f, true, 'UDF', 'healthy']);
      expect(m.fields.some((x) => /MISMATCH/.test(x.val))).toBe(false);
      expect(udfEntries(b).map((e) => [e.path, e.size])).toEqual(list as [string, number][]);
      if (f !== 'presets/v102.iso') {
        expect(bytesOf(m, b, 'docs/notes.md').toString()).toBe(notes);
        expect(bytesOf(m, b, 'hello.txt').toString()).toBe(HELLO);
      } else expect(bytesOf(m, b, 'report.txt').toString()).toBe(notes);
    }
    const b = await load('udf/sample.udf');
    expect(archiveEntries('UDF', b)).toEqual(udfEntries(b));
  });

  test('1.02: a file in two parts, a hole, a symbolic link and a deleted entry', async () => {
    const b = await load('udf/presets/v102.iso');
    const m = run(udf, b);
    expect(m.fields.filter((f) => f.name === 'File data' && m.groups[f.gi]!.name === 'File report.txt').map((f) => f.val)).toEqual(['512 byte · part 1 of 2', '482 byte · part 2 of 2']);
    expect(bytesOf(m, b, 'holes.bin').toString()).toBe('A'.repeat(512) + 'B'.repeat(100));
    expect(m.fields.some((f) => f.val.includes('1024 byte at block 0') && f.val.endsWith('not allocated'))).toBe(true);
    expect(inGroup(m, 'File latest', 'File data')?.val).toBe('15 byte → report.txt');
    expect(m.fields.filter((f) => f.name === 'File characteristics').map((f) => f.val)).toEqual(['0xA', '0x0', '0x4', '0x0', '0x0']);
    expect(m.groups.some((g) => g.name.includes('File entry of old.txt'))).toBe(false);
  });

  test('metadata, virtual and sparable partitions name their tables', async () => {
    let m = run(udf, await load('udf/presets/metadata.udf'));
    expect(m.groups.map((g) => g.name)).toEqual(expect.arrayContaining(['File entry of the metadata file', 'File entry of the metadata mirror file', 'Metadata bitmap', 'Metadata mirror', 'Free metadata blocks']));
    m = run(udf, await load('udf/presets/virtual.udf'));
    expect(inGroup(m, 'Virtual allocation table', 'Table identifier')?.val).toBe('*UDF Virtual Alloc Tbl · UDF 1.50');
    expect(field(m, 'Integrity type')?.val).toBe('0 · open');
    m = run(udf, await load('udf/presets/sparable.udf'));
    expect(field(m, 'Map entry 1')?.val).toBe('block 0 is at sector 240');
    // partition from sector 128, packets of 16 blocks
    expect([field(m, 'Replaced packet')?.o, field(m, 'Replaced packet')?.n]).toEqual([128 * 512, 16 * 512]);
    expect(m.groups.find((g) => g.name === 'File set descriptor')?.o).toBe(241 * 512);
  });

  test('matcher: no other sample, ISO 9660 wins on a bridge image, an anchor alone is enough', async () => {
    for (const f of FORMATS) if (f.key !== 'udf') expect([f.key, udfMatch(await load(f.sample))]).toEqual([f.key, false]);
    const b = await load('udf/sample.udf');
    const bare = b.slice();
    bare.fill(0, 0x8000, 0x9800);
    expect(parse(bare, 'en').fmt).toBe('UDF');
    expect(status(bare)).toBe('healthy');
    const other = bare.slice();
    other[256 * 512 + 100] = 1; // the CRC no longer holds
    expect(udfMatch(other)).toBe(false);
    const bridge = b.slice();
    bridge.set([1, ...Buffer.from('CD001'), 1], 0x8000);
    bridge.set([0, ...Buffer.from('BEA01'), 1], 0x9800);
    expect(parse(bridge, 'en').fmt).toBe('ISO 9660');
  });

  test('damage: checksum, CRC, place, and the reserve sequence when the main one is gone', async () => {
    const b = await load('udf/sample.udf');
    const main = field(run(udf, b), 'Volume identifier')!.o - 24;
    const crcOff = b.slice();
    crcOff[main + 30] ^= 1;
    expect(inGroup(run(udf, crcOff), 'Primary', 'Descriptor CRC')?.val).toEndWith('MISMATCH');
    expect(status(crcOff)).toBe('broken');
    const sumOff = b.slice();
    sumOff[main + 4] ^= 1;
    expect(inGroup(run(udf, sumOff), 'Primary', 'Tag checksum')?.val).toEndWith('MISMATCH');
    const moved = b.slice();
    moved[main + 12] ^= 1;
    retag(moved, main);
    expect(inGroup(run(udf, moved), 'Primary', 'Tag location')?.bad).toBeTruthy();
    const lost = b.slice();
    lost.fill(0, main, main + 16 * 512);
    expect(udfEntries(lost)).toEqual(udfEntries(b));
    // a file whose data is said to be past the end of the image
    const far = b.slice();
    const ad = inGroup(run(udf, b), 'File entry of docs/notes.md', 'Allocation descriptor 1')!;
    far[ad.o + 5] = 0x7f;
    expect(inGroup(run(udf, far), 'File entry of docs/notes.md', 'Allocation descriptor 1')?.bad).toBeTruthy();
    expect(status(far)).toBe('broken');
  });

  test('truncation: broken while a structure is missing, a warning without the last anchor, extra bytes are named', async () => {
    for (const f of FILES) {
      const b = await load('udf/' + f);
      for (const pc of [30, 60, 90, 97]) expect([f, pc, status(b.subarray(0, Math.floor((b.length * pc) / 100)))]).toEqual([f, pc, 'broken']);
    }
    const b = await load('udf/sample.udf');
    expect(status(b.subarray(0, b.length - 512))).toBe('suspicious');
    const more = new Uint8Array(b.length + 700).fill(65);
    more.set(b);
    expect(run(udf, more).fields.at(-1)?.name).toBe('Data after the volume');
    expect(status(more)).toBe('healthy');
  });

  test('a write-once disc: the partition may be longer than the image, but its table must be there', async () => {
    const b = await load('udf/presets/virtual.udf');
    for (const f of run(udf, b).fields.filter((x) => x.name === 'Partition length')) {
      new DataView(b.buffer).setUint32(f.o, 300000, true);
      retag(b, f.o - 192);
    }
    expect(status(b)).toBe('healthy');
    expect(status(b.subarray(0, b.length - 512))).toBe('broken');
  });

  test('an anchor of a later session is named, and the page says that only the first is read', async () => {
    const b = await load('udf/presets/virtual.udf');
    const x = new Uint8Array(b.length + 512 * 8);
    x.set(b);
    const o = b.length + 512;
    x.copyWithin(o, 256 * 512, 257 * 512);
    const v = new DataView(x.buffer);
    v.setUint32(o + 12, o / 512, true);
    v.setUint32(o + 20, 900, true);
    v.setUint32(o + 16, 0, true);
    retag(x, o);
    const m = run(udf, x);
    expectCoverage(m, x.length);
    expect(m.groups.map((g) => g.name)).toContain(`Anchor volume descriptor pointer · sector ${o / 512}`);
    expect(m.err).toContain('only the first volume is read');
  });

  test('cut and changed images keep coverage and the same fields in Turkish', async () => {
    for (const f of FILES) {
      const b = await load('udf/' + f);
      for (let n = 32768; n <= b.length; n += 1511) expectCoverage(run(udf, b.subarray(0, n)), n);
      for (const c of mutations(b.subarray(40960, 72704), 60)) {
        const x = b.slice();
        x.set(c.subarray(0, 31744), 40960);
        const m = run(udf, x);
        expectCoverage(m, x.length);
        expect(run(udf, x, 'tr').fields.map((y) => [y.o, y.n])).toEqual(m.fields.map((y) => [y.o, y.n]));
        udfEntries(x);
      }
    }
  });

  test('a directory that names itself is read once', async () => {
    const b = await load('udf/sample.udf');
    const m = run(udf, b);
    // the ICB of docs in the root directory gets the block of the root, which its parent entry holds
    const [up, docs] = m.fields.filter((f) => f.name === 'ICB');
    b.copyWithin(docs!.o, up!.o, up!.o + 10);
    retag(b, docs!.o - 20);
    const loop = run(udf, b);
    expectCoverage(loop, b.length);
    expect(loop.groups.filter((g) => g.name.startsWith('Directory')).map((g) => g.name)).toEqual(['Directory /']);
    expect(udfEntries(b).map((e) => e.path)).toEqual(['docs', 'hello.txt']);
  });

  test('a structure that is damaged or gone is reported even when a copy replaces it', async () => {
    const gone = async (f: string, group: string) => {
      const b = await load('udf/' + f);
      const g = run(udf, b).groups.find((x) => x.name.startsWith(group))!;
      const sum = b.slice();
      sum[g.o + 4] ^= 1;
      b.fill(0, g.o, g.o + 512);
      expectCoverage(run(udf, b), b.length);
      return [f, group, status(sum), status(b)];
    };
    for (const [f, group] of [['sample.udf', 'Logical volume descriptor'], ['sample.udf', 'Unallocated space bitmap'], ['presets/metadata.udf', 'File entry of the metadata file'], ['presets/metadata.udf', 'File entry of the metadata mirror'], ['presets/metadata.udf', 'Metadata bitmap'], ['presets/sparable.udf', 'Sparing table 1']])
      expect(await gone(f!, group!)).toEqual([f, group, 'broken', 'suspicious']);
    // three anchors, the first one damaged
    const b = await load('udf/sample.udf');
    const x = new Uint8Array(b.length + 512);
    x.set(b);
    x.copyWithin(b.length, 256 * 512, 257 * 512);
    new DataView(x.buffer).setUint32(b.length + 12, 258, true);
    retag(x, b.length);
    expect(status(x)).toBe('healthy');
    x[256 * 512 + 100] = 1;
    expect(inGroup(run(udf, x), 'Anchor volume descriptor pointer · sector 256', 'Descriptor CRC')?.val).toEndWith('MISMATCH');
    expect(status(x)).toBe('broken');
  });

  test('a descriptor sequence whose extent runs into the partition hides nothing there', async () => {
    const b = await load('udf/sample.udf');
    const groups = run(udf, b).groups.map((g) => g.name).filter((n) => !n.startsWith('Unused'));
    for (const o of [256 * 512, 257 * 512]) {
      new DataView(b.buffer).setUint32(o + 16, (140 - 80) * 512, true); // sectors 80 to 139; the partition starts at 128
      retag(b, o);
    }
    const m = run(udf, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name).filter((n) => !n.startsWith('Unused'))).toEqual(groups);
    expect(status(b)).toBe('healthy');
  });

  test('47,000 extents over the same zeros take well under a second', async () => {
    const s = await load('udf/sample.udf');
    const m = run(udf, s);
    const b = new Uint8Array(2050 * 512);
    b.set(s);
    const v = new DataView(b.buffer);
    const part = inGroup(m, 'Partition descriptor · main', 'Partition length')!.o;
    v.setUint32(part, 1900, true);
    retag(b, part - 192);
    const ad = inGroup(m, 'File entry of docs/notes.md', 'Allocation descriptor 1')!.o;
    const extent = (o: number, type: number, n: number, block: number) => (v.setUint32(o, ((type << 30) | n) >>> 0, true), v.setUint32(o + 4, block, true));
    extent(ad, 3, 512, 200);
    retag(b, m.groups.find((g) => g.name === 'File entry of docs/notes.md')!.o);
    for (let k = 200; k < 980; k++) {
      const o = (128 + k) * 512;
      v.setUint16(o, 258, true);
      v.setUint16(o + 2, 3, true);
      v.setUint32(o + 12, k, true);
      v.setUint32(o + 20, 61 * 8, true);
      for (let i = 0; i < 60; i++) extent(o + 24 + i * 8, 1, 700 * 512, 1000);
      extent(o + 24 + 480, 3, 512, k + 1);
      retag(b, o);
    }
    const start = performance.now();
    const x = run(udf, b);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(x.groups.filter((g) => g.name === 'Allocation extent descriptor').length).toBe(780);
    expectCoverage(x, b.length);
  });

  test('udf.ksy reaches the root directory of a physical partition', async () => {
    const spec = await compile(await Bun.file('samples/udf/udf.ksy').text());
    const root = parseWith(spec, await load('udf/sample.udf')) as any;
    const volume = root.mainSequence.descriptors[3].body;
    const dir = volume.fileSystems.find((x: any) => x.isPartition).root.entries.entries;
    expect([root.sectorSize, volume.blockSize]).toEqual([512, 512]);
    expect(dir.map((e: any) => Buffer.from(e.name.subarray(1)).toString('latin1'))).toEqual(['', 'docs', 'hello.txt']);
    for (const f of FILES) parseWith(spec, await load('udf/' + f));
  });
});
