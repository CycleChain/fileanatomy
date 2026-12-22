import { describe, expect, test } from 'bun:test';
import { load as compile, parseWith } from '../../scripts/check-ksy';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Model } from '../../src/core/model';
import { parse } from '../../src/formats';
import { findCode } from '../../src/view/disasm';
import { expectCoverage, field } from '../helpers';

type Seg = { type?: number; f?: number; o: number; va?: number; fs: number };
type Sec = { name?: number; type: number; f?: number; o?: number; sz?: number; lk?: number; inf?: number; va?: number };
interface Made { len: number; be?: boolean; type?: number; mach?: number; flags?: number; entry?: number; segs?: Seg[]; secs?: Sec[]; shoff?: number; phnum?: number; shnum?: number; sx?: number }

/** An ELF64 file: the header, its program headers at 64 and its section headers at `shoff`. */
function made(x: Made) {
  const b = new Uint8Array(x.len);
  const v = new DataView(b.buffer);
  const le = !x.be;
  const { segs = [], secs = [], shoff = 0 } = x;
  b.set([0x7f, 0x45, 0x4c, 0x46, 2, le ? 1 : 2, 1]);
  const u16 = (o: number, n: number) => v.setUint16(o, n, le);
  const u32 = (o: number, n: number) => v.setUint32(o, n, le);
  const u64 = (o: number, n: number) => v.setBigUint64(o, BigInt(n), le);
  u16(16, x.type ?? 2);
  u16(18, x.mach ?? 62);
  u32(20, 1);
  u64(24, x.entry ?? 0);
  u64(32, segs.length ? 64 : 0);
  u64(40, shoff);
  u32(48, x.flags ?? 0);
  [64, 56, x.phnum ?? segs.length, 64, x.shnum ?? secs.length, x.sx ?? 0].forEach((n, i) => u16(52 + 2 * i, n));
  segs.forEach((g, i) => {
    const q = 64 + 56 * i;
    u32(q, g.type ?? 1);
    u32(q + 4, g.f ?? 5);
    [g.o, g.va ?? 0, g.va ?? 0, g.fs, g.fs, 1].forEach((n, k) => u64(q + 8 + 8 * k, n));
  });
  secs.forEach((s, i) => {
    const q = shoff + 64 * i;
    u32(q, s.name ?? 0);
    u32(q + 4, s.type);
    [s.f ?? 0, s.va ?? 0, s.o ?? 0, s.sz ?? 0].forEach((n, k) => u64(q + 8 + 8 * k, n));
    u32(q + 40, s.lk ?? 0);
    u32(q + 44, s.inf ?? 0);
  });
  return b;
}
const check = (b: Uint8Array) => {
  const m = parse(b, 'en');
  const tr = parse(b, 'tr');
  expectCoverage(m, b.length);
  expect(tr.fields.map((f) => [f.o, f.n])).toEqual(m.fields.map((f) => [f.o, f.n]));
  expect((tr.tour ?? []).map((s) => [s.o, s.n])).toEqual((m.tour ?? []).map((s) => [s.o, s.n]));
  return { m, d: diagnose(m, b, translator('en')) };
};
const says = (m: Model) => m.tour!.map((s) => s.say).join('\n');
const text = (b: Uint8Array, o: number, s: string) => b.set(new TextEncoder().encode(s), o);
const ksy = async (b: Uint8Array) => parseWith(await compile(await Bun.file('samples/elf/elf.ksy').text()), b) as { body: Record<string, unknown> };

