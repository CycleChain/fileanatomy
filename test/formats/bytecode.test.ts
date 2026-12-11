import { describe, expect, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { javaClass } from '../../src/formats/javaClass';
import { JVM } from '../../src/formats/jvm-ops';
import { wasm } from '../../src/formats/wasm';
import { FC, FD, FE, ONE } from '../../src/formats/wasm-ops';
import type { Model } from '../../src/core/model';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const fixture = async (name: string) => new Uint8Array(await Bun.file(`test/fixtures/bytecode/${name}`).arrayBuffer());
const leb = (x: number): number[] => (x < 128 ? [x] : [(x & 0x7f) | 0x80, ...leb(Math.floor(x / 128))]);
const vec = (xs: number[]) => [...leb(xs.length), ...xs];
/** A module with one type () → (), one function per body and the given raw bodies (locals included). */
const module = (bodies: number[][]) =>
  new Uint8Array([
    0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    1, ...vec([1, 0x60, 0, 0]),
    3, ...vec([...leb(bodies.length), ...bodies.map(() => 0)]),
    10, ...vec([...leb(bodies.length), ...bodies.flatMap((x) => vec(x))]),
  ]);

const T = translator('en');
/** A minimal class whose only method `m()V` carries the given code; `pool` adds constants from #4 on, `slots` of them. */
const cls = (code: number[], pool: number[] = [], slots = 0) => {
  const utf = (s: string) => [1, 0, s.length, ...[...s].map((c) => c.charCodeAt(0))];
  const len = code.length;
  return new Uint8Array([
    0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61, 0, 4 + slots, ...utf('m'), ...utf('()V'), ...utf('Code'), ...pool,
    0, 0x21, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 2, 0, 1, 0, 3,
    ...[24 + len - 12].flatMap((x) => [x >>> 24, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]),
    0, 1, 0, 1, (len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255, ...code, 0, 0, 0, 0, 0, 0,
  ]);
};
/** Field names of one wasm function group. */
const fnFields = (m: Model, i: number) => m.fields.filter((f) => m.groups[f.gi]!.name === `Function #${i}`);

/** Instruction fields of a wasm model: [file offset, mnemonic]. */
const wasmInsns = (m: Model) => m.fields.filter((f) => f.k === 'dat' && m.groups[f.gi]!.name.startsWith('Function #')).map((f) => [f.o, f.name.split(' ')[0]!] as const);
/** Instruction fields of a class model: [pc, mnemonic], all methods in file order. */
const jvmInsns = (m: Model) => m.fields.filter((f) => f.val.startsWith('pc ')).map((f) => [Number(f.val.slice(3)), f.name.split(' ')[0]!] as const);

const tmp = (name: string, b: Uint8Array) => {
  const p = join(mkdtempSync(join(tmpdir(), 'fa-bytecode-')), name);
  writeFileSync(p, b);
  return p;
};
const sh = (cmd: string[]) => Bun.spawnSync(cmd).stdout.toString();
const objdump = Bun.which('llvm-objdump');
const javap = Bun.which('javap');

/** llvm-objdump -d listing as [offset in the code section, mnemonic]; typed selects are printed as plain select here. */
const llvmListing = (path: string) =>
  [...sh([objdump!, '-d', path]).matchAll(/^\s+([0-9a-f]+):(?:\s[0-9a-f]{2})+\s*\t(\S+)/gm)].map((x) => [parseInt(x[1]!, 16), x[2]!.replace(/^\w+\.select$/, 'select').replace('ref.null_func', 'ref.null').replace(/^i\d+x\d\.(load\d+x\d)/, 'v128.$1')] as const);
/** Compares a model's wasm instructions with llvm-objdump; its offsets count from the code section payload. */
const sameAsLlvm = (m: Model, path: string) => {
  const ours = wasmInsns(m);
  const theirs = llvmListing(path);
  const delta = ours[0]![0] - theirs[0]![0];
  expect(ours.map(([o, mn]) => [o - delta, mn])).toEqual(theirs.map(([o, mn]) => [o, mn]));
};

describe('wasm disassembly', () => {
  test('anatomy.wasm: hand-checked listing with names and offsets', async () => {
    const b = await load('anatomy.wasm');
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    const fs = m.fields.filter((f) => m.groups[f.gi]!.name.startsWith('Function #') && f.k === 'dat');
    expect(fs.map((f) => [f.o, f.name, m.groups[f.gi]!.name])).toEqual([
      [0x65, 'local.get 0', 'Function #1 · add'],
      [0x67, 'local.get 1', 'Function #1 · add'],
      [0x69, 'i32.add', 'Function #1 · add'],
      [0x6a, 'end', 'Function #1 · add'],
      [0x6f, 'i32.const 42', 'Function #2 · main'],
      [0x71, 'call 0 ($log)', 'Function #2 · main'],
      [0x73, 'end', 'Function #2 · main'],
    ]);
    expect(fs[2]!.desc).toBe('i32: Adds the top two values.');
    const tr = run(wasm, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.fields.find((f) => f.name === 'i32.add')!.desc).toBe('i32: Üstteki iki değeri toplar.');
  });

  test('clang output: structured control flow, imports, constants, bulk memory, SIMD', async () => {
    const b = await fixture('ops.wasm');
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad)).toBe(false);
    const names = m.fields.map((f) => f.name);
    expect(names).toContain('br_table 4 0 1 2 3 → 0xE0, 0xC9, 0xCD, 0xD1, 0xDB');
    expect(names).toContain('call 0 ($env.ext)');
    expect(names).toContain('call_indirect (type 0)');
    expect(names).toContain('i64.const 1234567890123');
    expect(names).toContain('f64.const 0.75');
    expect(names).toContain('i64.trunc_sat_f64_s');
    expect(names).toContain('i32.extend8_s');
    expect(names).toContain('memory.copy 0 0');
    expect(names).toContain('memory.fill 0');
    expect(names).toContain('br_if 0 → 0x15D');
    expect(names).toContain('i8x16.shuffle 0 17 2 19 4 21 6 23 8 25 10 27 12 29 14 31');
    expect(names).toContain('v128.const i32x4 0x40200000 0x40200000 0x40200000 0x40200000');
    expect(names).toContain('f32.load offset=16 align=1');
    // the br_table targets are the end instructions of the enclosing blocks
    for (const at of [0xe0, 0xc9, 0xcd, 0xd1, 0xdb]) expect(m.fields.find((f) => f.o === at)?.name).toBe('end');
  });

  test.if(!!objdump)('clang output matches llvm-objdump instruction for instruction', async () => {
    const b = await fixture('ops.wasm');
    sameAsLlvm(run(wasm, b), 'test/fixtures/bytecode/ops.wasm');
    const shared = await load('wasm/presets/shared-memory.wasm');
    sameAsLlvm(run(wasm, shared), 'samples/wasm/presets/shared-memory.wasm');
  });

  // every opcode of every table, with zero immediates, in one body
  const allOps = (skip: (prefix: number, op: number) => boolean = () => false) => {
    const body: number[] = [0];
    const imm: Record<string, number[]> = { bt: [0x40], l: [0], lt: [1, 0, 0], f: [0], ci: [0, 0], ty: [0], sel: [1, 0x7f], x: [0], m: [0, 0], mi: [0], i32: [0], i64: [0], f32: [0, 0, 0, 0], f64: Array(8).fill(0), ht: [0x70], tt: [0x40, 0] };
    ONE.forEach((e, op) => e && !skip(0, op) && body.push(op, ...(imm[e[1]] ?? [])));
    FC.forEach(([, n], op) => !skip(0xfc, op) && body.push(0xfc, ...leb(op), ...Array(n).fill(0)));
    const simd: Record<string, number[]> = { m: [0, 0], ml: [0, 0, 0], v: Array(16).fill(0), s: Array(16).fill(0), n: [0] };
    FD.forEach((e, op) => e && !skip(0xfd, op) && body.push(0xfd, ...leb(op), ...(simd[e[1]] ?? [])));
    FE.forEach((e, op) => e && body.push(0xfe, ...leb(op), ...(e === 'atomic.fence' ? [0] : [0, 0])));
    return body;
  };

  test('every opcode in the tables decodes and the field count matches', () => {
    const body = allOps();
    const b = module([body]);
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad)).toBe(false);
    const count = ONE.filter(Boolean).length + FC.length + FD.filter(Boolean).length + FE.filter(Boolean).length;
    expect(wasmInsns(m)).toHaveLength(count);
    expect(count).toBeGreaterThan(500);
  });

  test.if(!!objdump)('every opcode name matches llvm-objdump', () => {
    // llvm-objdump 19 does not decode typed select, ref.func, typed function references, throw_ref, try_table, table.init, elem.drop or relaxed SIMD
    const b = module([allOps((p, op) => (p === 0 && [0x0a, 0x14, 0x15, 0x1c, 0x1f, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6].includes(op)) || (p === 0xfc && (op === 12 || op === 13)) || (p === 0xfd && op >= 0x100))]);
    sameAsLlvm(run(wasm, b), tmp('all.wasm', b));
  });

  test('garbage: a cut immediate is marked bad, an unknown opcode is one neutral field; both stop that body only', () => {
    const b = module([[0, 0x41, 5, 0xff, 0x41, 1, 0x0b], [0, 0x41, 0x80], [0, 0xfd, 0x9a, 0x01, 0x0b], [0, 0x01, 0x0b]]);
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    const bad = m.fields.filter((f) => f.bad);
    expect(bad.map((f) => [f.name, f.k])).toEqual([['i32.const · cannot decode', 'hdr']]);
    expect(m.fields.filter((f) => f.name === 'Undecoded instructions').map((f) => f.n)).toEqual([1]);
    expect(m.fields.filter((f) => f.name.startsWith('Not decoded from')).map((f) => [f.name, f.n])).toEqual([['Not decoded from 0xFF', 4], ['Not decoded from 0xFD', 4]]);
    // the next body decodes normally
    expect(m.fields.filter((f) => m.groups[f.gi]!.name === 'Function #3').map((f) => f.name)).toContain('nop');
  });

  test('every truncation and 300 mutations of ops.wasm parse without throwing', async () => {
    const b = await fixture('ops.wasm');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(wasm, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(wasm, c), c.length);
  });

  test('past the instruction budget, later bodies stay one field each', () => {
    const big = [0, ...Array(60_000).fill(0x01), 0x0b];
    const b = module([big, big, [0, 0x0b]]);
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    const insn = m.fields.filter((f) => f.name === 'nop');
    expect(insn).toHaveLength(60_000);
    const rest = m.fields.filter((f) => f.name === 'Instructions');
    expect(rest).toHaveLength(1);
    expect(m.groups[rest[0]!.gi]!.name).toBe('Function #1');
    expect(rest[0]!.desc).toContain('Not disassembled');
    // the small body after it still fits the budget
    expect(m.fields.filter((f) => m.groups[f.gi]!.name === 'Function #2').map((f) => f.name)).toEqual(['Body #2 size', 'Local declarations', 'end']);
  });
});

