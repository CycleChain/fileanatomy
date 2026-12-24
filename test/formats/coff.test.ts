import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { decoderFrom } from '../../src/client/disasm';
import { findCode, listingHtml, readListing } from '../../src/view/disasm';
import { gather } from '../../src/core/listing';
import { unpack } from '../../src/core/unpack';
import { arEntries } from '../../src/formats/ar';
import { coff, coffMatch } from '../../src/formats/coff';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.obj', ...['arm64', 'debug', 'bigobj', 'import', 'cut'].map((f) => `presets/${f}.obj`)].map((f) => 'coff/' + f);
const state = (b: Uint8Array) => diagnose(run(coff, b), b, translator('en')).status;
const all = (b: Uint8Array, name: string) => run(coff, b).fields.filter((f) => f.name === name).map((f) => f.val);
const u8 = (s: string) => new Uint8Array(Buffer.from(s, 'latin1'));

type S = { name: string; data?: Uint8Array; ch?: number; rel?: [number, number, number][]; lines?: [number, number][]; over?: boolean };
type Y = { name: string; v?: number; s?: number; type?: number; cls?: number; aux?: Uint8Array };
/** An object built from its parts, so that a test can say what is in it. */
function object(secs: S[], syms: Y[] = [], machine = 0x8664) {
  const strs: number[] = [];
  const long = (n: string) => { const o = 4 + strs.length; strs.push(...u8(n), 0); return o; };
  const heads = new Uint8Array(20 + secs.length * 40);
  const hv = new DataView(heads.buffer);
  const body: number[] = [];
  const at = () => heads.length + body.length;
  secs.forEach((s, i) => {
    const q = 20 + i * 40;
    heads.set(u8(s.name.length > 8 ? '/' + long(s.name) : s.name), q);
    const data = s.data ?? new Uint8Array(0);
    hv.setUint32(q + 16, data.length, true);
    if (data.length) hv.setUint32(q + 20, at(), true);
    for (const x of data) body.push(x);
    const rel = s.over ? [[s.rel!.length + 1, 0, 0] as [number, number, number], ...s.rel!] : (s.rel ?? []);
    if (rel.length) hv.setUint32(q + 24, at(), true);
    for (const [a, n, t] of rel) { const r = new Uint8Array(10); const v = new DataView(r.buffer); v.setUint32(0, a, true); v.setUint32(4, n, true); v.setUint16(8, t, true); body.push(...r); }
    if (s.lines) hv.setUint32(q + 28, at(), true);
    for (const [a, n] of s.lines ?? []) { const r = new Uint8Array(6); const v = new DataView(r.buffer); v.setUint32(0, a, true); v.setUint16(4, n, true); body.push(...r); }
    hv.setUint16(q + 32, s.over ? 0xffff : rel.length, true);
    hv.setUint16(q + 34, s.lines?.length ?? 0, true);
    hv.setUint32(q + 36, (s.ch ?? 0x60000020) + (s.over ? 0x1000000 : 0), true);
  });
  const sp = at();
  let count = 0;
  for (const y of syms) {
    const r = new Uint8Array(18);
    const v = new DataView(r.buffer);
    if (y.name.length > 8) v.setUint32(4, long(y.name), true); else r.set(u8(y.name));
    v.setUint32(8, y.v ?? 0, true); v.setInt16(12, y.s ?? 0, true); v.setUint16(14, y.type ?? 0, true);
    r[16] = y.cls ?? 2; r[17] = (y.aux?.length ?? 0) / 18;
    body.push(...r, ...(y.aux ?? []));
    count += 1 + r[17]!;
  }
  hv.setUint16(0, machine, true); hv.setUint16(2, secs.length, true);
  hv.setUint32(8, sp, true); hv.setUint32(12, count, true);
  const size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, 4 + strs.length, true);
  return new Uint8Array([...heads, ...body, ...size, ...strs]);
}
const code = new Uint8Array([0xe8, 0, 0, 0, 0, 0xc3]);

