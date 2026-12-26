import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { gguf, ggufMatch } from '../../src/formats/gguf';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.gguf', ...['types', 'big-endian', 'version-1', 'cut'].map((f) => `presets/${f}.gguf`)].map((f) => 'gguf/' + f);
const state = (b: Uint8Array) => diagnose(run(gguf, b), b, translator('en')).status;
const of = (b: Uint8Array, group: string, name: string, lang: Lang = 'en') => {
  const m = run(gguf, b, lang);
  return m.fields.find((f) => m.groups[f.gi]!.name === group && f.name === name)?.val;
};
const steps = (b: Uint8Array, lang: Lang) => {
  const B = builder(translator(lang));
  gguf(b, B);
  return B.done(b).tour ?? [];
};

/** A version 3 little-endian file from raw parts. */
const u32 = (x: number) => { const a = new Uint8Array(4); new DataView(a.buffer).setUint32(0, x, true); return [...a]; };
const u64 = (x: number | bigint) => { const a = new Uint8Array(8); new DataView(a.buffer).setBigUint64(0, BigInt(x), true); return [...a]; };
const str = (s: string) => { const a = new TextEncoder().encode(s); return [...u64(a.length), ...a]; };
type Info = [name: string, dims: (number | bigint)[], type: number, offset: number | bigint];
function file(kv: number[][], infos: Info[], data = 0, over: { nt?: number | bigint; nk?: number | bigint; ver?: number } = {}) {
  const out = [0x47, 0x47, 0x55, 0x46, ...u32(over.ver ?? 3), ...u64(over.nt ?? infos.length), ...u64(over.nk ?? kv.length), ...kv.flat()];
  for (const [n, d, t, o] of infos) out.push(...str(n), ...u32(d.length), ...d.flatMap(u64), ...u32(t), ...u64(o));
  while (out.length % 32) out.push(0);
  return new Uint8Array([...out, ...new Uint8Array(data).fill(1)]);
}
const bad = (b: Uint8Array, name: string) => run(gguf, b).fields.filter((f) => f.name === name && f.bad).map((f) => f.val);