describe('wasm regressions', () => {
  test('exception handling decodes and GC is one neutral field: no bad field, no checksum error, later bodies decode', () => {
    const b = module([
      // try; throw 0; catch 0; catch_all; rethrow 0; end; try; delegate 0; end
      [0, 0x06, 0x40, 0x08, 0x00, 0x07, 0x00, 0x19, 0x09, 0x00, 0x0b, 0x06, 0x40, 0x18, 0x00, 0x0b],
      // block; try_table (catch 0 0) (catch_all 1); end; end; end
      [0, 0x02, 0x40, 0x1f, 0x40, 2, 0x00, 0x00, 0x00, 0x02, 0x01, 0x0b, 0x0b, 0x0b],
      [0, 0x0a, 0x0b],
      // nop; GC struct.new 0 (0xFB prefix); drop; end
      [0, 0x01, 0xfb, 0x00, 0x00, 0x1a, 0x0b],
      [0, 0x01, 0x0b],
    ]);
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad)).toBe(false);
    const d = diagnose(m, b, T);
    expect(d.findings.filter((f) => f.why === 'chk')).toEqual([]);
    expect(d.status).toBe('healthy');
    expect(fnFields(m, 0).filter((f) => f.k === 'dat').map((f) => f.name)).toEqual(['try', 'throw 0', 'catch 0', 'catch_all', 'rethrow 0', 'end', 'try', 'delegate 0', 'end']);
    const tt = fnFields(m, 1).filter((f) => f.k === 'dat');
    expect(tt.map((f) => f.name.split(' →')[0])).toEqual(['block', 'try_table (catch 0 0) (catch_all 1)', 'end', 'end', 'end']);
    // catch labels count from outside the try_table: 0 is the block, 1 the function
    expect(tt[1]!.name).toEndWith(`→ 0x${tt[3]!.o.toString(16).toUpperCase()}, 0x${tt[4]!.o.toString(16).toUpperCase()}`);
    expect(fnFields(m, 2).filter((f) => f.k === 'dat').map((f) => f.name)).toEqual(['throw_ref', 'end']);
    const gc = fnFields(m, 3).filter((f) => f.k === 'dat');
    expect(gc.map((f) => [f.name, f.n])).toEqual([['nop', 1], ['Not decoded from 0xFB', 5]]);
    expect(gc[1]!.desc).toContain('does not know');
    expect(fnFields(m, 4).filter((f) => f.k === 'dat').map((f) => f.name)).toEqual(['nop', 'end']);
    const tr = run(wasm, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(m.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.fields.find((f) => f.name.startsWith('Çözülmedi'))!.desc).toContain('bilmediği');
  });

  test('huge br_tables are charged by bytes and their text is capped', () => {
    const labels = 99_000;
    const body = [0, 0x02, 0x40, 0x41, 0, 0x0e, ...leb(labels), ...Array(labels + 1).fill(0), 0x0b, 0x0b];
    const b = module(Array(30).fill(body));
    const t0 = performance.now();
    const m = run(wasm, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
    const text = m.fields.reduce((n, f) => n + f.name.length, 0);
    expect(text).toBeLessThan(100_000);
    const bt = m.fields.filter((f) => f.name.startsWith('br_table'));
    expect(bt).toHaveLength(1);
    expect(bt[0]!.name).toContain(`… +${labels + 1 - 64} →`);
    expect(m.fields.filter((f) => f.name === 'Instructions')).toHaveLength(29);
  });

  test('float constants keep -0 and NaN payloads', () => {
    const b = module([[0, 0x43, 0, 0, 0, 0x80, 0x1a, 0x44, 0, 0, 0, 0, 0, 0, 0, 0x80, 0x1a, 0x43, 0x23, 0x01, 0xc0, 0xff, 0x1a, 0x44, 1, 0, 0, 0, 0, 0, 0xf8, 0x7f, 0x1a, 0x43, 0, 0, 0x80, 0x3f, 0x1a, 0x0b]]);
    const names = run(wasm, b).fields.map((f) => f.name);
    expect(names.filter((n) => n.includes('.const'))).toEqual(['f32.const -0', 'f64.const -0', 'f32.const -nan:0x400123', 'f64.const nan:0x8000000000001', 'f32.const 1']);
  });

  test('a branch deeper than the enclosing labels shows no target', () => {
    const m = run(wasm, module([[0, 0x0c, 0x05, 0x0b], [0, 0x02, 0x40, 0x0c, 0x01, 0x0b, 0x0b]]));
    expect(fnFields(m, 0).map((f) => f.name)).toContain('br 5 → ? (invalid depth)');
    const ok = fnFields(m, 1).filter((f) => f.k === 'dat');
    // depth 1 inside one block is the function itself: its final end
    expect(ok[1]!.name).toBe(`br 1 → 0x${ok[3]!.o.toString(16).toUpperCase()}`);
    expect(run(wasm, module([[0, 0x0c, 0x05, 0x0b]]), 'tr').fields.map((f) => f.name)).toContain('br 5 → ? (geçersiz derinlik)');
  });
});

