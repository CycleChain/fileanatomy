import { expect } from 'bun:test';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { builder } from '../src/core/model';
import { FORMATS } from '../src/formats';
import type { Builder, Model } from '../src/core/model';

/** A sample by its file name (samples/<format>/<name>) or its path under samples/. */
export async function load(name: string) {
  const path = name.includes('/') ? name : FORMATS.find((f) => f.sample.endsWith('/' + name))?.sample;
  if (!path) throw new Error(`No sample named ${name}`);
  return new Uint8Array(await Bun.file(`samples/${path}`).arrayBuffer());
}
export const field = (m: Model, name: string) => m.fields.find((f) => f.name === name);

/** Runs one parser directly, without the registry; throws if the parser throws. */
export function run(parser: (b: Uint8Array, B: Builder) => void, b: Uint8Array, lang: Lang = 'en'): Model {
  const B = builder(translator(lang));
  parser(b, B);
  const { fields, groups } = B.done(b);
  return { fmt: '', err: '', fields, groups };
}

/** The invariant the viewer relies on: sorted, contiguous, non-empty fields covering every byte. */
export function expectCoverage(m: Model, size: number) {
  let end = 0;
  for (const f of m.fields) {
    expect(f.o).toBe(end);
    expect(f.n).toBeGreaterThan(0);
    expect(m.groups[f.gi]).toBeDefined();
    end = f.o + f.n;
  }
  expect(end).toBe(size);
}

/** Deterministic byte mutations of a sample, for fuzzing without randomness. */
export function* mutations(b: Uint8Array, count: number) {
  let s = 0x9e3779b9;
  const next = () => ((s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x632be5ab) >>> 0), s);
  for (let i = 0; i < count; i++) {
    const c = b.slice();
    for (let k = 0; k < 1 + (i % 4); k++) c[next() % c.length] = next() & 255;
    yield c;
  }
}
