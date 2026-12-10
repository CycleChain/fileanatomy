import { expect, test } from 'bun:test';
import { repeatCut } from '../src/client/repeat';

const P = 'Bu akışın ilk bloğu sabit Huffman kodları içerir. Sonuç olarak ilk blok 58 byte’tır.';

test('cuts a paragraph printed twice, keeping the first copy', () => {
  const s = `Giriş paragrafı burada duruyor.\n\n${P}\n\n${P}\n\n${P.slice(0, 20)}`;
  const n = repeatCut(s);
  expect(n).toBeGreaterThan(0);
  expect(s.slice(0, n).trim().endsWith(P)).toBe(true);
  expect(s.slice(0, n).split(P).length).toBe(2);
});

test('cuts a sentence repeated three times on one line', () => {
  const x = 'The block header holds the final flag and type. ';
  expect(repeatCut('Intro text. ' + x + x + x)).toBe(12 + x.length * 2 - 1); // the cut includes the space before the third copy
});

test('leaves normal answers alone', () => {
  expect(repeatCut(`${P}\n\nThe next paragraph says something else entirely.\n\nAnd a third one.`)).toBe(-1);
  expect(repeatCut('Short. Short. Short. Short.')).toBe(-1);
});
