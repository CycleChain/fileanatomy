import { describe, expect, test } from 'bun:test';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import type { Lang } from '../../src/core/i18n';
import { builder } from '../../src/core/model';
import { safetensors, safetensorsMatch } from '../../src/formats/safetensors';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.safetensors', ...['lora', 'types', 'hole', 'cut'].map((f) => `presets/${f}.safetensors`)].map((f) => 'safetensors/' + f);
const state = (b: Uint8Array) => diagnose(run(safetensors, b), b, translator('en')).status;
const steps = (b: Uint8Array, lang: Lang) => {
  const B = builder(translator(lang));
  safetensors(b, B);
  return B.done(b).tour ?? [];
};
/** A file from its header text and the size of its data. */
function file(json: string, data = 0, n?: bigint) {
  const h = new TextEncoder().encode(json);
  const b = new Uint8Array(8 + h.length + data);
  new DataView(b.buffer).setBigUint64(0, n ?? BigInt(h.length), true);
  b.set(h, 8);
  return b;
}
const T = (name: string, a: number, z: number, shape: unknown = [z - a], dtype = 'U8') => `"${name}":{"dtype":"${dtype}","shape":${JSON.stringify(shape)},"data_offsets":[${a},${z}]}`;
const bad = (b: Uint8Array) => run(safetensors, b).fields.filter((f) => f.bad).map((f) => `${f.name}: ${f.val}`);

