import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { wasm } from '../src/formats/wasm';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/wasm/' + path));
/** Runs the WebAssembly parser directly, so a cut or damaged module still gets its tour. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  wasm(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
/** A copy with some bytes replaced: [offset, value] pairs. */
const poke = (b: Uint8Array, ...xs: [number, number][]) => {
  const c = b.slice();
  for (const [o, v] of xs) c[o] = v;
  return c;
};
const PRESETS = ['anatomy.wasm', 'presets/import-memory.wasm', 'presets/memory64.wasm', 'presets/object.wasm', 'presets/shared-memory.wasm'];
const HEAD = [[0, 4], [4, 4]];
const HEAD_BYTES = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('WebAssembly read-order tour', () => {
  test('sample: header, every section in order, the export add followed to body 0 and its first instruction', () => {
    const b = load('anatomy.wasm');
    expect(parse(b, 'en').tour).toEqual(tour(b));
    expect(at(b)).toEqual([...HEAD, [8, 16], [0x18, 13], [0x25, 5], [0x2a, 6], [0x30, 6], [0x33, 3], [0x36, 9], [0x3f, 18], [0x42, 6], [0x51, 3], [0x54, 9], [0x5d, 3], [0x60, 20], [0x63, 8], [0x65, 1], [0x74, 18], [0x86, 36]]);
    const s = say(b);
    expect(s[2]).toContain('0E has its top bit clear, so the size is 14');
    expect(s[2]).toContain('0xA + 14 = 0x18');
    expect(s[2]).toContain('Type 0 is 0x60, a function: (i32, i32) → (i32)');
    expect(s[3]).toContain('“env.log”, a function with signature type 1');
    expect(s[3]).toContain('the module’s own functions start at 1');
    expect(s[4]).toContain('they get indexes 1–2');
    expect(s[7]).toContain('Minimum 1 × 64 KiB = 65,536 bytes, maximum 2 × 64 KiB = 131,072 bytes');
    expect(s[10]).toContain('Follow export “add”: kind 0, a function, index 1');
    expect(s[10]).toContain('1 − 1 imported = body 0');
    expect(s[11]).toContain('Function 2 runs once the module is instantiated: 2 − 1 imported = body 1');
    expect(s[15]).toContain('Body 0 starts at 0x63, the body export “add” runs');
    expect(s[15]).toContain('Its last byte, at 0x6A, is 0B (end)');
    expect(s[16]).toBe('The first instruction, at 0x65, is 20: local.get.');
    expect(s[18]).toContain('0xAA, the end of the file');
    expect(s[18]).toContain('subsections 0 (module), 1 (functions)');
    const tr = tour(b, 'tr').map((x) => x.say);
    expect(tr[7]).toContain('Bellek 0’ın 0x33 konumundaki sınır bayraklarını oku');
    expect(tr[10]).toContain('1 − 1 içe aktarılan = code bölümündeki 0 numaralı gövde');
    same(b);
  });

  test('imported memory: no memory section, the limits read from the import, functions start at 0', () => {
    const b = load('presets/import-memory.wasm');
    expect(at(b)).toEqual([...HEAD, [8, 9], [0x11, 17], [0x20, 2], [0x22, 4], [0x26, 7], [0x2d, 10], [0x37, 9], [0x3a, 6], [0x40, 39], [0x43, 36], [0x47, 1], [0x67, 13]]);
    const s = say(b);
    expect(s[3]).toContain('“env.memory”, a memory. None is a function, so the module’s own functions start at index 0');
    expect(s[4]).toContain('Read the limits flags of the imported memory at 0x20: 0x0. Bit 0 is clear, so there is no maximum');
    expect(s[5]).toContain('the one function defined here, which gets index 0');
    expect(s[9]).toContain('0 − 0 imported = body 0');
    expect(s[11]).toContain('it declares 1 local group: 1 × i32');
    expect(s[12]).toContain('41: i32.const');
    same(b);
  });

  test('memory64: bit 2 of the limits flags, and a body that starts with i64.const', () => {
    const b = load('presets/memory64.wasm');
    expect(at(b)).toEqual([...HEAD, [8, 9], [0x11, 4], [0x15, 7], [0x1c, 6], [0x1f, 3], [0x22, 10], [0x2c, 18], [0x38, 6], [0x3e, 49], [0x41, 46], [0x45, 1], [0x6f, 13]]);
    const s = say(b);
    expect(s[6]).toContain('0x5. Bit 0 is set');
    expect(s[6]).toContain('bit 2 is set: memory64, so the limits are 64-bit LEB128 and addresses are i64');
    expect(s[12]).toContain('42: i64.const');
    same(b);
  });

  test('object: multi-byte LEB128 sizes, imported memory and table, and the linking and reloc custom sections', () => {
    const b = load('presets/object.wasm');
    expect(at(b)).toEqual([...HEAD, [8, 13], [0x15, 64], [0x31, 2], [0x55, 8], [0x5d, 13], [0x64, 6], [0x6a, 7], [0x71, 43], [0x78, 36], [0x7c, 1], [0x9c, 16], [0xac, 70], [0xf2, 27], [0x10d, 53], [0x142, 79]]);
    const s = say(b);
    expect(s[2]).toContain('87 80 80 80 00: 7 + 0 × 128 + 0 × 128² + 0 × 128³ + 0 × 128⁴ = 7');
    expect(s[3]).toContain('2 imports: 1 table, 1 memory');
    expect(s[13]).toContain('“linking”, version 2');
    expect(s[14]).toContain('“reloc.CODE”: 2 places in section 5 (code)');
    expect(s[16]).toContain('“target_features”');
    expect(s[16]).toContain('0x191, the end of the file');
    same(b);
  });

  test('shared memory: bits 0 and 1 set, a start function, and body 1 reached by skipping body 0', () => {
    const b = load('presets/shared-memory.wasm');
    expect(at(b)).toEqual([...HEAD, [8, 12], [0x14, 18], [0x23, 3], [0x26, 5], [0x2b, 7], [0x32, 15], [0x41, 9], [0x44, 6], [0x4a, 3], [0x4d, 3], [0x50, 114], [0x9e, 36], [0xa2, 1], [0xc2, 9]]);
    const s = say(b);
    expect(s[2]).toContain('Type 0 is 0x60, a function: () → ()');
    expect(s[4]).toContain('bit 1 is set: the memory is shared between threads');
    expect(s[9]).toContain('1 − 0 imported = body 1');
    expect(s[10]).toContain('Function 0 runs once the module is instantiated: 0 − 0 imported = body 0');
    expect(s[13]).toContain('Skip 1 body by its size to reach body 1 at 0x9E');
    expect(s[15]).toContain('segment 0 is passive, copied only when the code asks for it, by memory.init or');
    same(b);
  });

  test('cut short: inside the magic, the version, a section size, a section and the code', () => {
    const b = load('anatomy.wasm');
    expect(at(b.slice(0, 2))).toEqual([[0, 2]]);
    expect(last(b.slice(0, 2))).toContain('only 2 bytes long');
    expect(at(b.slice(0, 6))).toEqual([[0, 4], [4, 2]]);
    expect(last(b.slice(0, 6))).toContain('the file ends at 0x6');
    expect(at(b.slice(0, 9))).toEqual([...HEAD, [8, 1]]);
    expect(last(b.slice(0, 9))).toContain('its LEB128 size runs to the end of the file');
    expect(at(b.slice(0, 0x20)).at(-1)).toEqual([0x18, 8]);
    expect(last(b.slice(0, 0x20))).toContain('0x1A + 11 = 0x25. That is past the end of the file at 0x20');
    expect(at(b.slice(0, 0x68)).at(-1)).toEqual([0x60, 8]);
    for (const n of [0, 1, 2, 4, 6, 8, 9, 0x20, 0x45, 0x68, 0x80]) if (n) same(b.slice(0, n));
    expect(tour(new Uint8Array(0))).toEqual([]);
  });

  test('damaged: bad version, a component, sections out of order, an unknown id, bad limits, a body without end, missing code', () => {
    const b = load('anatomy.wasm');
    expect(last(poke(b, [4, 2]))).toContain('02 00 00 00 = 2. The core spec requires 1');
    expect(last(poke(b, [6, 1]))).toContain('layer 1: a component-model binary');
    expect(at(poke(b, [6, 1])).length).toBe(2);
    expect(at(poke(b, [0x2a, 2])).at(-1)).toEqual([0x2a, 1]);
    expect(last(poke(b, [0x2a, 2]))).toContain('Section 2 (import) at 0x2A comes after the function section');
    expect(last(poke(b, [0x2a, 20]))).toContain('has id 20, which is not a known section id');
    expect(last(poke(b, [0x33, 8]))).toContain('The limits flags at 0x33 are 0x8');
    expect(say(poke(b, [0x33, 2]))[7]).toContain('A shared memory must declare a maximum');
    expect(say(poke(b, [0x35, 0]))[7]).toContain('The maximum is below the minimum');
    expect(at(poke(b, [0x6a, 1])).at(-1)).toEqual([0x65, 1]);
    expect(say(poke(b, [0x6a, 1]))[15]).toContain('Its last byte, 0x1 at 0x6A, is not 0B (end)');
    // no code section: the data section moves up to 0x60, and the walk ends back at the function section
    const nocode = new Uint8Array([...b.subarray(0, 0x60), ...b.subarray(0x74, 0x86)]);
    expect(at(nocode).at(-1)).toEqual([0x25, 5]);
    expect(last(nocode)).toContain('it declared 2 functions, but no code section followed');
    for (const c of [poke(b, [4, 2]), poke(b, [0x2a, 2]), poke(b, [0x33, 8]), poke(b, [0x6a, 1]), nocode, poke(b, [0x1b, 0xff])]) same(c);
  });

  test('many custom sections are skipped in one step, and the last section keeps its own', () => {
    const xs = [0, 0x61, 0x73, 0x6d, 1, 0, 0, 0];
    for (let i = 0; i < 100; i++) xs.push(0, 2, 1, 0x61);
    const b = new Uint8Array(xs);
    expect(at(b)).toEqual([...HEAD, [8, 99 * 4], [8 + 99 * 4, 4]]);
    expect(say(b)[2]).toContain('Skip 99 custom sections from 0x8 to 0x194');
    same(b);
  });

  test('regressions: custom section errors, out-of-range indexes, oversized LEB128, two imported memories, a GC recursion group', () => {
    const mod = (...xs: number[][]) => new Uint8Array([...HEAD_BYTES, ...xs.flat()]);
    const sec = (id: number, c: number[]) => [id, c.length, ...c];
    const nm = (s: string) => [s.length, ...Array.from(s, (c) => c.charCodeAt(0))];
    // a broken name subsection does not make the module invalid: the walk goes on to the type section
    const custom = mod(sec(0, [...nm('name'), 1]), sec(1, [0]));
    expect(at(custom)).toEqual([...HEAD, [8, 8], [0x10, 3]]);
    expect(say(custom)[2]).toContain('“name”: its contents cannot be read past 0x10. Errors inside a custom section do not make the module invalid');
    expect(say(custom)[2]).not.toContain('rejects');
    // export and start name functions the module does not have
    const oob = mod(sec(1, [1, 0x60, 0, 0]), sec(3, [1, 0]), sec(7, [1, ...nm('f'), 0, 5]), sec(8, [9]), sec(10, [1, 2, 0, 0x0b]));
    expect(say(oob)[5]).toContain('= body 5 of the code section. But only 1 function is defined here, so the index is out of range');
    expect(say(oob)[6]).toContain('= body 9. But only 1 function is defined here');
    expect(tour(oob, 'tr')[5]!.say).toContain('Ama burada yalnızca 1 fonksiyon tanımlı');
    // a 5-byte size above 2³² - 1 is malformed, not a cut section
    const big = mod([1, 0xff, 0xff, 0xff, 0xff, 0x7f, 0]);
    expect(at(big)).toEqual([...HEAD, [8, 7]]);
    expect(last(big)).toContain('is not a valid u32');
    // the second imported memory’s limits are read too, so the import section stays whole
    const mm = mod(sec(2, [2, ...nm('e'), ...nm('a'), 2, 1, 1, 2, ...nm('e'), ...nm('b'), 2, 0, 1]), sec(5, [0]));
    expect(say(mm)[2]).toContain('2 imports: 2 memories');
    expect(say(mm)[3]).toContain('Read the limits flags of the first imported memory at 0x10');
    expect(at(mm).at(-1)).toEqual([0x1a, 3]);
    // a recursion group counts as one entry
    expect(say(mod(sec(1, [1, 0x4e, 2, 0x60, 0, 0, 0x60, 0, 0])))[2]).toContain('It lists 1 type (a GC recursion group counts as one)');
    expect(tour(load('presets/shared-memory.wasm'), 'tr')[13]!.say).toContain('1 gövdeyi boyutuna bakarak geç');
    for (const c of [custom, oob, big, mm]) same(c);
  });

  test('every preset: the same bytes in both languages, inside the file, under the step cap', () => {
    for (const p of PRESETS) same(load(p));
  });

  test('0x51 to 0x5D are no type forms; 0x50 is', () => {
    const mod = (f: number) => new Uint8Array([...HEAD_BYTES, 1, 2, 1, f]);
    expect(say(mod(0x51))[2]).toContain('Type 0 starts with 0x51, not a type form the spec defines');
    expect(say(mod(0x50))[2]).toContain('a GC type form');
  });
});
