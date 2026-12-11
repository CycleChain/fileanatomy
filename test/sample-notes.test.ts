import { expect, test } from 'bun:test';
import { statSync } from 'node:fs';
import { FORMATS } from '../src/formats';
import { translator } from '../src/core/i18n';

test('a byte count a sample note gives in parentheses is the size of the sample file, in both languages', () => {
  let checked = 0;
  for (const f of FORMATS) {
    if (!f.sampleNote) continue;
    const size = statSync(`samples/${f.sample}`).size;
    for (const [lang, unit] of [['en', 'bytes'], ['tr', 'byte']] as const) {
      const note = f.sampleNote(translator(lang));
      for (const m of note.matchAll(new RegExp(`(\\d{1,3}(?: \\d{3})*) ${unit}\\)`, 'g'))) {
        expect([f.key, +m[1]!.replace(/ /g, '')]).toEqual([f.key, size]);
        checked++;
      }
    }
  }
  expect(checked).toBeGreaterThan(10);
});
