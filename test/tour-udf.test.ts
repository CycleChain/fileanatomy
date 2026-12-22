import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { MAX_STEPS } from '../src/core/model';
import { parse } from '../src/formats';

const load = (p: string) => new Uint8Array(readFileSync('samples/udf/' + p));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const say = (p: string) => tour(load(p)).map((s) => s.say).join('\n');
const FILES = ['sample.udf', 'presets/v102.iso', 'presets/metadata.udf', 'presets/virtual.udf', 'presets/sparable.udf'];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(2);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object/);
  }
}

describe('UDF read-order tour', () => {
  test('sample: recognition, anchor, descriptors, root directory, first file, second anchor', () => {
    const s = tour(load('sample.udf'));
    expect(s[0]!.n).toBe(32768);
    expect([s[1]!.o, s[1]!.say.includes('“BEA01”, “NSR03”, “TEA01”')]).toEqual([0x8000, true]);
    expect([s[2]!.o, s[2]!.say.includes('sector 256 at 0x20000')]).toEqual([256 * 512, true]);
    const all = s.map((x) => x.say).join('\n');
    expect(all).toContain('the volume is named “FILE ANATOMY”');
    expect(all).toContain('“docs”, a directory');
    expect(all).toContain('the first file, “hello.txt”');
    expect(all).toContain('25 bytes, embedded in the entry itself');
    expect(s.at(-1)!.o).toBe(257 * 512);
  });

  test('every volume in both languages; each kind of partition is explained', () => {
    for (const f of FILES) same(load(f));
    expect(say('presets/v102.iso')).toContain('“old.txt”, deleted');
    expect(say('presets/v102.iso')).toContain('the first of 2 parts');
    expect(say('presets/metadata.udf')).toContain('Partition 1 is a file');
    expect(say('presets/virtual.udf')).toContain('open, so the volume was in use or can still be written to');
    expect(say('presets/virtual.udf')).toContain('is the virtual allocation table');
    expect(say('presets/sparable.udf')).toContain('moves 1 packet of 16 blocks');
  });

  test('cut images: the tour says where it stops', () => {
    const b = load('sample.udf');
    same(b.subarray(0, 60000));
    expect(tour(b.subarray(0, 60000)).at(-1)!.say).toContain('the volume cannot be read any further');
    for (let n = 35000; n < b.length; n += 9973) same(b.subarray(0, n));
    const none = b.slice();
    none.fill(0, 0x8000, 0x9800);
    expect(tour(none)[1]!.say).toContain('there is none, so only the anchor shows');
    same(none);
  });
});