describe('elf', () => {
  test('a section with more notes than are read one by one stays mapped and healthy', () => {
    const n = 300;
    const at = 64 + 128;
    const b = made({ len: at + 20 * n, type: 1, shoff: 64, secs: [{ type: 0 }, { type: 7, o: at, sz: 20 * n }] });
    for (let i = 0; i < n; i++) b.set([4, 0, 0, 0, 4, 0, 0, 0, 1, 0, 0, 0, 0x41, 0x42, 0x43, 0, 9, 9, 9, 9], at + 20 * i);
    const { m, d } = check(b);
    expect([d.status, d.findings]).toEqual(['healthy', []]);
    expect(m.fields.filter((f) => f.name === 'n_type').length).toBe(256);
    expect(m.fields.at(-1)).toMatchObject({ name: 'More notes', n: 44 * 20 });
  });

  test('without section headers a LOAD segment past the end means the file was cut', () => {
    const whole = made({ len: 4096, segs: [{ o: 0, fs: 4096 }] });
    expect(check(whole).d.status).toBe('healthy');
    const { d } = check(whole.subarray(0, 600));
    expect([d.status, d.findings[0]!.why]).toEqual(['broken', 'cut']);
    // the only segment that runs over is past the 256 headers split into fields
    const many = made({ len: 64 + 56 * 300 + 300, type: 4, segs: Array.from({ length: 300 }, (_, i) => ({ o: 64 + 56 * 300 + i, fs: 1 })) });
    expect(check(many).d).toMatchObject({ status: 'healthy' });
    expect(check(many.subarray(0, many.length - 1)).d.status).toBe('broken');
    // a separate debug file keeps program headers for data it leaves out, but it has section headers
    expect(check(made({ len: 600, segs: [{ o: 0, fs: 4096 }], shoff: 400, secs: [{ type: 0 }, { type: 1, o: 300, sz: 100 }] })).d.status).not.toBe('broken');
  });

  test('more than 256 program headers: the rest are one field and their segments are mapped', () => {
    const n = 300;
    const at = 64 + 56 * n;
    const b = made({ len: at + 8 * n, type: 4, segs: Array.from({ length: n }, (_, i) => ({ o: at + 8 * i, fs: 8 })) }).fill(7, at);
    const { m, d } = check(b);
    expect([d.status, d.findings]).toEqual(['healthy', []]);
    expect(field(m, 'More program headers')).toMatchObject({ o: 64 + 56 * 256, n: 44 * 56 });
    expect(field(m, 'LOAD #299')).toMatchObject({ o: at + 8 * 299, n: 8 });
    expect(says(m)).toContain('the program header table, 300 × 56 bytes');
    expect(says(m)).toContain('The other 296 LOAD, INTERP and DYNAMIC entries');
  });

  test('sh_flags names every bit it knows and shows the others as hex', () => {
    const flags = [0, 0x30, 0x40, 0x403, 0x10000003, 0x32, 0x82, 0x830, 0x80000000, 7, 0x300];
    const b = made({ len: 64 + 64 * flags.length, type: 1, shoff: 64, secs: flags.map((f, i) => ({ type: i ? 8 : 0, f })) });
    expect(check(b).m.fields.filter((f) => f.name === 'sh_flags').map((f) => f.val)).toEqual(['0', 'MS', 'I', 'WAT', 'WA + 0x10000000', 'AMS', 'AL', 'MSC', '0x80000000', 'WAX', 'OG']);
  });

  test('extended numbering: section count and name table index from section header 0', async () => {
    const b = made({ len: 64 + 16 + 64 * 3 + 64, type: 1, shoff: 80, shnum: 0, sx: 0xffff, secs: [{ type: 0, sz: 3, lk: 1 }, { name: 1, type: 3, o: 272, sz: 17 }, { name: 11, type: 1, o: 296, sz: 40 }] });
    text(b, 273, '.shstrtab\0.text');
    b.fill(9, 296);
    const { m, d } = check(b);
    expect([d.status, d.findings.filter((x) => x.level !== 'info')]).toEqual(['healthy', []]);
    expect(field(m, 'e_shnum')?.val).toBe('0: 3 entries, from section header 0');
    expect(field(m, 'e_shstrndx')?.val).toBe('65535 · SHN_XINDEX: 1, from section header 0');
    expect(field(m, '.text')).toMatchObject({ o: 296, n: 40 });
    expect(says(m)).toContain('0 program headers, 3 section headers, names in section 1');
    expect(says(m)).toContain('3 section headers of 64 bytes');
    const { body } = await ksy(b);
    expect((body.sectionHeaders as { name?: string }[]).map((x) => x.name)).toEqual(['', '.shstrtab', '.text']);
    // the count is still checked against the file
    new DataView(b.buffer).setBigUint64(80 + 32, 0xffffffffffn, true);
    expect(check(b).d.status).toBe('broken');
  });

  test('extended numbering: PN_XNUM takes the program header count from section header 0', async () => {
    const b = made({ len: 64 + 56 + 64 + 8, phnum: 0xffff, segs: [{ o: 0, fs: 120 }], shoff: 120, secs: [{ type: 0, inf: 1 }] });
    const { m, d } = check(b);
    expect(d.status).toBe('healthy');
    expect(field(m, 'e_phnum')?.val).toBe('65535 · PN_XNUM: 1 entries, from section header 0');
    expect(((await ksy(b)).body.programHeaders as unknown[]).length).toBe(1);
  });

  test('e_shnum 0 is not taken for extended numbering when e_shoff points to other data', () => {
    const b = made({ len: 400, shoff: 200, segs: [{ o: 0, fs: 400 }] }).fill(5, 200);
    expect(field(check(b).m, 'e_shnum')?.val).toBe('0 entries');
  });

  test('the disassembly finds the functions of a file with extended numbering', () => {
    const plain: Made = { len: 700, entry: 0x1000, shoff: 64, sx: 0, secs: [{ type: 0 }, { type: 1, f: 6, o: 400, sz: 16, va: 0x1000 }, { type: 2, o: 432, sz: 48, lk: 3 }, { type: 3, o: 500, sz: 6 }] };
    const fill = (b: Uint8Array) => {
      const v = new DataView(b.buffer);
      v.setUint32(456, 1, true);
      b[460] = 0x12; // global function
      v.setUint16(462, 1, true);
      v.setBigUint64(464, 0x1008n, true);
      text(b, 501, 'main');
      return findCode(b)?.fns.map((f) => [f.name, f.o, f.end]);
    };
    const want = [['entry', 400, 408], ['main', 408, 416]];
    expect(fill(made(plain))).toEqual(want);
    expect(fill(made({ ...plain, shnum: 0, secs: [{ type: 0, sz: 4 }, ...plain.secs!.slice(1)] }))).toEqual(want);
  });

  test('PowerPC64 ELFv1: the entry point is a descriptor and the tour goes on to the code', () => {
    const x: Made = { len: 0x400, be: true, mach: 21, entry: 0x10000200, segs: [{ f: 5, o: 0, va: 0x10000000, fs: 0x200 }, { f: 6, o: 0x200, va: 0x10000200, fs: 0x200 }] };
    const b = made(x);
    new DataView(b.buffer).setBigUint64(0x200, 0x10000100n);
    const steps = check(b).m.tour!;
    const i = steps.findIndex((s) => s.say.includes('function descriptor'));
    expect(steps[i]).toMatchObject({ o: 0x200, n: 8 });
    expect(steps[i]!.say).toContain('hold the address of the code, 0x10000100.');
    expect(steps[i + 1]).toMatchObject({ o: 0x100, n: 16 });
    expect(steps[i + 1]!.say).toContain('= 0x100.');
    // a code address outside every segment, as in a file whose descriptor is filled in at load time
    new DataView(b.buffer).setBigUint64(0x200, 0n);
    expect(says(check(b).m)).toContain('0x0, which no LOAD segment of the file holds as stored');
    // ELFv2, and an unmarked file whose entry is in executable memory, start at the address itself
    expect(says(check(made({ ...x, flags: 2 })).m)).toContain('first instruction is at file offset 0x10000200');
    expect(says(check(made({ ...x, entry: 0x10000040 })).m)).toContain('first instruction is at file offset 0x10000040');
  });

  test('ARM and MIPS: bit 0 of the entry selects the instruction set and is not part of the address', () => {
    const at = (mach: number, entry: number) => check(made({ len: 0x400, mach, entry, segs: [{ o: 0, va: 0x8000, fs: 0x400 }] })).m.tour!.find((s) => s.say.includes('entry point'))!;
    expect(at(40, 0x8201)).toMatchObject({ o: 0x200 });
    expect(at(40, 0x8201).say).toContain('selects Thumb code, so the code is at 0x8200');
    expect(at(8, 0x8201).say).toContain('MIPS16/microMIPS');
    expect(at(40, 0x8200).say).not.toContain('Thumb');
    expect(at(62, 0x8201)).toMatchObject({ o: 0x201 });
  });

  test('hostile counts in section header 0 stay fast', () => {
    const b = made({ len: 8 << 20, phnum: 0xffff, shnum: 0, sx: 0xffff, segs: [{ o: 0, fs: 1 }], shoff: 4096, secs: [{ type: 0, sz: 2 ** 40, inf: 0xffffffff, lk: 0xffffffff }] });
    const t0 = performance.now();
    parse(b, 'en');
    findCode(b);
    expect(performance.now() - t0).toBeLessThan(3000);
  });
});