describe('coff', () => {
  test('sample: header, sections, a relocation, symbols and names', async () => {
    const b = await load('coff/sample.obj');
    const m = run(coff, b);
    expect(coffMatch(b)).toBe(true);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(field(m, 'Machine')?.val).toBe('0x8664 · x64 (AMD64)');
    expect(all(b, 'Name').slice(0, 6)).toEqual(['.text', '.data', '.bss', '.rdata', '.drectve', '/35 → .llvm_addrsig']);
    expect(all(b, 'SymbolTableIndex')).toEqual(['14 → count', '14 → count', '16 → label', '17 → print_number']);
    expect(all(b, 'Type').slice(0, 4)).toEqual(Array(4).fill('0x4 · REL32'));
    expect(field(m, '.drectve')?.val).toBe('/DEFAULTLIB:user32.lib');
    expect(field(m, 'Source file name')?.val).toBe('area.c');
    expect(all(b, 'CheckSum').filter((v) => /valid/.test(v))).toHaveLength(4);
    expect(state(b)).toBe('healthy');
    expect(run(coff, b, 'tr').groups[0]!.name).toBe('COFF dosya başlığı');
  });

  test('presets: recognised, covered, the same in both languages; only the cut one is broken', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(coffMatch(b)).toBe(true);
      const en = run(coff, b);
      const tr = run(coff, b, 'tr');
      expectCoverage(en, b.length);
      expect(tr.fields.map((x) => [x.o, x.n])).toEqual(en.fields.map((x) => [x.o, x.n]));
      expect(state(b)).toBe(f.endsWith('cut.obj') ? 'broken' : 'healthy');
    }
  });

  test('COMDAT selection, debug data, an import record, /bigobj', async () => {
    expect(all(await load('coff/presets/arm64.obj'), 'Selection')).toContain('2 · ANY · any copy is kept');
    expect(run(coff, await load('coff/presets/debug.obj')).fields.some((f) => /CodeView/.test(f.name) && /^4/.test(f.val))).toBe(true);
    const imp = run(coff, await load('coff/presets/import.obj'));
    expect(field(imp, 'DLL name')?.val).toBe('user32.dll');
    const big = await load('coff/presets/bigobj.obj');
    const small = await load('coff/sample.obj');
    // the same object in both layouts reads the same
    for (const n of ['SymbolTableIndex', 'SectionNumber', 'StorageClass', 'CheckSum', 'Selection', 'Source file name']) expect(all(big, n)).toEqual(all(small, n));
  });

  test('an anonymous object of /GL is named and left as one block', () => {
    const b = new Uint8Array(80).fill(7);
    b.set([0, 0, 0xff, 0xff, 1, 0, 0x64, 0x86, 0, 0, 0, 0, ...Buffer.from('38feb30ca5d9ab4dac9bd6b6222653c2', 'hex'), 48, 0, 0, 0]);
    const m = run(coff, b);
    expect(coffMatch(b)).toBe(true);
    expectCoverage(m, b.length);
    expect(field(m, 'ClassID')?.val).toContain('/GL');
    expect(m.fields.at(-1)).toMatchObject({ o: 32, n: 48 });
  });

  test('line numbers, function records and weak externals', () => {
    const fn = new Uint8Array(18); fn[0] = 4; fn[4] = 6;
    const weak = new Uint8Array(18); weak[0] = 0; weak[4] = 3;
    const b = object([{ name: '.text', data: code, lines: [[0, 0], [5, 2]] }], [{ name: 'main', s: 1, type: 0x20, aux: fn }, { name: 'maybe', cls: 105, aux: weak }, { name: '.bf', s: 1, cls: 101, aux: new Uint8Array(18) }]);
    const m = run(coff, b);
    expect(coffMatch(b)).toBe(true);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => /Linenumber/.test(f.name) && f.val === '2')).toBe(true);
    expect(m.fields.some((f) => /main/.test(f.val) && f.name === 'TagIndex')).toBe(true);
  });

  test('more than 65,535 relocations: the first record holds the count', () => {
    const rel = Array.from({ length: 70_000 }, (_, i) => [i % 2, 0, 4] as [number, number, number]);
    const b = object([{ name: '.text', data: code, rel, over: true }], [{ name: 'f', s: 1, type: 0x20 }]);
    const t0 = performance.now();
    const m = run(coff, b);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(coffMatch(b)).toBe(true);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => /70.?001/.test(f.val))).toBe(true);
    expect(state(b)).not.toBe('broken');
  });

  test('Visual C++ 6 left an optional header in import libraries; a program is refused', async () => {
    const b = object([{ name: '.idata$2', data: new Uint8Array(20), ch: 0xc0300040 }], [{ name: 'glut32', s: 1 }], 0x14c);
    const x = new Uint8Array(b.length + 224);
    x.set(b.subarray(0, 20)); x.set([0x0b, 1, 6], 20); x.set(b.subarray(20), 244);
    const v = new DataView(x.buffer);
    v.setUint16(16, 224, true); v.setUint32(8, v.getUint32(8, true) + 224, true); v.setUint32(244 + 20, v.getUint32(244 + 20, true) + 224, true);
    const m = run(coff, x);
    expect(coffMatch(x)).toBe(true);
    expectCoverage(m, x.length);
    expect(field(m, 'Optional header')).toMatchObject({ o: 20, n: 224 });
    expect(state(x)).toBe('healthy');
    x[18] = 2;
    expect(coffMatch(x)).toBe(false);
  });

  test('damage shows: a bad symbol index, a section past the end, a wrong checksum, bytes nothing points to', async () => {
    const at = async (o: number, ...v: number[]) => { const b = (await load('coff/sample.obj')).slice(); b.set(v, o); return b; };
    expect(state(await at(0x12f, 0xff))).toBe('broken');
    expect(state(await at(0x24, 0, 0x90))).toBe('broken');
    expect(state(await at(0x104, 0))).toBe('suspicious');
    expect(state(await at(0x24, 0x20))).toBe('broken');
  });

  test('a symbol past the end of its section and a last name without its zero show', () => {
    const make = (v: number, cls = 2) => object([{ name: '.text', data: code }], [{ name: 'a_long_function', s: 1, v, cls, type: 0x20 }]);
    // a label may stand right behind the last byte
    for (const [v, s] of [[0, 'healthy'], [6, 'healthy'], [7, 'broken'], [0xffffffff, 'broken']] as const) expect([v, state(make(v))]).toEqual([v, s]);
    const b = make(0);
    b[b.length - 1] = 0x41;
    expect(state(b)).toBe('suspicious');
  });

  test('old Visual C++: a checksum of another state in a section without code is no damage', async () => {
    const aux = (n: number, sum: number) => { const a = new Uint8Array(18); a[0] = n; new DataView(a.buffer).setUint32(8, sum, true); return a; };
    const make = (prod: number, sec: S, n: number) => object([sec], [{ name: '@comp.id', v: prod * 65536 + 8966, s: -1, cls: 3 }, { name: sec.name, s: 1, cls: 3, aux: aux(n, 1) }]);
    const text = { name: '.drectve', data: u8('-defaultlib:LIBC'), ch: 0x100a00 };
    expect(state(make(0x0a, text, 16))).toBe('healthy');
    expect(state(make(0x104, text, 16))).toBe('suspicious');
    expect(state(make(0x0a, { name: '.text', data: code }, 6))).toBe('suspicious');
  });

  test('members of .lib files are COFF, objects and import records alike', async () => {
    let n = 0;
    for (const f of ['windows.lib', 'import.lib']) {
      const b = new Uint8Array(readFileSync('samples/ar/presets/' + f));
      for (const e of arEntries(b)) {
        const x = (await unpack(new Uint8Array(gather(b, e.data!)), e.data!, 'en')).b;
        expect(coffMatch(x)).toBe(true);
        expect(state(x)).toBe('healthy');
        n++;
      }
    }
    expect(n).toBeGreaterThan(3);
  });

  test('the matcher refuses the samples of other formats, noise and a Wavefront model', () => {
    for (const d of readdirSync('samples')) {
      if (d === 'coff') continue;
      for (const f of readdirSync('samples/' + d, { recursive: true, withFileTypes: true })) if (f.isFile()) expect([f.name, coffMatch(new Uint8Array(readFileSync(`${f.parentPath}/${f.name}`)))]).toEqual([f.name, false]);
    }
    for (const b of [new Uint8Array(0), new Uint8Array(20), new Uint8Array([0x64, 0x86]), new Uint8Array([0x4c, 1, ...new Uint8Array(200)]), new Uint8Array(300).fill(0xff), u8('v 1 2 3\nf 1 1 1\n')]) expect(coffMatch(b)).toBe(false);
  });

  test('cuts and mutations never throw, stay covered and show no broken value', async () => {
    for (const f of FILES) {
      const b = await load(f);
      const cases = [...mutations(b, 250)];
      for (let n = 0; n < b.length; n += Math.max(1, Math.floor(b.length / 90))) cases.push(b.subarray(0, n));
      for (const x of cases) {
        coffMatch(x);
        for (const lang of ['en', 'tr'] as Lang[]) {
          const m = run(coff, x, lang);
          if (x.length) expectCoverage(m, x.length);
          for (const y of m.fields) expect(/\b(NaN|Infinity|undefined)\b/.test(`${y.name} ${y.val}`)).toBe(false);
        }
      }
      if (f === FILES[0]) for (const n of [300, 500, 700, b.length - 1]) expect([n, state(b.subarray(0, n))]).toEqual([n, 'broken']);
    }
  });

  test('hostile tables cost little', () => {
    const b = new Uint8Array(4_000_000);
    const v = new DataView(b.buffer);
    b.set([0x64, 0x86, 0xff, 0xff]);
    v.setUint32(8, 20, true); v.setUint32(12, 222_000, true);
    for (let q = 20; q + 40 <= b.length && q < 20 + 65535 * 40; q += 40) {
      b.set([0x2f, 0x34], q); // “/4”
      v.setUint32(q + 16, 3_000_000, true); v.setUint32(q + 20, 20, true); v.setUint32(q + 24, 20, true); v.setUint16(q + 32, 0xffff, true); v.setUint32(q + 36, 0x1000020, true);
    }
    for (const x of [b, b.slice().fill(0x41, 3_996_020)]) {
      const t0 = performance.now();
      coffMatch(x);
      const m = run(coff, x);
      findCode(x);
      expect(performance.now() - t0).toBeLessThan(1500);
      expectCoverage(m, x.length);
    }
  });

  test('traits: the tool behind @comp.id', () => {
    const b = object([{ name: '.text', data: code }], [{ name: '@comp.id', v: 0x0105_0000 + 0x7a5e, s: -1, cls: 3 }]);
    const B = builder(translator('en'));
    coff(b, B);
    expect(B.done(b).traits?.[0]).toMatchObject({ kind: 'compiler', o: b.length - 22, n: 18 });
  });
});

