import { describe, expect, test } from 'bun:test';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { crc32 } from '../../src/core/bytes';
import { gather, unnamed } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { parse } from '../../src/formats';
import { xz } from '../../src/formats/xz';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const join = (...a: (Uint8Array | number[])[]) => Uint8Array.from(a.flatMap((x) => [...x]));
const verdict = (b: Uint8Array) => diagnose(parse(b), b, translator('en')).status;
const le32 = (v: number) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];
const crc = (a: number[]) => le32(crc32(Uint8Array.from(a), 0, a.length));
const vli = (v: number): number[] => (v < 128 ? [v] : [(v & 127) | 128, ...vli(v >>> 7)]);
const pad = (a: number[]) => [...a, ...Array((4 - (a.length % 4)) % 4).fill(0)];

/** An .xz file without a check, of one block with these chunks, after one or two filters; `made` is what they unpack to. */
function build(chunks: number[], made: number, filters = [0x21, 1, 0]) {
  const head = pad([0, filters.length > 3 ? 1 : 0, ...filters]);
  head[0] = head.length / 4;
  const block = [...head, ...crc(head), ...chunks, 0];
  const index = pad([0, 1, ...vli(block.length), ...vli(made)]);
  const foot = [...le32((index.length + 4) / 4 - 1), 0, 0];
  return Uint8Array.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0, 0, 0, ...crc([0, 0]), ...pad(block), ...index, ...crc(index), ...crc(foot), ...foot, 0x59, 0x5a]);
}

