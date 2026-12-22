import { expect } from 'bun:test';
import { gzipSync } from 'fflate';
import { diagnose } from '../src/core/diagnose';
import { gzip } from '../src/formats/gzip';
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
  const { fields, groups, short, soft, full, partial } = B.done(b);
  return { fmt: '', err: partial, fields, groups, ...(full ? { full } : {}), ...(short === undefined ? {} : { short }), ...(soft ? { soft } : {}) };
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

const cat = (...a: Uint8Array[]) => {
  const out = new Uint8Array(a.reduce((n, x) => n + x.length, 0));
  a.reduce((o, x) => (out.set(x, o), o + x.length), 0);
  return out;
};

/** gzip members, padding, damage and truncation, run with whichever inflater is in use; `sample` is sample.txt.gz. */
export async function expectGzipMembers(sample: Uint8Array) {
  const check = (b: Uint8Array) => diagnose(run(gzip, b), b, translator('en'));
  const trailers = (b: Uint8Array) => run(gzip, b).fields.filter((f) => f.name === 'CRC-32' || f.name.startsWith('Uncompressed size')).map((f) => f.val);
  const a = gzipSync(new TextEncoder().encode('a'.repeat(100)));
  const two = cat(a, gzipSync(new TextEncoder().encode('b'.repeat(50))));
  expect(trailers(two)).toEqual(['0xAF707A64 · valid', '100 byte · valid', '0xCEDABEB5 · valid', '50 byte · valid']);
  expect(run(gzip, two).groups.map((g) => g.name)).toContain('Member trailer 2');
  expect(check(two).status).toBe('healthy');
  expectCoverage(run(gzip, two), two.length);
  // dd or tape padding after the member is zeros, not a broken trailer
  const padded = cat(a, new Uint8Array(512));
  expect(trailers(padded)).toEqual(['0xAF707A64 · valid', '100 byte · valid']);
  const d = check(padded);
  expect([d.status, d.findings.map((f) => f.title)]).toEqual(['healthy', ['Zero padding']]);
  // a corrupt stream is damage, not truncation
  const bad = sample.slice();
  bad[59] ^= 0xff;
  const c = check(bad);
  expect(c.status).toBe('broken');
  expect(c.findings.filter((f) => f.why === 'cut')).toEqual([]);
  expect(c.summary).not.toContain('truncated');
  // a cut stream, a cut trailer and a cut header are truncation
  for (const n of [5, 40, 62, sample.length - 4, sample.length - 8]) {
    const cut = check(sample.subarray(0, n));
    expect({ n, status: cut.status, cut: cut.findings.some((f) => f.why === 'cut') }).toEqual({ n, status: 'broken', cut: true });
  }
}