describe('safetensors', () => {
  test('sample: length, JSON header, tensors and data', async () => {
    const b = await load('safetensors/sample.safetensors');
    const m = run(safetensors, b);
    expect(safetensorsMatch(b)).toBe(true);
    expect(m.err).toBe('');
    expectCoverage(m, b.length);
    expect(m.fields[0]).toMatchObject({ n: 8, val: '376 byte' });
    expect(field(m, 'format')?.val).toBe('pt');
    expect(m.fields.filter((f) => f.name === 'dtype').map((f) => f.val)).toEqual(['I64', 'F32', 'F16', 'BOOL']);
    expect(m.fields.filter((f) => f.name === 'shape').map((f) => f.val)).toEqual(['[1, 8]', '[8, 16]', '[16, 16]', '[4, 4]']);
    expect(m.fields.filter((f) => m.groups[f.gi]!.name === 'Tensor data').map((f) => [f.name, f.o, f.n])).toEqual([['model.position_ids', 0x180, 64], ['model.embed_tokens.weight', 0x1c0, 512], ['model.layers.0.mlp.weight', 0x3c0, 512], ['model.layers.0.mask', 0x5c0, 16]]);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(state(b)).toBe('healthy');
    expect(run(safetensors, b, 'tr').groups[0]!.name).toBe('Başlık uzunluğu');
  });

  test('presets: covered, the same fields and steps in both languages, and the right verdict', async () => {
    for (const f of FILES) {
      const b = await load(f);
      expect(safetensorsMatch(b)).toBe(true);
      const en = run(safetensors, b);
      expectCoverage(en, b.length);
      expect(run(safetensors, b, 'tr').fields.map((x) => [x.o, x.n, x.bad])).toEqual(en.fields.map((x) => [x.o, x.n, x.bad]));
      expect(steps(b, 'tr').map((x) => [x.o, x.n])).toEqual(steps(b, 'en').map((x) => [x.o, x.n]));
      expect([f, state(b)]).toEqual([f, /cut|hole/.test(f) ? 'broken' : 'healthy']);
    }
    const types = run(safetensors, await load('safetensors/presets/types.safetensors'));
    expect(field(types, 'counts')).toBeDefined();
    expect(types.fields.find((f) => f.k === 'dat' && f.name === 'step')?.val).toBe('8 byte · F64 scalar · 0.001');
    expect(field(types, 'Padding')?.val).toBe('4 byte');
    expect(field(run(safetensors, await load('safetensors/presets/hole.safetensors')), 'Hole')?.val).toBe('32 byte');
  });

  test('what the library refuses is damage, and says why', () => {
    expect(state(file(`{${T('a', 0, 4)},${T('b', 4, 6)}}  `, 6))).toBe('healthy');
    expect(state(file('{}'))).toBe('healthy');
    // members in another order, with white space and escapes
    expect(state(file('{ "a\\"b" : { "data_offsets" : [ 0 , 2 ] , "shape" : [ 2 ] , "dtype" : "I8" } }', 2))).toBe('healthy');
    expect(bad(file(`{${T('a', 0, 4, [2])}}`, 4))).toEqual(['data_offsets: [0, 4] · 4 byte · type and shape need 2 bytes']);
    expect(bad(file(`{${T('a', 0, 4, [4], 'X9')}}`, 4))[0]).toBe('dtype: X9 · unknown type');
    expect(bad(file(`{${T('a', 0, 4)},${T('b', 2, 6)}}`, 6))).toEqual(['data_offsets: [2, 6] · 4 byte · starts inside another tensor', 'b: 2 byte · U8 4 · lies over the tensor before']);
    // the same place twice, and an empty tensor in the middle of another one
    expect(bad(file(`{${T('a', 0, 4)},${T('b', 0, 4)}}`, 4))).toEqual(['data_offsets: [0, 4] · 4 byte · starts inside another tensor']);
    expect(bad(file(`{${T('a', 0, 4)},${T('e', 2, 2, [0])}}`, 4))).toEqual(['data_offsets: [2, 2] · 0 byte · starts inside another tensor']);
    expect(state(file(`{${T('a', 0, 4)},${T('e', 4, 4, [0])}}`, 4))).toBe('healthy');
    // text after a value, and numbers the library does not take for whole ones
    expect(state(file(`{${T('a', 0, 1)}x,${T('b', 1, 2)}}`, 2))).toBe('broken');
    expect(state(file('{"a":{"dtype":"U8","shape":[1.0],"data_offsets":[0,1]}}', 1))).toBe('broken');
    expect(state(file('{"a":{"dtype":"U8","x":zz,"shape":[1],"data_offsets":[0,1]}}', 1))).toBe('broken');
    expect(bad(file(`{"__metadata__":{"n":"5","n":"6"},${T('a', 0, 1)}}`, 1))).toEqual(['n: given twice · 6']);
    expect(bad(file(`{${T('a', 0, 4)}}`, 9))).toEqual(['Data after the last tensor: 5 byte']);
    expect(bad(file(`{${T('a', 0, 2)},${T('a', 2, 4)}}`, 4))).toEqual(['Name: a · given twice']);
    expect(bad(file('{"a":{"dtype":"U8"}}'))[0]).toBe('Name: a · without shape, data_offsets');
    expect(bad(file(`{"__metadata__":{"n":5},${T('a', 0, 1)}}`, 1))).toEqual(['n: not a string']);
    expect(bad(file(`{${T('a', 0, 1)}} x`, 1))).toEqual(['Not JSON: 1 byte']);
    expect(state(file(`{${T('a', 0, 1)},}`, 1))).toBe('broken');
    for (const x of ['{', '{ ', '{"a"', '{"a":', '{"a":{', `{${T('a', 0, 0)}`, `{${T('a', 0, 0)},`, '{"a":{"dtype":"U']) expect([x, state(file(x))]).toEqual([x, 'broken']);
    expect(bad(file('{"a":{}}', 0, 200_000_000n))[0]).toContain('over the limit of 100 MB');
    // sub-byte types: 4 values of 6 bits are 3 bytes, 1 value is not a whole byte
    expect(state(file(`{${T('a', 0, 3, [4], 'F6_E2M3')}}`, 3))).toBe('healthy');
    expect(bad(file(`{${T('a', 0, 1, [1], 'F4')}}`, 1))[0]).toContain('a part of a byte');
    const latin = file(`{${T('é', 0, 1)}}`, 1);
    latin[10] = 0xff;
    expect(state(latin)).toBe('broken');
  });

  test('hostile headers end quickly and in words', () => {
    const deep = '['.repeat(200_000);
    const files = [
      file(`{"a":{"dtype":${deep}${']'.repeat(200_000)}}}`),
      file(`{"a":{"dtype":${deep}`),
      file(`{"a":{"shape":[1e308,1e308],"dtype":"F64","data_offsets":[0,1e300]}}`, 3),
      file(`{${T('a', 0, 9007199254740991, [9007199254740991, 9007199254740991])}}`, 3),
      file(`{"a":{"dtype":"${'x'.repeat(100_000)}`),
      file('{"a":{' + '"k":1,'.repeat(100_000) + '"z":1}}'),
      file(`{"a":{"dtype":null,"shape":null,"data_offsets":null},"b":{"constructor":1},"toString":5}`),
    ];
    for (const b of files) {
      const t0 = performance.now();
      const en = run(safetensors, b);
      expect(performance.now() - t0).toBeLessThan(2000);
      expectCoverage(en, b.length);
      expect(run(safetensors, b, 'tr').fields.length).toBe(en.fields.length);
      expect(state(b)).toBe('broken');
      for (const s of [...en.fields, ...steps(b, 'en')].map((f) => ('say' in f ? f.say : f.val + f.desc))) expect(s).not.toMatch(/NaN|Infinity|undefined|e\+\d/);
    }
  });

  test('60,000 tensors are capped and checked', () => {
    const n = 60_000;
    const b = file(`{${Array.from({ length: n }, (_, i) => T(`t${i}`, i, i + 1)).join(',')}}`, n);
    const t0 = performance.now();
    const m = run(safetensors, b);
    expect(performance.now() - t0).toBeLessThan(5000);
    expectCoverage(m, b.length);
    expect(m.fields.length).toBeLessThan(40_000);
    expect(field(m, 'More entries')?.val).toContain('55,000 entries');
    expect(field(m, 'More tensors')?.val).toBe('50000 byte · 50,000 tensors');
    expect(state(b)).toBe('healthy');
    const wrong = file(`{${Array.from({ length: n }, (_, i) => T(`t${i}`, i, i + 1, i === 59_000 ? [2] : [1])).join(',')}}`, n);
    expect(bad(wrong)[0]).toContain('1 not valid');
  });

  test('truncated and changed files never throw, are covered and are not called healthy when cut', async () => {
    for (const f of FILES.slice(0, 4)) {
      const b = await load(f);
      for (let n = 1; n < b.length; n++) {
        const c = b.subarray(0, n);
        const m = run(safetensors, c);
        expectCoverage(m, n);
        expect([f, n, state(c)]).toEqual([f, n, 'broken']);
      }
      for (const c of mutations(b, 500)) {
        const m = run(safetensors, c);
        expectCoverage(m, c.length);
        for (const x of m.fields) expect(x.val).not.toMatch(/undefined|NaN(?! \()|Infinity/);
        expect(run(safetensors, c, 'tr').fields.length).toBe(m.fields.length);
      }
    }
  });

  test('detection asks for a sane length and an object of objects', () => {
    expect(safetensorsMatch(file('{"a":{"dtype"'))).toBe(true);
    for (const s of ['{"a":1}', '{"a":"b"}', '[{}]', '{a:{}}', ' {"a":{}}']) expect(safetensorsMatch(file(s))).toBe(false);
    expect(safetensorsMatch(file('{"a":{}}', 0, 1n << 40n))).toBe(false);
    expect(safetensorsMatch(new TextEncoder().encode('12345678{"a":{}}'))).toBe(false);
  });
});
