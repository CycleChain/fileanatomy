import { describe, expect, test } from 'bun:test';
import { diagnose } from '../src/core/diagnose';
import { translator } from '../src/core/i18n';
import { FORMATS, parse } from '../src/formats';
import { load, run } from './helpers';

const t = translator('en');
const check = (b: Uint8Array) => diagnose(parse(b), b, t);

describe('diagnose', () => {
  test('every sample is healthy, with at most info findings', async () => {
    for (const f of FORMATS) {
      const d = check(await load(f.sample));
      expect({ sample: f.sample, status: d.status, bad: d.findings.filter((x) => x.level !== 'info') }).toEqual({ sample: f.sample, status: 'healthy', bad: [] });
    }
  });

  for (const name of ['sample.png', 'sample.zip', 'sample.mp4', 'tone.wav', 'sample.glb', 'sample.gr2'])
    test(`a truncated ${name} is broken and says so`, async () => {
      const b = await load(name);
      for (const frac of [0.3, 0.6, 0.9]) {
        const d = check(b.subarray(0, Math.floor(b.length * frac)));
        expect(d.status).toBe('broken');
        expect(d.findings.some((x) => x.why === 'cut' && x.level === 'error')).toBe(true);
        expect(d.summary).toContain('truncated');
      }
    });

  test('a flipped byte inside a PNG chunk fails its CRC', async () => {
    const b = (await load('sample.png')).slice();
    b[20] ^= 1; // IHDR width
    const d = check(b);
    expect(d.status).toBe('broken');
    const f = d.findings.find((x) => x.why === 'chk')!;
    expect(f.level).toBe('error');
    expect(f.o).toBe(29); // the IHDR CRC field
    expect(parse(b).fields[f.f]!.name).toBe('CRC-32');
  });

  test('a ZIP with appended garbage warns about trailing data', async () => {
    const zip = await load('sample.zip');
    const b = new Uint8Array(zip.length + 40);
    b.set(zip);
    b.fill(0x5a, zip.length);
    const d = check(b);
    expect(d.status).toBe('suspicious');
    const f = d.findings.find((x) => x.why === 'tail')!;
    expect(f.o).toBe(zip.length);
  });

  test('trailing zeros are padding, not garbage', async () => {
    const zip = await load('sample.zip');
    const b = new Uint8Array(zip.length + 40);
    b.set(zip);
    expect(check(b).status).toBe('healthy');
  });

  test('unknown bytes give an info finding and Turkish text', () => {
    const b = new Uint8Array(64).fill(7);
    const d = diagnose(parse(b, 'tr'), b, translator('tr'));
    expect(d.status).toBe('healthy');
    expect(d.findings[0]!.why).toBe('raw');
    expect(d.summary).toContain('Bilinmeyen');
  });

  test('many findings of one kind are capped and counted', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => {
      for (let i = 0; i < 10; i++) {
        B.add(i, 1, 'chk', 'CRC');
        B.bad();
      }
    }, b);
    const d = diagnose(m, b, t);
    expect(d.findings.filter((x) => x.why === 'chk').length).toBe(5);
    expect(d.findings.at(-1)!.title).toStartWith('5 more');
  });

  test('a clipped field keeps the size it declared', () => {
    const b = new Uint8Array(10);
    const m = run((_, B) => void B.add(4, 20, 'dat', 'Body'), b);
    expect(m.fields.at(-1)).toMatchObject({ o: 4, n: 6, cut: 20 });
    expect(diagnose(m, b, t).findings[0]!.detail).toBe('20 bytes declared, 6 present');
  });
});
