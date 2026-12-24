import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { gather, unnamed } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { lzma, lzmaEntries, lzmaMatch } from '../../src/formats/lzma';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const join = (...a: (Uint8Array | number[])[]) => Uint8Array.from(a.flatMap((x) => [...x]));
const verdict = (b: Uint8Array) => diagnose(run(lzma, b), b, translator('en')).status;
const last = (b: Uint8Array) => run(lzma, b).fields.at(-1)!;
const PRESETS = ['known-size.lzma', 'archive.tar.lzma', 'numbers.bin.lzma'];
const FF = Array(8).fill(255);
const FAR = 'XQAgAAD//////////wAmFoW8RLUHpB2la2b5KdyW0gwUcy1yONFzv2GDvR3/VZKwRbx+ouszwBRCGLvmLU21BlmBf//5VGIA';
/** What xz makes of nothing. */
const EMPTY = Uint8Array.of(0x5d, 0, 0, 0x80, 0, ...FF, 0, 0x83, 0xff, 0xfb, 0xff, 0xff, 0xc0, 0, 0, 0);

describe('lzma', () => {
  test('sample: the header, the range coder and the data', async () => {
    const b = await load('lzma/sample.txt.lzma');
    const m = run(lzma, b);
    expect(lzmaMatch(b)).toBe(true);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual(['Header', 'Compressed data']);
    expect(m.fields.map((f) => [f.o, f.n, f.name, f.val])).toEqual([
      [0, 1, 'LZMA properties', '0x5D · lc 3, lp 0, pb 2'],
      [1, 4, 'Dictionary size', '8388608 byte'],
      [5, 8, 'Unpacked size', 'not known, an end marker closes the data'],
      [13, 1, 'First byte of the range coder', '00'],
      [14, 127, 'LZMA data', '127 byte · unpacks to 138 byte, no checksum to compare'],
    ]);
    expect(verdict(b)).toBe('healthy');
  });

  test('presets: a known size, a tar, other settings and damage', async () => {
    for (const p of PRESETS) {
      const b = await load('lzma/presets/' + p);
      expect([p, lzmaMatch(b), verdict(b)]).toEqual([p, true, 'healthy']);
    }
    expect(field(run(lzma, await load('lzma/presets/known-size.lzma')), 'Unpacked size')?.val).toBe('138 byte');
    const m = run(lzma, await load('lzma/presets/numbers.bin.lzma'));
    expect([field(m, 'LZMA properties')?.val, field(m, 'Dictionary size')?.val]).toEqual(['0x6C · lc 0, lp 2, pb 2', '4096 byte']);
    const d = await load('lzma/presets/damaged.lzma');
    expect(last(d)).toMatchObject({ val: '127 byte · DAMAGED, 83 byte came out', bad: 'error' });
    expect([lzmaMatch(d), verdict(d)]).toEqual([true, 'broken']);
    expect(last(await load('lzma/presets/unnoticed.lzma')).val).toEndWith('no checksum to compare');
  });

  test('a changed bit in the data is found, the last bytes too; the four that only change the first letter are not, in xz either', async () => {
    for (const p of ['sample.txt.lzma', 'presets/known-size.lzma']) {
      const b = await load('lzma/' + p);
      const missed: number[][] = [];
      for (let i = 13; i < b.length; i++) for (let k = 0; k < 8; k++) {
        const c = b.slice();
        c[i]! ^= 1 << k;
        if (verdict(c) !== 'broken') missed.push([i, k]);
      }
      expect(missed).toEqual([[14, 0], [14, 1], [14, 2], [15, 7]]);
    }
  });

  test('a size in the header that the data does not have', async () => {
    const b = await load('lzma/presets/known-size.lzma');
    for (const n of [137, 139]) {
      const c = b.slice();
      c[5] = n;
      expect(verdict(c), String(n)).toBe('broken');
    }
    // the size and an end marker together, which xz has read since 5.2.6
    const s = (await load('lzma/sample.txt.lzma')).slice();
    s.set([138, 0, 0, 0, 0, 0, 0, 0], 5);
    expect([lzmaMatch(s), verdict(s)]).toEqual([true, 'healthy']);
  });

  test('a copy from further back than the dictionary size in the header is damage, as it is for xz', async () => {
    // made by xz --format=lzma --lzma1=dict=8KiB: the letters “LZMA”, 4996 zeros, and the same again
    const b = Uint8Array.from(atob(FAR), (c) => c.charCodeAt(0));
    expect([verdict(b), last(b).val]).toEqual(['healthy', `${b.length - 14} byte · unpacks to 10000 byte, no checksum to compare`]);
    const c = b.slice();
    c[2] = 0x10; // 4 KiB
    expect([lzmaMatch(c), verdict(c)]).toEqual([true, 'broken']);
  });

  test('bytes after the data are trailing: xz reads one stream', async () => {
    const b = await load('lzma/sample.txt.lzma');
    for (const more of [[0, 0, 0, 0], [...b]]) {
      const c = join(b, more);
      const m = run(lzma, c);
      expectCoverage(m, c.length);
      expect(field(m, 'Trailing data')).toMatchObject({ o: b.length, n: more.length, tail: true, bad: 'warn' });
      expect([lzmaMatch(c), verdict(c)]).toEqual([true, 'suspicious']);
    }
  });

  test('an empty file, and headers xz refuses', () => {
    expect([lzmaMatch(EMPTY), verdict(EMPTY), last(EMPTY).val]).toEqual([true, 'healthy', '9 byte · unpacks to 0 byte, no checksum to compare']);
    expect(lzmaEntries(EMPTY)).toEqual([{ path: '', size: 0, o: 0, dir: false, no: 'empty' }]);
    const with_ = (o: number, ...v: number[]) => {
      const c = EMPTY.slice();
      c.set(v, o);
      return c;
    };
    const bad = [with_(0, 225), with_(0, 5 + 9), with_(1, 1), with_(1, 0, 8), with_(1, 0, 0x50, 0), with_(12, 0), with_(13, 1)];
    for (const b of bad) {
      expect(lzmaMatch(b), String([...b])).toBe(false);
      expect(verdict(b), String([...b])).toBe('broken');
      expectCoverage(run(lzma, b), b.length);
    }
    // 2^n + 2^(n-1), and all bits set
    for (const d of [[0, 0, 0x60, 0], [255, 255, 255, 255]]) expect([lzmaMatch(with_(1, ...d)), verdict(with_(1, ...d))]).toEqual([true, 'healthy']);
  });

  test('other data that has such a header is not taken for LZMA', () => {
    expect(lzmaMatch(new Uint8Array(100))).toBe(false);
    // little-endian numbers: a table of weights, and a MATLAB 4 matrix with one row and the name “weights.....”
    expect(lzmaMatch(Uint8Array.of(0x36, 0, 0, 0, 2, ...Array(100).fill(0)))).toBe(false);
    expect(lzmaMatch(Uint8Array.of(0, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 12, 0, 0, 0, ...Array(60).fill(0x61)))).toBe(false);
    expect(lzmaMatch(EMPTY.subarray(0, 17))).toBe(false);
  });

  test('the Contents tab: the files of a tar and a single file', async () => {
    const tar = await load('lzma/presets/archive.tar.lzma');
    const e = lzmaEntries(tar)!;
    expect(e.map((x) => [x.path, x.size, x.dir, x.o])).toEqual([['notes/', -1, true, 13], ['notes/hello.txt', 36, false, 13], ['notes/list.csv', 35, false, 13]]);
    const open = async (b: Uint8Array, x: NonNullable<(typeof e)[number]['data']>) => {
      const r = await unpack(new Uint8Array(gather(b, x)), x, 'en');
      return [new TextDecoder().decode(r.b), r.warn];
    };
    expect(await open(tar, e[2]!.data!)).toEqual(['name,size\nhello.txt,36\nlist.csv,38\n', '']);
    for (const p of ['sample.txt.lzma', 'presets/known-size.lzma']) {
      const b = await load('lzma/' + p);
      for (const c of [b, join(b, [1, 2, 3])]) {
        const [one] = lzmaEntries(c)!;
        expect(one).toMatchObject({ path: '', size: 138, o: 0 });
        const [text, warn] = await open(c, one!.data!);
        expect([text!.length, text!.slice(0, 12), warn]).toEqual([138, 'File Anatomy', '']);
      }
    }
    const d = await load('lzma/presets/damaged.lzma');
    const [x] = lzmaEntries(d)!;
    expect(x).toMatchObject({ path: '', size: -1 });
    expect((await open(d, x!.data!))[1]).toStartWith('The compressed data is damaged or cut short');
    // a tar in a damaged stream: its files list, marked, as nothing tells which of them are whole
    const t = tar.slice();
    t[t.length - 1]! ^= 1;
    expect(lzmaEntries(t)!.map((y) => [y.path, y.data?.torn])).toEqual([['notes/', undefined], ['notes/hello.txt', true], ['notes/list.csv', true]]);
    expect((await open(t, lzmaEntries(t)![1]!.data!))[1]).toStartWith('The LZMA stream it is in is damaged or cut short and has no checksum');
    // most damage near the end looks like a cut, so a cut stream says the same
    const cut = lzmaEntries(tar.slice(0, -2))!;
    expect((await open(tar.slice(0, -2), cut[1]!.data!))[1]).toStartWith('The LZMA stream it is in is damaged or cut short');
    expect(['a.tar.lzma', 'a.tlz', 'a.TLZ', 'a.txt.lzma', 'lzma'].map(unnamed)).toEqual(['a.tar', 'a.tar', 'a.tar', 'a.txt', 'lzma']);
  });

  test('Turkish gives the same fields and steps with Turkish names', async () => {
    const b = await load('lzma/sample.txt.lzma');
    for (const c of [b, await load('lzma/presets/known-size.lzma'), await load('lzma/presets/damaged.lzma'), b.subarray(0, 60), b.subarray(0, 9), join(b, [1])]) {
      const [en, tr] = [run(lzma, c), run(lzma, c, 'tr')];
      expect(tr.fields.map((f) => [f.o, f.n, f.k, f.bad])).toEqual(en.fields.map((f) => [f.o, f.n, f.k, f.bad]));
      expect(tr.groups[0]!.name).toBe('Başlık');
      for (const [i, f] of en.fields.entries()) expect(tr.fields[i]!.desc).not.toBe(f.desc);
    }
    expect(last(b.subarray(0, 60)).val).toBe('46 byte · cut, 44 byte came out');
    expect(run(lzma, await load('lzma/presets/damaged.lzma'), 'tr').fields.at(-1)!.val).toBe('127 byte · BOZUK, 83 byte çıktı');
  });

  test('every truncation is broken and stays covered; mutations do not throw', async () => {
    for (const p of ['sample.txt.lzma', 'presets/known-size.lzma']) {
      const b = await load('lzma/' + p);
      for (let n = 0; n < b.length; n++) {
        const c = b.slice(0, n);
        expectCoverage(run(lzma, c), n);
        if (n) expect(verdict(c), `${p} ${n}`).toBe('broken');
      }
      for (const c of mutations(b, 300)) for (const lang of ['en', 'tr'] as const) {
        const m = run(lzma, c, lang);
        expectCoverage(m, c.length);
        lzmaEntries(c);
        expect(JSON.stringify(m.fields)).not.toMatch(/undefined|NaN|Infinity/);
      }
    }
  });
});

