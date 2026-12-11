import { describe, expect, test } from 'bun:test';
import { strings, STR_MIN } from '../src/core/strings';

const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)));
const u16 = (s: string) => [...s].flatMap((c) => [c.charCodeAt(0), 0]);
const list = (b: Uint8Array, cap?: number) => {
  const s = strings(b, cap);
  const text = s.text ? s.text.split('\n') : [];
  return [...s.o].map((o, i) => [o, s.n[i], s.w[i], text[i]]);
};

describe('strings', () => {
  test('ASCII runs of at least six characters, with offsets and sizes', () => {
    const b = bytes([0, 1], 'hello world', [0xff], 'short', [0], 'tab\there', [2]);
    expect(STR_MIN).toBe(6);
    expect(list(b)).toEqual([
      [2, 11, 1, 'hello world'],
      [20, 8, 1, 'tab\there'],
    ]);
  });

  test('a run at the very end of the file counts', () => {
    expect(list(bytes([0x80], 'trailing'))).toEqual([[1, 8, 1, 'trailing']]);
  });

  test('UTF-16LE runs at even and odd offsets, merged in offset order', () => {
    const b = bytes([0x90], u16('Windows'), [0x90, 0x90], 'ascii!', [0xff], u16('Kernel32'), [0xff, 0xff]);
    expect(list(b)).toEqual([
      [1, 14, 2, 'Windows'],
      [17, 6, 1, 'ascii!'],
      [24, 16, 2, 'Kernel32'],
    ]);
    // five UTF-16 characters are too few
    expect(list(bytes([0x90], u16('short'), [0x90]))).toEqual([]);
  });

  test('the cap stops collecting and says so', () => {
    const b = bytes(...Array.from({ length: 10 }, (_, i) => `string${i}\u0001`));
    const s = strings(b, 4);
    expect(s.o.length).toBe(4);
    expect(s.more).toBe(true);
    expect(strings(b).more).toBe(false);
    expect(list(b, 4).map((x) => x[3])).toEqual(['string0', 'string1', 'string2', 'string3']);
  });

  test('long strings keep their size but not all their text', () => {
    const s = strings(bytes('x'.repeat(500)));
    expect(s.n[0]).toBe(500);
    expect(s.text).toBe('x'.repeat(200) + '…');
  });
});
