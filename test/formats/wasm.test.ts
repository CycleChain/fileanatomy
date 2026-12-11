import { describe, expect, test } from 'bun:test';
import { wasm } from '../../src/formats/wasm';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('wasm', () => {
  test('sections, entries and decoded values', async () => {
    const b = await load('anatomy.wasm');
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Module header',
      'type section',
      'import section',
      'function section',
      'table section',
      'memory section',
      'global section',
      'export section',
      'start section',
      'element section',
      'datacount section',
      'code section',
      'Function #1 · add',
      'Function #2 · main',
      'data section',
      'Custom section · name',
    ]);
    expect(field(m, 'Version')?.val).toBe('1 · core module');
    expect(field(m, 'Parameters')?.val).toBe('(i32, i32)');
    expect(field(m, '#0 Module name')?.val).toBe('env');
    expect(field(m, 'Item name')?.val).toBe('log');
    expect(field(m, 'Maximum')?.val).toBe('2');
    expect(field(m, 'Initial value')?.val).toBe('i32.const 1024');
    expect(field(m, '#1 Export name')?.val).toBe('memory');
    expect(field(m, 'Start function')?.val).toBe('#2');
    expect(field(m, 'Body #1 size')?.val).toBe('7 byte');
    expect(field(m, 'Locals')?.val).toBe('1 × i32');
    expect(field(m, 'Data bytes')?.val).toBe('10 byte · “hello wasm”');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish keeps offsets and translates names', async () => {
    const b = await load('anatomy.wasm');
    const en = run(wasm, b);
    const tr = run(wasm, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('Modül başlığı');
    expect(tr.groups[1]!.name).toBe('type bölümü');
    expect(field(tr, 'Sürüm')?.val).toBe('1 · çekirdek modül');
  });

  test('every truncation and 300 mutations parse without throwing', async () => {
    const b = await load('anatomy.wasm');
    for (let n = 0; n <= b.length; n++) {
      const c = b.subarray(0, n);
      expectCoverage(run(wasm, c), n);
    }
    for (const c of mutations(b, 300)) expectCoverage(run(wasm, c), c.length);
  });

  const mod = (...sections: number[][]) => new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sections.flatMap(([id, ...body]) => [id!, body.length, ...body])]);

  test('regression: typed refs, multi-byte heap types and big i64 constants decode and stay aligned', () => {
    // globals: (ref null 200) = ref.null 200; anyref = ref.null any; i64 = 2^60 + 1; i64 = -1; then an export
    const big = [0x81, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x80, 0x10];
    const b = mod(
      [6, 4, 0x63, 0xc8, 0x01, 0, 0xd0, 0xc8, 0x01, 0x0b, 0x6e, 0, 0xd0, 0x6e, 0x0b, 0x7e, 0, 0x42, ...big, 0x0b, 0x7e, 0, 0x42, 0x7f, 0x0b],
      [7, 1, 1, 0x67, 3, 0],
    );
    const m = run(wasm, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(m.fields.filter((f) => f.name.endsWith('Value type')).map((f) => f.val)).toEqual(['ref null type 200', 'anyref', 'i64', 'i64']);
    expect(m.fields.filter((f) => f.name === 'Initial value').map((f) => f.val)).toEqual(['ref.null type 200', 'ref.null any', 'i64.const 1152921504606846977', 'i64.const -1']);
    expect(field(m, '#0 Export name')?.val).toBe('g');
  });

  test('regression: a multi-memory memarg without offset or align has no stray spaces', () => {
    // i32.load memidx 1; v128.load8_lane memidx 1 lane 0; module with 2 memories
    const code = [0x00, 0x41, 0x00, 0x28, 0x42, 0x01, 0x00, 0x1a, 0x41, 0x00, 0xfd, 0x0c, ...Array(16).fill(0), 0xfd, 0x54, 0x40, 0x01, 0x00, 0x00, 0x1a, 0x0b];
    const sec = (id: number, c: number[]) => [id, c.length, ...c];
    const b = new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...sec(1, [1, 0x60, 0, 0]), ...sec(3, [1, 0]), ...sec(5, [2, 0, 1, 0, 1]), ...sec(10, [1, code.length, ...code])]);
    const names = run(wasm, b).fields.map((f) => f.name);
    expect(names).toContain('i32.load 1');
    expect(names).toContain('v128.load8_lane 1 0');
  });

  test('regression: long signatures, section and subsection caps keep the rest mapped', () => {
    // a type with 20 parameters still finds its result
    const t = run(wasm, mod([1, 1, 0x60, 20, ...Array(20).fill(0x7f), 1, 0x7e]));
    expect(field(t, 'Parameters')?.val).toBe('(' + Array(16).fill('i32').join(', ') + ', … 20)');
    expect(field(t, 'Results')?.val).toBe('(i64)');
    expect(t.fields.some((f) => f.k === 'gap')).toBe(false);

    // 10 005 empty unknown sections: the tail past MAX_SECTIONS is one field
    const many = new Uint8Array(8 + 2 * 10_005);
    many.set([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    for (let p = 8; p < many.length; p += 2) many[p] = 0x20;
    const ms = run(wasm, many);
    expectCoverage(ms, many.length);
    expect(field(ms, 'Sections')?.n).toBe(10);
    expect(ms.fields.some((f) => f.k === 'gap')).toBe(false);

    // a name section with 60 000 empty subsections: the unlisted tail is one field
    const subs = 60_000;
    const leb5 = (x: number) => [0, 1, 2, 3, 4].map((i) => (Math.floor(x / 128 ** i) & 0x7f) | (i < 4 ? 0x80 : 0));
    const names = new Uint8Array(8 + 6 + 5 + subs * 2);
    names.set([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 0, ...leb5(5 + subs * 2), 4, 0x6e, 0x61, 0x6d, 0x65]);
    const ns = run(wasm, names);
    expectCoverage(ns, names.length);
    expect(field(ns, 'More subsections (not listed)')?.n).toBe(20_000);
    expect(ns.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a 20 MB function body and a huge declared count stay fast', () => {
    const size = 20 * 1024 * 1024;
    const big = new Uint8Array(size + 16);
    big.set([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0]);
    // code section: size LEB (5 bytes), count 1, body size LEB (5 bytes), 0 locals, instructions
    const leb5 = (x: number) => [0, 1, 2, 3, 4].map((i) => ((x / 128 ** i) & 0x7f) | (i < 4 ? 0x80 : 0));
    const body = size - 20;
    big.set([10, ...leb5(body + 7), 1, ...leb5(body), 0], 8);
    const t0 = performance.now();
    const m = run(wasm, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(field(m, 'Instructions')?.n).toBe(body - 1);

    // function section declaring 2^32−1 entries, then 1 MB of type indexes: capped, the tail stays one field
    const n = 1_000_000;
    const many = new Uint8Array(19 + n);
    many.set([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 3, ...leb5(n + 5), 0xff, 0xff, 0xff, 0xff, 0x0f]);
    const t1 = performance.now();
    const mm = run(wasm, many);
    expectCoverage(mm, many.length);
    expect(field(mm, 'More entries (not listed)')?.n).toBe(n - 50_000);
    expect(performance.now() - t1).toBeLessThan(2000);
  });
});
