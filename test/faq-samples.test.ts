import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { FORMATS } from '../src/formats';
import { faqFor } from '../src/formats/faq';
import { translator } from '../src/core/i18n';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');

// FAQ answers that quote "this site's sample" must quote bytes the sample really has
test('hex runs of 7+ bytes quoted in a FAQ answer about the sample occur in that sample, in both languages', () => {
  let checked = 0;
  for (const key of ['png', 'jpeg', 'bmp', 'tga', 'aac', 'gltf', 'sqlite']) {
    const f = FORMATS.find((x) => x.key === key)!;
    const bytes = hex(readFileSync(`samples/${f.sample}`));
    for (const lang of ['en', 'tr'] as const) {
      for (const { q, a } of faqFor(key, translator(lang))) {
        if (!/sample|örne/.test(a)) continue;
        for (const run of a.match(/\b[0-9A-F]{2}(?: [0-9A-F]{2}){6,}\b/g) ?? []) {
          expect([key, q, run, bytes.includes(run)]).toEqual([key, q, run, true]);
          checked++;
        }
      }
    }
  }
  expect(checked).toBeGreaterThan(10);
});