describe('tour', () => {
  test('header, range coder, data, and what follows', async () => {
    const b = await load('lzma/sample.txt.lzma');
    const { builder } = await import('../../src/core/model');
    const tour = (c: Uint8Array, lang: 'en' | 'tr' = 'en') => {
      const B = builder(translator(lang));
      lzma(c, B);
      return B.done(c).tour!;
    };
    const s = tour(join(b, [1, 2]));
    expect(s.map((x) => [x.o, x.n])).toEqual([[0, 13], [13, 5], [14, 127], [141, 2]]);
    expect(s[0]!.say).toContain('5D gives lc 3, lp 0 and pb 2, the dictionary takes 8,388,608 bytes, and the unpacked size is left open: eight FF bytes.');
    expect(s[2]!.say).toStartWith('Decode the 128 bytes into 138 bytes, until the end marker');
    expect(tour(b.subarray(0, 60)).at(-1)!.say).toContain('Unexpected end of input');
    expect(tour(b.subarray(0, 9)).at(-1)!.say).toContain('Unexpected end of input');
    expect(tour(await load('lzma/presets/damaged.lzma')).at(-1)!.say).toContain('Compressed data is corrupt');
    for (const c of [b, join(b, [1]), b.subarray(0, 60)]) {
      const [en, tr] = [tour(c), tour(c, 'tr')];
      expect(tr.map((x) => [x.o, x.n])).toEqual(en.map((x) => [x.o, x.n]));
      for (const [i, x] of en.entries()) expect(tr[i]!.say).not.toBe(x.say);
    }
  });
});
