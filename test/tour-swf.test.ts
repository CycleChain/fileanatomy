import { expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { builder, MAX_STEPS } from '../src/core/model';
import { swf } from '../src/formats/swf';
import { load, mutations } from './helpers';

const tour = (b: Uint8Array, lang: Lang = 'en') => { const B = builder(translator(lang)); swf(b, B); return B.done(b).tour ?? []; };

test('the tour of the sample', async () => {
  const steps = tour(await load('swf/sample.swf'));
  expect(steps.map((s) => [s.o, s.n])).toEqual([[0, 8], [8, 8], [16, 4], [20, 2], [22, 4], [26, 6], [232, 3], [1403, 5], [1444, 35], [1481, 2], [1489, 2]]);
  expect(steps[1]!.say).toContain('160 × 120 px');
});

test('every preset, cut and mutation gives the same steps in both languages, inside the file', async () => {
  for (const f of ['sample', 'presets/zlib', 'presets/as3', 'presets/lzma', 'presets/video', 'presets/cut']) {
    const b = await load(`swf/${f}.swf`);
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
