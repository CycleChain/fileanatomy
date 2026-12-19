import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync(path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];

describe('ELF read-order tour', () => {
  test('e_ident, the header, the program headers, then the entry point by its LOAD segment', () => {
    const steps = tour(load('samples/elf/exit42.elf'));
    expect(steps.slice(0, 4).map((s) => [s.o, s.n])).toEqual([[0, 4], [4, 2], [16, 48], [0x40, 56]]);
    expect(steps[1]!.say).toContain('64-bit');
    const entry = steps.find((s) => s.say.includes('entry point 0x400078'))!;
    expect([entry.o, entry.n]).toEqual([0x78, 12]);
    expect(entry.say).toContain('0x400078 − 0x400000 + 0x0 = 0x78');
    expect(steps.at(-1)!.say).toContain('.text, .shstrtab');
  });

  test('an object file goes straight to the sections and ends at .symtab; a stripped one at .dynsym', () => {
    const o = tour(load('samples/elf/presets/object.o'));
    expect(o[3]!.o).toBe(0x178);
    expect(o.at(-1)!.say).toContain('.symtab at 0x60: 6 symbols');
    expect(tour(load('samples/elf/presets/shared.so')).at(-1)!.say).toContain('.dynsym');
  });

  test('no section headers: the walk ends at e_shoff', () => {
    const steps = tour(load('test/fixtures/upx.elf'));
    expect(steps.at(-1)!.o).toBe(0x28);
    expect(steps.at(-1)!.say).toContain('no section header table');
  });

  test('both languages name the same bytes, inside the file, and a truncated copy does not throw', () => {
    for (const p of ['samples/elf/exit42.elf', 'samples/elf/presets/aarch64.elf', 'samples/elf/presets/arm-be.o', 'samples/elf/presets/object.o', 'samples/elf/presets/shared.so']) {
      const b = load(p);
      const en = tour(b);
      const tr = tour(b, 'tr');
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      for (const [i, s] of en.entries()) {
        expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
        expect(tr[i]!.say).not.toBe(s.say);
      }
      for (const n of [10, 40, 70, 130, b.length - 20]) expect(() => tour(b.slice(0, n))).not.toThrow();
    }
  });

  test('e_shstrndx 0: the section headers have no names', () => {
    const b = load('samples/elf/presets/object.o');
    b[62] = b[63] = 0;
    const s = tour(b).map((x) => x.say).join('\n');
    expect(s).toContain(', without names.');
    expect(s).not.toContain('names in section 0');
  });
});
