import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { FORMATS } from '../src/formats';
import { formatPage } from '../src/site/page';
import { tourPanel } from '../src/view/render';
import { readFileSync } from 'node:fs';

/** A sample by its path from the repo root. */
const load = (path: string) => new Uint8Array(readFileSync(path));

const tour = (path: string, lang: 'en' | 'tr' = 'en') => {
  const b = load(path);
  return { b, steps: parse(b, lang).tour ?? [] };
};

describe('read-order tour', () => {
  test('ZIP is read from the end: EOCD, then the central directory, then each local header and its data', () => {
    const { b, steps } = tour('samples/zip/sample.zip');
    const eocd = b.length - 22;
    expect(steps[0]!.o).toBe(eocd);
    // the second step points at the directory the EOCD names, and the next steps sit there
    const dir = new DataView(b.buffer, b.byteOffset).getUint32(eocd + 16, true);
    expect(steps[2]!.o).toBe(dir);
    const firstLocal = steps.findIndex((s) => s.o === 0);
    expect(firstLocal).toBeGreaterThan(2);
    expect(steps.slice(2, firstLocal).every((s) => s.o >= dir)).toBe(true);
    expect(steps.at(-1)!.say).toContain('CRC-32');
  });

  test('PNG walks the signature, every chunk in order, and stops at IEND', () => {
    const { b, steps } = tour('samples/png/sample.png');
    expect([steps[0]!.o, steps[0]!.n]).toEqual([0, 8]);
    expect(steps[1]!.say).toContain('IHDR');
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.o).toBeGreaterThan(steps[i - 1]!.o);
    expect(steps.at(-1)!.o + steps.at(-1)!.n).toBe(b.length);
    expect(steps.at(-1)!.say).toContain('IEND');
  });

  test('PE follows e_lfanew, the headers and the section table, then turns RVAs into file offsets', () => {
    const { b, steps } = tour('samples/pe/hello.exe');
    const lfanew = new DataView(b.buffer, b.byteOffset).getUint32(60, true);
    expect(steps.slice(0, 3).map((s) => s.o)).toEqual([0, 60, lfanew]);
    const imports = steps.find((s) => s.say.startsWith('Data directory 1'))!;
    expect(imports.say).toContain(`= 0x${imports.o.toString(16).toUpperCase()}`);
    expect(steps.at(-1)!.say).toContain('entry point');
  });

  test('every step names bytes inside the file, in both languages, and the Turkish differs', () => {
    for (const p of ['samples/zip/sample.zip', 'samples/png/sample.png', 'samples/pe/hello.exe']) {
      const en = tour(p);
      const tr = tour(p, 'tr');
      expect(en.steps.length).toBeGreaterThan(3);
      expect(tr.steps.map((s) => [s.o, s.n])).toEqual(en.steps.map((s) => [s.o, s.n]));
      for (const [i, s] of en.steps.entries()) {
        expect(s.o >= 0 && s.n > 0 && s.o + s.n <= en.b.length).toBe(true);
        expect(tr.steps[i]!.say).not.toBe(s.say);
      }
    }
  });

  test('a truncated ZIP says why it walks forward instead', () => {
    const b = load('samples/zip/sample.zip').slice(0, 60);
    expect(parse(b, 'en').tour?.[0]!.say).toContain('No end of central directory');
  });

  test('bytes with no tour show no tab; a format page with one renders its steps', async () => {
    // every format has a tour now, so an unrecognised file is the case without one
    const unknown = new Uint8Array([0x42, 0x5a, 0x68, 0x39, 0x31, 0x41, 0x59, 0x26, 0x53, 0x59, 3]);
    expect(parse(unknown, 'en').tour).toBeUndefined();
    const m = parse(load('samples/png/sample.png'), 'en');
    const h = tourPanel(m, 'en');
    expect(h.match(/data-si=/g)!.length).toBe(m.tour!.length);
    const page = await formatPage('en', FORMATS.find((f) => f.key === 'png')!, load('samples/png/sample.png'));
    expect(page).toMatch(/id="tab-tour"[^>]*>Read order/);
    expect(page).not.toMatch(/id="tab-tour"[^>]*hidden/);
    const none = await formatPage('en', FORMATS.find((f) => f.key === 'dune2pak')!, unknown);
    expect(none).toMatch(/id="tab-tour"[^>]*hidden/);
  });
});
