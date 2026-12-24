import { expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { builder, MAX_STEPS } from '../src/core/model';
import { coff } from '../src/formats/coff';
import { load, mutations } from './helpers';

const tour = (b: Uint8Array, lang: Lang = 'en') => { const B = builder(translator(lang)); coff(b, B); return B.done(b).tour ?? []; };

test('the tour follows one relocation to its symbol', async () => {
  const b = await load('coff/sample.obj');
  expect(tour(b).map((s) => [s.o, s.n])).toEqual([[0, 2], [2, 18], [20, 240], [0x104, 39], [0x12b, 10], [0x26c, 18], [0x2d8, 49], [0x158, 23]]);
  expect(tour(b)[4]!.say).toContain('symbol 14 (count), in the form REL32');
});

test('every preset, cut and mutation gives the same steps in both languages, inside the file', async () => {
  for (const f of ['sample', 'presets/arm64', 'presets/debug', 'presets/bigobj', 'presets/import', 'presets/cut']) {
    const b = await load(`coff/${f}.obj`);
    for (const x of [b, b.subarray(0, 21), b.subarray(0, b.length >> 1), ...mutations(b, 60)]) {
      const en = tour(x);
      const tr = tour(x, 'tr');
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      expect(en.length).toBeLessThanOrEqual(MAX_STEPS);
      for (const s of [...en, ...tr]) {
        expect(s.o + s.n).toBeLessThanOrEqual(x.length);
        expect(/NaN|Infinity|undefined/.test(s.say)).toBe(false);
      }
      if (x === b) en.forEach((s, i) => expect(tr[i]!.say).not.toBe(s.say));
    }
  }
});
