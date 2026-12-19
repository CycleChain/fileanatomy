import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { macho } from '../src/formats/macho';
import { mutations } from './helpers';

const load = (path: string) => new Uint8Array(readFileSync(path));
const SAMPLE = 'samples/macho/hello.macho';
const OBJECT = 'samples/macho/presets/object.o';
const DYLIB = 'samples/macho/presets/libadd.dylib';
const STATIC = 'samples/macho/presets/static-x86_64.macho';
/** Runs the parser directly: fat and 32-bit files have no registry entry. */
const tour = (b: Uint8Array, lang: Lang = 'en') => {
  const B = builder(translator(lang));
  macho(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array, o: number, n: number) => Buffer.from(b.subarray(o, o + n)).toString('hex');
const ascii = (s: string, n: number) => [...s.padEnd(n, '\0')].map((c) => c.charCodeAt(0));

/** A fat file with the slices at 0x1000, 0x5000… or, with fat_arch_64 records, at the same places. */
function fat(slices: Uint8Array[], w64 = false) {
  const b = new Uint8Array(0x1000 + slices.reduce((n, s) => n + Math.ceil(s.length / 0x1000) * 0x1000, 0));
  const v = new DataView(b.buffer);
  v.setUint32(0, w64 ? 0xcafebabf : 0xcafebabe);
  v.setUint32(4, slices.length);
  let o = 0x1000;
  for (const [i, s] of slices.entries()) {
    const q = 8 + i * (w64 ? 32 : 20);
    const d = new DataView(s.buffer, s.byteOffset);
    v.setUint32(q, d.getUint32(4, true));
    v.setUint32(q + 4, d.getUint32(8, true));
    if (w64) {
      v.setBigUint64(q + 8, BigInt(o));
      v.setBigUint64(q + 16, BigInt(s.length));
    } else {
      v.setUint32(q + 8, o);
      v.setUint32(q + 12, s.length);
    }
    b.set(s, o);
    o += Math.ceil(s.length / 0x1000) * 0x1000;
  }
  return b;
}

/** A 32-bit executable: __TEXT with one section, then LC_UNIXTHREAD with the start address 0x2100 for code at file offset 0x100. */
function exec32(cpu: number, pcAt: number, words: number, le: boolean) {
  const b = new Uint8Array(0x1000);
  const v = new DataView(b.buffer);
  const put = (o: number, ...x: number[]) => x.forEach((y, i) => v.setUint32(o + i * 4, y, le));
  const thread = 16 + words * 4;
  put(0, 0xfeedface, cpu, 0, 2, 2, 124 + thread, 1);
  put(28, 1, 124);
  b.set(ascii('__TEXT', 16), 36);
  put(52, 0x2000, 0x1000, 0, 0x1000, 7, 5, 1, 0);
  b.set(ascii('__text', 16), 84);
  b.set(ascii('__TEXT', 16), 100);
  put(116, 0x2100, 8, 0x100, 2, 0, 0, 0x80000400);
  put(152, 5, thread, 1, words);
  put(168 + pcAt, 0x2100);
  b.set([0x7c, 0x3a, 0x0b, 0x78, 0x38, 0x21, 0xff, 0xfc], 0x100);
  return b;
}
const PPC = exec32(18, 0, 40, false);
const I386 = exec32(7, 40, 16, true);

describe('Mach-O read-order tour', () => {
  test('sample: header, every load command in order, then the signature, fixups, symbols and main', () => {
    const b = load(SAMPLE);
    const s = parse(b, 'en').tour!;
    expect(s.map((x) => [x.o, x.n])).toEqual([
      [0, 4], [4, 12], [16, 8], [24, 8],
      [0x20, 72], [0x68, 72], [0xb0, 240], [0x1a0, 72], [0x1e8, 32], [0x208, 24], [0x220, 80], [0x270, 32], [0x290, 72], [0x2d8, 24], [0x2f0, 56], [0x328, 32], [0x348, 16],
      [0x40d0, 20], [0x40e4, 44], [0x4000, 28], [0x4070, 48], [0x40a0, 40], [0x378, 4],
    ]);
    // the bytes each step is about
    expect(at(b, s[0]!.o, 4)).toBe('cffaedfe');
    expect(at(b, 0x270, 4)).toBe('0e000000');
    expect(at(b, 0x2d8, 4)).toBe('28000080');
    expect(at(b, 0x40d0, 4)).toBe('fade0cc0');
    expect(at(b, 0x40e4, 4)).toBe('fade0c02');
    expect(at(b, 0x40a0 + 0x1c, 5)).toBe(Buffer.from('_msg\0').toString('hex'));
    expect(at(b, s.at(-1)!.o, 4)).toBe('080c4092'); // and x8, x0, #0xf in otool -tV
    // values as otool -l prints them
    expect(s[0]!.say).toContain('64-bit Mach-O file, and every field after it is little-endian');
    expect(s[1]!.say).toContain('(ARM64), cpusubtype 0x0 and filetype 2 (MH_EXECUTE)');
    expect(s[2]!.say).toContain('ncmds 16 and sizeofcmds 824');
    expect(s[5]!.say).toContain('map 16,384 bytes from 0x0 to address 0x100000000, r-x');
    expect(s[6]!.say).toContain('__text, 20 bytes at 0x378; __cstring, 24 bytes at 0x38C; __unwind_info, 88 bytes at 0x3A4.');
    expect(s[13]!.say).toContain('main is at file offset 0x378');
    expect(s[14]!.say).toContain('/usr/lib/libSystem.B.dylib (current version 1356.0.0, compatibility version 1.0.0)');
    expect(s.at(-1)!.say).toContain('0x100000000 + 0x378 = 0x100000378, plus the slide');
  });

  test('an object file and a library end at __text, not at an entry point', () => {
    const o = tour(load(OBJECT));
    expect([o.at(-1)!.o, o.at(-1)!.n]).toEqual([0x188, 4]);
    expect(o.at(-1)!.say).toContain('An object file has no entry point');
    const d = tour(load(DYLIB));
    expect([d.at(-1)!.o, d.at(-1)!.n]).toEqual([0x320, 16]);
    expect(d.at(-1)!.say).toContain('A library has no LC_MAIN');
    expect(d.some((x) => x.say.includes('the library names itself: @rpath/libadd.dylib'))).toBe(true);
    for (const s of [o, d]) expect(s.some((x) => /kernel (maps|goes|loads)|MH_PIE/.test(x.say))).toBe(false);
  });

  test('LC_UNIXTHREAD: the start address becomes a file offset through its segment', () => {
    const s = tour(load(STATIC));
    expect([s.at(-1)!.o, s.at(-1)!.n]).toEqual([0x320, 16]);
    expect(s.at(-1)!.say).toContain('0x100000320 − 0x100000000 + 0x0 = 0x320');
    expect(s.some((x) => x.say.includes('flavor 4. rip is 0x100000320'))).toBe(true);
  });

  test('a kernel image is started by the boot loader, not by the kernel', () => {
    const b = load(STATIC).slice();
    const v = new DataView(b.buffer);
    // move every segment and the start address to the upper half, where XNU is linked
    const up = 0xffffff8000000000n;
    for (let i = 0, p = 32; i < v.getUint32(16, true); p += v.getUint32(p + 4, true), i++) {
      const cmd = v.getUint32(p, true);
      if (cmd === 0x19) v.setBigUint64(p + 24, v.getBigUint64(p + 24, true) + up, true);
      if (cmd === 5) v.setBigUint64(p + 16 + 16 * 8, v.getBigUint64(p + 16 + 16 * 8, true) + up, true);
    }
    const s = tour(b);
    expect(s[1]!.say).toContain('It is a kernel, which the boot loader starts.');
    expect(s.at(-1)!.o).toBe(0x320);
    expect(s.at(-1)!.say).toContain('Last, the code starts at 0xFFFFFF8100000320');
    expect(s.some((x) => /the kernel|The kernel/.test(x.say))).toBe(false);
    expect(tour(b, 'tr').at(-1)!.say).toContain('Son olarak kod 0xFFFFFF8100000320 adresinde başlar');
  });

  test('fat: the big-endian records, then the first slice with file offsets', () => {
    for (const w64 of [false, true]) {
      const b = fat([load(SAMPLE), load(STATIC)], w64);
      const s = tour(b);
      expect(s.slice(0, 4).map((x) => [x.o, x.n])).toEqual([[0, 4], [4, 4], [8, w64 ? 64 : 40], [0x1000, 4]]);
      expect(s[2]!.say).toContain('ARM64, 16,872 bytes at 0x1000; x86-64, 8,304 bytes at 0x6000');
      // the slice is walked as the thin file is, moved by its offset
      expect(s.slice(3).map((x) => [x.o - 0x1000, x.n])).toEqual(tour(load(SAMPLE)).map((x) => [x.o, x.n]));
      expect(s.at(-1)!.say).toContain('file offset 0x1378');
      expect(s.find((x) => x.say.includes('LC_MAIN'))!.say).toContain('0x1000 + 0x378 = 0x1378');
      expect(at(b, s.at(-1)!.o, 4)).toBe('080c4092');
    }
    const t = tour(fat([load(STATIC)]));
    expect(t.at(-1)!.o).toBe(0x1320);
    expect(t.at(-1)!.say).toContain('0x100000320 − 0x100000000 + 0x0 + 0x1000 = 0x1320');
  });

  test('fat: a slice past the end or an ar archive stops the walk there', () => {
    const b = fat([load(SAMPLE)]);
    const last = (x: Uint8Array) => {
      expect(tour(x, 'tr').map((s) => [s.o, s.n])).toEqual(tour(x).map((s) => [s.o, s.n]));
      return tour(x).at(-1)!;
    };
    expect(last(b.subarray(0, 0x800))).toMatchObject({ o: 8, n: 20, say: 'The file ends at 0x800, before this slice starts at 0x1000.' });
    const odd = b.slice();
    odd[0x1000] = 0;
    expect(last(odd)).toMatchObject({ o: 0x1000, n: 4 });
    expect(last(odd).say).toContain('starts with 00 FA ED FE, which is not a Mach-O magic');
    const few = b.slice(0, 28);
    few[7] = 5;
    expect(tour(few)[2]!.say).toContain('Only 1 of the 5 records is in the file, which ends at 0x1C.');
    expect(last(few).say).toContain('before this slice starts');
    expect(last(few.subarray(0, 20)).say).toContain('The file ends at 0x14, before the first record does.');
    // the file ends inside the slice, so it is the file that is cut
    expect(last(b.subarray(0, 0x1200)).say).toContain('load commands can be read: the file ends at 0x1200, before the list does');
    const tight = b.slice();
    new DataView(tight.buffer).setUint32(20, 0x200);
    expect(last(tight).say).toContain('load commands can be read: the slice ends at 0x200 (0x1200 in the file), before the list does');
    const a = b.slice();
    a.set(ascii('!<arch>\n', 8), 0x1000);
    expect(tour(a).at(-1)).toMatchObject({ o: 0x1000, n: 8 });
    expect(tour(a).at(-1)!.say).toContain('static library');
  });

  test('32-bit, in either byte order: 28-byte header, LC_SEGMENT, 68-byte sections', () => {
    for (const [b, reg, order] of [[PPC, 'srr0', 'big'], [I386, 'eip', 'little']] as const) {
      const s = tour(b);
      expect(s[0]!.say).toContain(`32-bit Mach-O file, and every field after it is ${order}-endian`);
      expect(s.slice(3, 7).map((x) => [x.o, x.n])).toEqual([[24, 4], [28, 56], [84, 68], [152, reg === 'eip' ? 80 : 176]]);
      expect(s[5]!.say).toContain('1 section header of 68 bytes follows: __text, 8 bytes at 0x100.');
      expect(s[6]!.say).toContain(`${reg} is 0x2100`);
      expect([s.at(-1)!.o, s.at(-1)!.n]).toEqual([0x100, reg === 'eip' ? 8 : 4]);
      expect(s.at(-1)!.say).toContain('0x2100 − 0x2000 + 0x0 = 0x100');
    }
  });

  test('a cut command list and a bad cmdsize end the walk at the command', () => {
    const b = load(SAMPLE);
    const cut = tour(b.subarray(0, 0x200)).at(-1)!;
    expect([cut.o, cut.n]).toEqual([0x1f8, 8]);
    expect(cut.say).toContain('Only 4 of the 16 load commands can be read: the file ends at 0x200');
    const c = b.slice();
    new DataView(c.buffer).setUint32(0x6c, 4, true);
    expect(tour(c).at(-1)!.o).toBe(0x68);
    expect(tour(c).at(-1)!.say).toContain('command 1 at 0x68 does not fit in sizeofcmds');
    expect(tour(b.subarray(0, 20)).at(-1)!.say).toContain('inside the 32-byte header');
  });

  test('encrypted code is not called an instruction', () => {
    const b = load(SAMPLE).slice();
    const v = new DataView(b.buffer);
    // LC_UUID is 24 bytes long, as LC_ENCRYPTION_INFO_64 is
    [0x2c, 24, 0, 0x4000, 1, 0].forEach((x, i) => v.setUint32(0x290 + i * 4, x, true));
    const s = tour(b);
    expect(s.some((x) => x.say.includes('cryptid 1: 16,384 bytes from 0x0 are encrypted'))).toBe(true);
    expect(s.at(-1)!.say).toContain('not yet instructions');
  });

  test('a long command list keeps room for the entry point', () => {
    const b = load(SAMPLE).slice();
    const v = new DataView(b.buffer);
    // 100 eight-byte commands that alternate between two kinds, so none of them share a step
    const extra = 100;
    const old = b.slice(0x20, 0x358);
    v.setUint32(0x10, 16 + extra, true);
    v.setUint32(0x14, 824 + extra * 8, true);
    for (let i = 0; i < extra; i++) [i % 2 ? 0x31 : 0xb, 8].forEach((x, k) => v.setUint32(0x20 + i * 8 + k * 4, x, true));
    b.set(old, 0x20 + extra * 8);
    const s = tour(b);
    expect(s.length).toBeLessThanOrEqual(MAX_STEPS);
    expect(s.some((x) => x.say.startsWith('The remaining load commands'))).toBe(true);
    expect(s.at(-1)!.o).toBe(0x378);
  });

  test('both languages name the same bytes, inside the file', () => {
    const files = [SAMPLE, OBJECT, DYLIB, STATIC, ...['adhoc-entitlements.macho', 'objc.macho', 'swift.macho'].map((x) => 'test/fixtures/' + x)].map(load);
    for (const b of [...files, fat([files[0]!, files[3]!]), fat([files[2]!], true), PPC, I386, files[0]!.subarray(0, 0x200)]) {
      const en = tour(b);
      const tr = tour(b, 'tr');
      expect(en.length).toBeGreaterThan(5);
      expect(en.length).toBeLessThanOrEqual(MAX_STEPS);
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      for (const [i, s] of en.entries()) {
        expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
        expect(tr[i]!.say).not.toBe(s.say);
        expect(s.say + tr[i]!.say).not.toMatch(/NaN|undefined(?!\.)|\[object/);
      }
    }
  });

  test('truncated and mutated files do not throw', () => {
    const two = fat([load(STATIC), load(OBJECT)]);
    for (const b of [load(SAMPLE), load(OBJECT), two, PPC, I386]) {
      for (let n = 0; n < Math.min(b.length, 0x500); n++) tour(b.subarray(0, n));
      for (let n = 0x500; n < b.length; n += 97) tour(b.subarray(0, n));
      const z = b === two ? 0x1400 : 0x400;
      for (const c of mutations(b.subarray(0, z), 400)) {
        const x = b.slice();
        x.set(c);
        tour(x);
      }
    }
  });
});