describe('gguf', () => {
  test('sample: header, metadata, vocabulary, tensor records and data', async () => {
    const b = await load('gguf/sample.gguf');
    const m = run(gguf, b);
    expect(ggufMatch(b)).toBe(true);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(field(m, 'Version')?.val).toBe('3 · little-endian');
    expect(field(m, 'Number of tensors')?.val).toBe('3');
    expect(of(b, 'general.architecture', 'Value')).toBe('llama');
    expect(of(b, 'general.file_type', 'Value')).toBe('15 · mostly Q4_K_M');
    expect(of(b, 'llama.attention.layer_norm_rms_epsilon', 'Value')).toBe('0.00001');
    expect(of(b, 'tokenizer.ggml.tokens', '[7]')).toBe('▁model');
    expect(of(b, 'tokenizer.ggml.scores', 'Values')).toBe('0, 0, 0, 0, -1, -2, -3, -4');
    expect(of(b, 'Tensor: token_embd.weight', 'Type')).toBe('12 · Q4_K');
    expect(of(b, 'Tensor: blk.0.attn_q.weight', 'Dimensions')).toBe('256 × 2');
    expect(m.fields.filter((f) => m.groups[f.gi]!.name === 'Tensor data').map((f) => [f.name, f.o, f.n])).toEqual([['token_embd.weight', 0x4c0, 1152], ['blk.0.attn_norm.weight', 0x940, 1024], ['blk.0.attn_q.weight', 0xd40, 544]]);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(state(b)).toBe('healthy');
    expect(run(gguf, b, 'tr').groups[0]!.name).toBe('GGUF başlığı');
  });

  test('presets: covered, the same fields and steps in both languages, and the right verdict', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(ggufMatch(b)).toBe(true);
      const en = run(gguf, b);
      expectCoverage(en, b.length);
      expect(run(gguf, b, 'tr').fields.map((x) => [x.o, x.n, x.bad])).toEqual(en.fields.map((x) => [x.o, x.n, x.bad]));
      expect(steps(b, 'tr').map((x) => [x.o, x.n])).toEqual(steps(b, 'en').map((x) => [x.o, x.n]));
      expect([f, state(b)]).toEqual([f, f.endsWith('cut.gguf') ? 'broken' : f.endsWith('version-1.gguf') ? 'suspicious' : 'healthy']);
    }
  });

  test('all value types, a big-endian file and version 1', async () => {
    const b = await load('gguf/presets/types.gguf');
    const v = (k: string, n = 'Value') => of(b, 'demo.' + k, n);
    expect(['uint8', 'int8', 'uint16', 'int16', 'uint32', 'int32', 'float32', 'bool', 'string', 'uint64', 'int64', 'float64'].map((k) => v(k))).toEqual(['200', '-5', '65535', '-300', '4000000000', '-70000', '0.1', 'true', 'Grüße, 世界', '9223372036854775809', '-1099511627776', '3.141592653589793']);
    expect(v('array_bool', 'Values')).toBe('true, false, true');
    expect(v('array_string', '[2]')).toBe('three');
    expect(of(b, 'Tensor data', 'demo.f16')).toStartWith('16 byte · F16 4×2 · 0, 1, -1, 0.5, 2');
    expect(of(b, 'Tensor data', 'demo.scalar')).toBe('4 byte · F32 scalar · 42');
    const be = await load('gguf/presets/big-endian.gguf');
    expect(field(run(gguf, be), 'Version')?.val).toBe('3 · big-endian');
    expect(of(be, 'Tensor data', 'blk.0.weight')).toStartWith('32 byte · F32 4×2 · 1, 2, 3');
    const v1 = run(gguf, await load('gguf/presets/version-1.gguf'));
    expect(field(v1, 'Number of tensors')?.n).toBe(4);
    expect(field(v1, 'Dimensions')?.val).toBe('4 × 2');
  });

  test('sizes follow the block of each type', () => {
    // [type, weights in a row, bytes]: one block each, sizes from the asserts in ggml-common.h
    for (const [type, row, n] of [[2, 32, 18], [3, 32, 20], [6, 32, 22], [7, 32, 24], [8, 32, 34], [10, 256, 84], [11, 256, 110], [12, 256, 144], [13, 256, 176], [14, 256, 210], [16, 256, 66], [17, 256, 74], [18, 256, 98], [19, 256, 50], [22, 256, 82], [23, 256, 136], [29, 256, 56], [30, 1, 2], [34, 256, 54], [35, 256, 66], [39, 32, 17], [40, 64, 36], [41, 128, 18]] as const) {
      const b = file([], [['a', [row], type, 0]], Math.ceil(n / 32) * 32);
      b.fill(0, b.length - Math.ceil(n / 32) * 32 + n);
      expect(run(gguf, b).fields.find((f) => f.name === 'a')?.n).toBe(n);
      expect([type, state(b)]).toEqual([type, 'healthy']);
    }
  });

  test('wrong offsets, types, shapes, keys and alignment are damage', () => {
    const ok: Info = ['a', [8], 0, 0];
    expect(state(file([], [ok], 32))).toBe('healthy');
    expect(bad(file([], [ok, ['b', [8], 0, 64]], 96), 'Offset')).toEqual(['64 · 32 expected']);
    expect(bad(file([], [['a', [8], 0, 5]], 64), 'Offset')).toEqual(['5 · not a multiple of 32']);
    expect(bad(file([], [['a', [8], 5, 0]], 32), 'Type')).toEqual(['5 · Q4_3 · removed from ggml']);
    expect(bad(file([], [['a', [8], 99, 0]], 32), 'Type')).toEqual(['99 · unknown type']);
    expect(bad(file([], [['a', [40], 2, 0]], 32), 'Type')[0]).toContain('does not fill blocks of 32');
    expect(state(file([], [ok, ok], 64))).toBe('broken');
    const key = [...str('general.alignment'), ...u32(4)];
    expect(state(file([[...key, ...u32(3)]], [ok], 32))).toBe('broken');
    expect(state(file([[...str('x'), ...u32(77)]], [], 0))).toBe('broken');
    expect(state(file([[...str('x'), ...u32(7), 1], [...str('x'), ...u32(7), 1]], []))).toBe('broken');
    expect(state(file([], [ok], 32, { ver: 9 }))).toBe('broken');
    // a file whose last padding is missing still opens
    const short = file([], [['a', [1], 0, 0]], 4);
    expect(run(gguf, short)).toMatchObject({ short: short.length, soft: true });
    // appended bytes are named, not a hole
    expect(run(gguf, file([], [ok], 40)).fields.at(-1)).toMatchObject({ name: 'Trailing data', n: 8, tail: true });
  });

  test('nested arrays are walked; hostile counts, lengths and shapes end quickly and in words', () => {
    const inner = [...u32(0), ...u64(2), 1, 2];
    const nested = file([[...str('n'), ...u32(9), ...u32(9), ...u64(2), ...inner, ...inner], [...str('after'), ...u32(0), 7]], []);
    expect(of(nested, 'after', 'Value')).toBe('7');
    const big = 2n ** 64n - 1n;
    const all = [
      file([], [], 64, { nt: big, nk: big }),
      file([[...str('a'), ...u32(9), ...u32(8), ...u64(big)]], [], 64),
      file([[...str('a'), ...u32(9), ...u32(4), ...u64(big)]], [], 64),
      file([[...str('a'), ...u32(9), ...u32(9), ...u64(big)]], [], 64),
      file([[...str('a'), ...u32(8), ...u64(big)]], [], 64),
      file([], [['a', [big, big, big, big], 0, big]], 64),
      file([], [['a', Array(9).fill(1), 0, 0]], 64),
      // arrays in arrays, deeper than any reader goes
      file([[...str('a'), ...u32(9), ...Array.from({ length: 200 }, () => [...u32(9), ...u64(1)]).flat()]], [], 64),
    ];
    for (const b of all) {
      const t0 = performance.now();
      const en = run(gguf, b);
      const tr = run(gguf, b, 'tr');
      expect(performance.now() - t0).toBeLessThan(2000);
      expectCoverage(en, b.length);
      expect(tr.fields.length).toBe(en.fields.length);
      expect(state(b)).toBe('broken');
      for (const s of [...en.fields, ...steps(b, 'en')].map((f) => ('say' in f ? f.say : f.val + f.desc))) expect(s).not.toMatch(/NaN|Infinity|undefined|e\+\d/);
    }
  });

  test('a vocabulary of 300,000 strings and 6000 tensors stay fast and capped', () => {
    const parts: number[] = [];
    for (let i = 0; i < 300_000; i++) parts.push(3, 0, 0, 0, 0, 0, 0, 0, 97, 98, 99);
    const kv = [...str('tokenizer.ggml.tokens'), ...u32(9), ...u32(8), ...u64(300_000)];
    const infos: Info[] = Array.from({ length: 6000 }, (_, i) => [`t${i}`, [8], 0, i * 32]);
    const head = file([kv], [], 0);
    const rest = file([], infos, 0);
    const gap = 24 + kv.length;
    const raw = new Uint8Array(gap + parts.length + rest.length);
    raw.set(head.subarray(0, gap));
    raw.set(parts, gap);
    raw.set(rest.subarray(24), gap + parts.length);
    raw.set(u64(6000), 8);
    const used = gap + parts.length + rest.length - 24;
    let end = used;
    while (!raw[end - 1] && end > used - 40) end--;
    // the last record ends with its offset, 5999 × 32 = 0x2EDE0
    const body = end + 5;
    const b = new Uint8Array(Math.ceil(body / 32) * 32 + 6000 * 32);
    b.set(raw.subarray(0, body));
    const t0 = performance.now();
    const m = run(gguf, b);
    expect(performance.now() - t0).toBeLessThan(5000);
    expectCoverage(m, b.length);
    expect(m.fields.length).toBeLessThan(25_000);
    expect(m.fields.find((f) => f.name === 'More strings')?.val).toContain('299,960 strings, [40] to [299999]');
    expect(m.fields.find((f) => f.name === 'More tensor records')?.val).toContain('4,000 tensors');
    expect(m.fields.find((f) => f.name === 'More tensors')?.val).toBe('32000 byte · 1,000 tensors');
    expect(state(b)).toBe('healthy');
  });

  test('truncated and changed files never throw, are covered and are not called healthy when cut', async () => {
    for (const f of FILES.slice(0, 4)) {
      const b = await load(f);
      for (let n = 4; n < b.length; n += f.endsWith('sample.gguf') && n > 1300 ? 97 : 1) {
        const c = b.subarray(0, n);
        const m = run(gguf, c);
        expectCoverage(m, n);
        expect([f, n, state(c) === 'healthy']).toEqual([f, n, false]);
      }
      for (const c of mutations(b, 400)) {
        const m = run(gguf, c);
        expectCoverage(m, c.length);
        for (const x of m.fields) expect(x.val).not.toMatch(/undefined|NaN(?! \()|Infinity/);
        expect(run(gguf, c, 'tr').fields.length).toBe(m.fields.length);
      }
    }
  });

  test('names with a zero byte, bytes between tensors and faults past the shown records are reported', () => {
    expect(state(file([], [['a', [8], 0, 0]], 32))).toBe('healthy');
    expect(state(file([], [['a\0', [8], 0, 0]], 32))).toBe('broken');
    expect(state(file([[...str('k\0'), ...u32(0), 1]], [['a', [8], 0, 0]], 32))).toBe('broken');
    expect(run(gguf, file([], [['a', [8], 0, 0], ['b', [8], 0, 96]], 128)).fields.filter((f) => f.name === 'Hole').map((f) => f.n)).toEqual([64]);
    const many = (at: number) => file([], Array.from({ length: 2100 }, (_, i): Info => ['t' + i, [8], i === at ? 99 : 0, i * 32]), 2100 * 32);
    expect(state(many(-1))).toBe('healthy');
    expect(bad(many(2050), 'More tensor records')[0]).toContain('100 tensors · 1 not valid');
  });

  test('a false count over zeros ends soon', () => {
    const b = new Uint8Array(3_000_000);
    b.set(file([], [], 0, { nt: (1n << 64n) - 1n }).subarray(0, 24));
    const t0 = performance.now();
    expect(state(b)).toBe('broken');
    expect(performance.now() - t0).toBeLessThan(1500);
  });

  test('text that starts with the letters is not a GGUF file', () => {
    expect(ggufMatch(new TextEncoder().encode('GGUF is a file format'))).toBe(false);
    expect(ggufMatch(new TextEncoder().encode('GGML'))).toBe(false);
  });
});