describe('JVM regressions', () => {
  test('ldc and ldc2_w keep -0 and NaN payloads', () => {
    // #4 Float -0, #5/#6 Double -0, #7/#8 Double NaN with payload 1
    const pool = [4, 0x80, 0, 0, 0, 6, 0x80, 0, 0, 0, 0, 0, 0, 0, 6, 0x7f, 0xf8, 0, 0, 0, 0, 0, 1];
    const b = cls([0x12, 4, 0x14, 0, 5, 0x14, 0, 7, 0xb1], pool, 5);
    const m = run(javaClass, b);
    expectCoverage(m, b.length);
    expect(jvmInsns(m).map(([, mn]) => mn)).toEqual(['ldc', 'ldc2_w', 'ldc2_w', 'return']);
    const names = m.fields.map((f) => f.name);
    expect(names).toContain('ldc #4 -0');
    expect(names).toContain('ldc2_w #5 -0');
    expect(names).toContain('ldc2_w #7 nan:0x8000000000001');
  });

  test('an unknown opcode is one neutral field, not a checksum error', () => {
    for (const op of [202, 254, 255]) {
      const b = cls([0x00, op, 0x00, 0xb1]);
      const m = run(javaClass, b);
      expectCoverage(m, b.length);
      expect(m.fields.some((f) => f.bad)).toBe(false);
      expect(field(m, `Not decoded from 0x${op.toString(16).toUpperCase()}`)?.n).toBe(3);
      expect(diagnose(m, b, T).status).toBe('healthy');
    }
    // cut operands stay bad, reported as a bad value rather than a checksum
    const cut = cls([0x00, 0x11, 0x01]);
    const d = diagnose(run(javaClass, cut), cut, T);
    expect(d.findings.filter((f) => f.why === 'chk')).toEqual([]);
    expect(d.findings.map((f) => f.why)).toContain('value');
  });
});