describe('xz', () => {
  test('sample: every part of a stream, with nothing left over', async () => {
    const b = await load('xz/sample.txt.xz');
    const m = parse(b);
    expect([m.fmt, m.err]).toEqual(['XZ', '']);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Stream header', 'Block 1: header', 'Block 1: data', 'Block 1: check', 'Index', 'Stream footer']);
    const val = (n: string) => field(m, n)?.val;
    expect(val('Stream flags')).toBe('00 04 · CRC-64');
    expect(val('Block flags')).toBe('0xC0 · 1 filter, compressed size, unpacked size');
    expect(val('Compressed size')).toBe('135 byte');
    expect(val('Filter 1: ID')).toBe('0x21 · LZMA2');
    expect(val('Filter 1: properties')).toBe('dictionary of 8388608 byte');
    expect(val('Chunk 1: control')).toBe('0xE0 · LZMA, dictionary and state reset, new properties');
    expect(val('Chunk 1: LZMA properties')).toBe('0x5D · lc 3, lp 0, pb 2');
    expect(val('CRC-64')).toBe('0x306276ACA080D79F · valid');
    expect(val('Block 1: unpadded size')).toBe('163 byte');
    expect(val('Backward size')).toBe('12 byte');
    expect(m.fields.filter((f) => f.k === 'chk').every((f) => f.val.endsWith('valid'))).toBe(true);
    expect(m.fields.some((f) => f.k === 'gap' || f.bad)).toBe(false);
  });

  test('presets: filters, blocks, streams, stored data and the verdicts xz -t gives', async () => {
    const f = parse(await load('xz/presets/filters.xz'));
    expect([1, 2, 3].map((i) => [field(f, `Filter ${i}: ID`)!.val, field(f, `Filter ${i}: properties`)!.val])).toEqual([['0x4 · BCJ x86', 'start offset 4096'], ['0x3 · Delta', 'distance 2 byte'], ['0x21 · LZMA2', 'dictionary of 65536 byte']]);
    expect(field(f, 'SHA-256')!.val).toMatch(/^8A 24 FE D7 B1 72 .* · valid$/);
    // one bit of the SHA-256, then one of the data under it
    for (const o of [field(f, 'SHA-256')!.o + 9, field(f, 'Chunk 1: LZMA data')!.o + 30]) {
      const c = await load('xz/presets/filters.xz');
      c[o]! ^= 1;
      expect(field(parse(c), 'SHA-256')).toMatchObject({ bad: 'value', val: expect.stringContaining('MISMATCH') });
      expect(field(parse(c, 'tr'), 'SHA-256')!.val).toContain('UYUŞMUYOR');
      expect(verdict(c)).toBe('broken');
      expect(parse(c).tour!.some((s) => s.say.includes('The SHA-256 at') && s.say.includes('does not match: the data is damaged'))).toBe(true);
      const e = archiveEntries('XZ', c)![0]!;
      expect((await unpack(new Uint8Array(gather(c, e.data!)), e.data!, 'en')).warn).toMatch(/damaged/);
    }
    const b = parse(await load('xz/presets/blocks.xz'));
    expect(b.groups.map((g) => g.name)).toEqual(['Stream header', 'Block 1: header', 'Block 1: data', 'Block 1: check', 'Block 2: header', 'Block 2: data', 'Block 2: check', 'Index', 'Stream footer', 'Stream padding', 'Stream header 2', 'Block 3: header', 'Block 3: data', 'Index 2', 'Stream footer 2']);
    expect(field(b, 'Block 3: unpacked size')?.val).toBe('16 byte');
    expect(field(parse(await load('xz/presets/stored.xz')), 'Chunk 1: control')?.val).toBe('0x1 · stored, dictionary reset');
    for (const p of ['onethread.xz', 'archive.tar.xz', 'blocks.xz', 'filters.xz', 'stored.xz']) expect(verdict(await load('xz/presets/' + p)), p).toBe('healthy');
    const d = await load('xz/presets/damaged.xz');
    expect(field(parse(d), 'CRC-64')?.val).toBe('0x306276ACA080D79F · MISMATCH, the LZMA2 data is damaged');
    expect(verdict(d)).toBe('broken');
  });

  test('every CRC-32, size and copy that does not agree is found', async () => {
    const b = await load('xz/sample.txt.xz');
    for (const [o, name] of [[8, 'Header CRC-32'], [0x0e, 'Compressed size'], [0x10, 'Unpacked size'], [0x1c, 'Block header CRC-32'], [0xa8, 'CRC-64'], [0xb2, 'Block 1: unpadded size'], [0xb4, 'Block 1: unpacked size'], [0xb8, 'Index CRC-32'], [0xbc, 'Footer CRC-32'], [0xc0, 'Backward size'], [0xc5, 'Stream flags (copy)'], [0xc6, 'Footer signature']] as const) {
      const c = b.slice();
      c[o]! ^= 1;
      expect(field(parse(c), name)?.bad, name).toBeDefined();
      expect(verdict(c), name).toBe('broken');
    }
    // the last byte of the LZMA data: all of the text still comes out, but xz refuses the chunk
    const c = b.slice();
    c[0xa5]! ^= 0x40;
    expect(field(parse(c), 'CRC-64')?.bad).toBeDefined();
  });

  test('bytes after the last stream: padding in fours, any other number, and foreign data', async () => {
    const b = await load('xz/sample.txt.xz');
    expect(verdict(join(b, [0, 0, 0, 0]))).toBe('healthy');
    expect(field(parse(join(b, [0, 0])), 'Stream padding')?.val).toBe('2 byte · not a multiple of 4');
    expect(verdict(join(b, [0, 0]))).toBe('broken');
    const m = parse(join(b, [106, 117, 110, 107]));
    expect(field(m, 'Trailing data')).toMatchObject({ o: 200, n: 4, tail: true });
    expect(verdict(join(b, [106, 117, 110, 107]))).toBe('suspicious');
  });

  test('chunks: one that may not stand first ends the map; past the cap they are one field', () => {
    const one = [1, 0, 0, 65];
    expect(verdict(build([...one, 2, 0, 0, 66], 2))).toBe('healthy');
    for (const bad of [[2, 0, 0, 65], [...one, 3, 0, 0, 65], [...one, 0x80, 0, 0, 0, 5, 0, 0, 0, 0, 0, 0]]) {
      const b = build(bad, 1);
      const m = run(xz, b);
      expectCoverage(m, b.length);
      expect(m.fields.at(-1)!.name).toBe('Bytes after the damage');
      expect(m.fields.at(-2)!.bad).toBe('error');
    }
    const many = build(Array(5000).fill(one).flat(), 5000);
    const m = parse(many);
    expectCoverage(m, many.length);
    expect(m.err).toStartWith('Only the first 4000 LZMA2 chunks');
    expect(field(m, 'More chunks')?.val).toBe('1000 chunks, 4000 byte');
    expect(field(m, 'Block 1: unpacked size')?.bad).toBeUndefined();
    expect(verdict(many)).toBe('healthy');
  });

  test('filter properties xz refuses are damage: their size, and a start offset between two instructions', () => {
    const stored = [1, 0, 3, 1, 2, 3, 4];
    const lz = [0x21, 1, 0];
    expect(['healthy', 'broken', 'broken']).toEqual([lz, [0x21, 0, 0], [0x21, 2, 0, 0]].map((f) => verdict(build(stored, 4, f))));
    const arm = (...off: number[]) => build(stored, 4, [7, off.length, ...off, ...lz]);
    expect([arm(), arm(4, 0, 0, 0), arm(2, 0, 0, 0), arm(4, 0)].map(verdict)).toEqual(['healthy', 'healthy', 'broken', 'broken']);
    expect(field(parse(arm(2, 0, 0, 0)), 'Filter 1: properties')?.val).toBe('start offset 2 · not a multiple of 4');
  });

  test('a RISC-V filter is named, and its data is not checked or opened', () => {
    const b = build([1, 0, 0, 65], 1, [0x0b, 0, 0x21, 1, 0]);
    const m = parse(b);
    expect(field(m, 'Filter 1: ID')?.val).toBe('0xB · BCJ RISC-V');
    expect(m.fields.some((f) => f.bad)).toBe(false);
    expect(archiveEntries('XZ', b)).toMatchObject([{ path: '', no: 'LZMA2 + RISC-V' }]);
  });

  test('the Contents tab: files of a tar, of a tar in blocks or joined files, and a single file', async () => {
    const tar = await load('xz/presets/archive.tar.xz');
    expect(archiveEntries('XZ', tar)!.map((e) => [e.path, e.size, e.dir])).toEqual([['notes/', -1, true], ['notes/hello.txt', 36, false], ['notes/list.csv', 35, false]]);
    // cat a.tar.xz b.tar.xz: the second file lists too, and its entries point at its own data
    const two = join(tar, tar);
    const e = archiveEntries('XZ', two)!;
    expect(e.map((x) => x.o)).toEqual([32, 32, 32, 304, 304, 304]);
    const r = await unpack(new Uint8Array(gather(two, e[5]!.data!)), e[5]!.data!, 'en');
    expect([new TextDecoder().decode(r.b), r.warn]).toEqual(['name,size\nhello.txt,36\nlist.csv,38\n', '']);
    expect(archiveEntries('XZ', await load('xz/presets/damaged.xz'))).toMatchObject([{ path: '', size: -1 }]);
    expect(archiveEntries('XZ', tar.subarray(0, 20))).toBeNull();
    expect(['a.tar.xz', 'a.txz', 'a.TXZ', 'a.txt.xz', 'a.tgz', 'a.gz'].map(unnamed)).toEqual(['a.tar', 'a.tar', 'a.tar', 'a.txt', 'a.tar', 'a']);
  });

  test('an XZ file inside another file is found; its bare signature is not', async () => {
    const bmp = await load('bmp/sample.bmp');
    const b = await load('xz/sample.txt.xz');
    const inside = (x: Uint8Array) => (parse(x).traits ?? []).filter((t) => t.kind === 'embedded').map((t) => [t.name, t.o, t.n]);
    expect(inside(join(bmp, b, [1, 2, 3]))).toEqual([['XZ', bmp.length, b.length]]);
    expect(inside(join(bmp, b.subarray(0, 8), new Uint8Array(100).fill(7)))).toEqual([]);
  });

  test('Turkish gives the same fields and steps with Turkish names', async () => {
    for (const p of ['sample.txt.xz', 'presets/blocks.xz', 'presets/filters.xz', 'presets/damaged.xz']) {
      const b = await load('xz/' + p);
      const [en, tr] = [parse(b), parse(b, 'tr')];
      expect(tr.fields.map((f) => [f.o, f.n, f.k, f.bad])).toEqual(en.fields.map((f) => [f.o, f.n, f.k, f.bad]));
      expect(tr.tour!.map((s) => [s.o, s.n])).toEqual(en.tour!.map((s) => [s.o, s.n]));
      for (const [i, s] of en.tour!.entries()) expect(tr.tour![i]!.say).not.toBe(s.say);
      expect(tr.groups[0]!.name).toBe('Akış başlığı');
      expect(field(tr, 'Geri boyut')?.val).toBe('12 byte');
    }
  });

  test('the tour walks header, block, chunk, check, index and footer, and stops where xz does', async () => {
    const say = (b: Uint8Array) => parse(b).tour!.map((s) => s.say);
    const s = parse(await load('xz/sample.txt.xz')).tour!;
    expect(s.map((x) => [x.o, x.n])).toEqual([[0, 12], [0x0c, 20], [0x20, 6], [0xa6, 10], [0xb0, 12], [0xbc, 12]]);
    expect(s[1]!.say).toContain('(4 + 1) × 4 = 20 bytes');
    expect(s[3]!.say).toContain('135 bytes packed and 148 bytes unpacked');
    expect(say(await load('xz/presets/damaged.xz')).at(-1)).toEndWith('The CRC-64 at 0xA8 does not match: the data is damaged. xz stops here with “Compressed data is corrupt”.');
    expect(say((await load('xz/sample.txt.xz')).subarray(0, 100)).at(-1)).toContain('Unexpected end of input');
    const b = await load('xz/sample.txt.xz');
    expect(say(join(...Array(30).fill(b))).at(-1)).toBe('The streams from number 3 to 30 are read the same way. All of them give 4,440 bytes, joined in order.');
  });

  test('every truncation is broken and stays covered; mutations do not throw', async () => {
    for (const p of ['sample.txt.xz', 'presets/blocks.xz', 'presets/filters.xz']) {
      const b = await load('xz/' + p);
      for (let n = 0; n < b.length; n++) {
        const c = b.slice(0, n);
        const m = run(xz, c);
        expectCoverage(m, n);
        // a file may end after its first stream or inside the padding after it
        if (n > 5 && !(p.includes('blocks') && n >= 0x88 && n < 0x92)) expect(verdict(c), `${p} ${n}`).toBe('broken');
      }
      for (const c of mutations(b, 200)) for (const lang of ['en', 'tr'] as const) {
        const m = run(xz, c, lang);
        expectCoverage(m, c.length);
        expect(JSON.stringify(m.fields)).not.toMatch(/undefined|NaN|Infinity/);
      }
    }
  });
});
