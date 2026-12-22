import { describe, expect, test } from 'bun:test';
import { parse } from '../../src/formats';

const bytes = (n: number, ...parts: [number, number[] | string][]) => {
  const b = new Uint8Array(n);
  for (const [o, p] of parts) b.set(typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p, o);
  return b;
};
const fmt = (b: Uint8Array) => parse(b, 'en').fmt;

describe('names of files with a short signature', () => {
  test('a 512-byte ICC profile is not a cursor', () => {
    expect(fmt(bytes(512, [2, [2]], [4, 'appl'], [8, [4]], [12, 'mntrRGB XYZ '], [36, 'acsp']))).toBe('ICC profile');
  });

  test('a Mac resource fork is not an icon; a real or a cut icon is', () => {
    expect(fmt(bytes(1024, [0, [0, 0, 1, 0, 0, 2, 0x43, 0x4a, 0, 2, 0x42, 0x4a, 0, 0, 0, 0x84]]))).toBe('Unknown');
    const icon = bytes(70, [0, [0, 0, 1, 0, 1, 0, 1, 1, 0, 0, 1, 0, 32, 0, 48, 0, 0, 0, 22, 0, 0, 0, 40]]);
    for (const n of [70, 18, 12]) expect(fmt(icon.slice(0, n))).toBe('ICO');
  });

  test('00 01 00 00 is a TrueType font only with a table directory', () => {
    expect(fmt(bytes(64, [0, [0, 1, 0, 0]], [4, 'Standard Jet DB']))).toBe('Unknown');
    expect(fmt(bytes(64, [0, [0, 1, 0, 0, 0, 11, 0, 0x80, 0, 3, 0, 0x30]], [12, 'OS/2']))).toBe('TrueType font');
  });
});