describe('disassembly of COFF', async () => {
  const { instance } = await WebAssembly.instantiate(readFileSync('wasm/target/wasm32-unknown-unknown/release/fa_disasm.wasm'));
  const decode = decoderFrom(instance);
  const lines = (b: Uint8Array, name: string) => {
    const c = findCode(b)!;
    const fn = c.fns.find((f) => f.name === name)!;
    return listingHtml(c, readListing(decode(c.arch, b.subarray(fn.o, fn.end), fn.addr, 50), fn, c.refs), b, 'en');
  };
  test('functions come from the symbols, names of targets from the relocations', async () => {
    for (const f of ['sample.obj', 'presets/bigobj.obj', 'presets/debug.obj']) {
      const b = await load('coff/' + f);
      const c = findCode(b)!;
      const _ = f.includes('debug') ? '_' : '';
      expect(c.fmt).toBe('coff');
      expect(c.fns.map((x) => x.name)).toEqual([_ + 'area', _ + 'show_area_of_room']);
      expect(lines(b, _ + 'area')).toContain(`&lt;${_}count&gt;`);
    }
    // the jump to print_number leaves the function although its distance is still 0
    expect(lines(await load('coff/sample.obj'), 'show_area_of_room')).toContain('&lt;print_number&gt;');
    expect(findCode(await load('coff/presets/arm64.obj'))?.arch).toBe('arm64');
  });
  test('a loop in one COMDAT function is not named after a function of another section with the same address', () => {
    // xor eax, eax; at 2: dec ecx; jne 2; ret, beside a section whose function starts at 2 as well
    const b = object([{ name: '.text', data: new Uint8Array([0x31, 0xc0, 0xff, 0xc9, 0x75, 0xfc, 0xc3]) }, { name: '.text', data: new Uint8Array([0x90, 0x90, 0xc3]) }], [{ name: 'loop', s: 1, type: 0x20 }, { name: 'other', s: 2, v: 2, type: 0x20 }]);
    expect(findCode(b)!.fns.map((f) => [f.name, f.addr])).toEqual([['loop', 0n], ['other', 2n]]);
    expect(lines(b, 'loop')).toContain('jne');
    expect(lines(b, 'loop')).not.toContain('other');
  });
  test('hundreds of thousands of relocations with long names cost little', () => {
    const data = new Uint8Array(200_000).fill(0x90);
    const b = object([{ name: '.text', data, over: true, rel: Array.from({ length: 200_000 }, (_, i) => [i, 0, 4]) }], [{ name: 'x'.repeat(255), s: 1, type: 0x20 }]);
    const t0 = performance.now();
    const c = findCode(b)!;
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(c.refs!(c.fns[0]!.o + 5)).toBe('x'.repeat(255));
  });
  test('an import record and damaged objects give no code and do not throw', async () => {
    expect(findCode(await load('coff/presets/import.obj'))).toBeNull();
    for (const f of FILES) for (const x of mutations(await load(f), 200)) findCode(x);
  });
});