describe('JVM disassembly', () => {
  test('Ops.class: switches with padding, wide, invokedynamic, long and double constants', async () => {
    const b = await fixture('Ops.class');
    const m = run(javaClass, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad)).toBe(false);
    const table = m.fields.filter((f) => m.groups[f.gi]!.name === 'Method · table (I)I' && f.k === 'dat' && f.name !== 'info').map((f) => f.name);
    expect(table.slice(0, 9)).toEqual(['iload_0', 'tableswitch', 'padding', 'default: 37', 'low 1', 'high 3', 'case 1: 28', 'case 2: 31', 'case 3: 34']);
    const lookup = m.fields.filter((f) => m.groups[f.gi]!.name === 'Method · lookup (I)I' && f.k === 'dat').map((f) => f.name);
    expect(lookup.slice(1, 8)).toEqual(['lookupswitch', 'padding', 'default: 42', 'npairs 3', 'case -50000: 40', 'case 7: 36', 'case 1000: 38']);
    const names = m.fields.map((f) => f.name);
    expect(names).toContain('iinc_w 277, 1000');
    expect(names).toContain('istore_w 277');
    expect(names).toContain('newarray long');
    expect(names).toContain('multianewarray #7, 2 [[I');
    expect(names).toContain('invokedynamic #38 bootstrap #0 · applyAsInt:(I)Ljava/util/function/IntUnaryOperator;');
    expect(names).toContain('ldc2_w #9 2L');
    expect(names).toContain('invokespecial #1 java/lang/Object.<init>:()V');
    expect(names).toContain('instanceof #51 java/lang/String');
    expect(names).toContain('monitorenter');
    const pad = m.fields.find((f) => f.name === 'padding')!;
    expect([pad.n, pad.val]).toEqual([2, '2 byte']);
    expect(m.fields.find((f) => f.name === 'iinc_w 277, 1000')!.desc).toStartWith('wide: ');
  });

  test.if(!!javap)('Ops.class and the class samples match javap -c instruction for instruction', async () => {
    const listing = (path: string) => [...sh([javap!, '-c', '-p', path]).matchAll(/^\s+(\d+): ([a-z]\w*)/gm)].map((x) => [Number(x[1]), x[2]!] as const);
    for (const path of ['test/fixtures/bytecode/Ops.class', 'samples/class/Anatomy.class', 'samples/class/presets/Point.class', 'samples/class/presets/Color.class', 'samples/class/presets/Shape.class', 'samples/class/presets/Counter.class']) {
      const b = new Uint8Array(await Bun.file(path).arrayBuffer());
      expect(jvmInsns(run(javaClass, b))).toEqual(listing(path));
    }
  });

  test('every opcode decodes; cut operands are marked bad, unknown opcodes are not', () => {
    expect(JVM.filter(Boolean)).toHaveLength(202);
    const garbage = cls([0x00, 0xcb, 0x00, 0x00]);
    const g = run(javaClass, garbage);
    expectCoverage(g, garbage.length);
    expect(g.fields.some((f) => f.bad)).toBe(false);
    expect(field(g, 'Not decoded from 0xCB')?.n).toBe(3);
    expect(diagnose(g, garbage, T).status).toBe('healthy');
    // sipush cut by the end of the code
    const cut = run(javaClass, cls([0x00, 0x11, 0x01]));
    expect(cut.fields.filter((f) => f.bad).map((f) => f.name)).toEqual(['sipush · cannot decode']);
    // a tableswitch whose high < low − 1 has a negative count
    const sw = run(javaClass, cls([0xaa, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 1]));
    expect(sw.fields.filter((f) => f.bad).map((f) => f.name)).toEqual(['tableswitch · cannot decode']);
  });

  test('every truncation and 300 mutations of Ops.class parse without throwing', async () => {
    const b = await fixture('Ops.class');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(javaClass, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(javaClass, c), c.length);
  });

  test('Turkish descriptions, same layout', async () => {
    const b = await fixture('Ops.class');
    const en = run(javaClass, b);
    const tr = run(javaClass, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(jvmInsns(tr)).toEqual(jvmInsns(en));
    expect(field(tr, 'dolgu')?.n).toBe(2);
    expect(tr.fields.find((f) => f.name === 'iadd')!.desc).toBe('int: Üstteki iki değeri toplar.');
    expect(en.fields.find((f) => f.name === 'iadd')!.desc).toBe('int: Adds the top two values.');
  });
});
