import { expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import type { Lang } from '../src/core/i18n';
import { builder, MAX_STEPS } from '../src/core/model';
import { flv } from '../src/formats/flv';
import { load, mutations } from './helpers';

const tour = (b: Uint8Array, lang: Lang = 'en') => { const B = builder(translator(lang)); flv(b, B); return B.done(b).tour ?? []; };

test('the tour of the sample', async () => {
  const steps = tour(await load('flv/sample.flv'));
  expect(steps.map((s) => [s.o, s.n])).toEqual([[0, 9], [9, 4], [13, 11], [24, 268], [292, 4], [312, 47], [376, 5], [396, 316], [727, 109], [3154, 16]]);
  expect(steps[6]!.say).toContain('AAC LC, 44100 Hz, mono');
});

test('every preset, cut and mutation gives the same steps in both languages, inside the file', async () => {
  for (const f of ['sample', 'presets/h263-mp3', 'presets/screen', 'presets/enhanced-vp9', 'presets/enhanced-opus', 'presets/cut']) {
    const b = await load(`flv/${f}.flv`);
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
