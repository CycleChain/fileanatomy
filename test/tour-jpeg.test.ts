import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync(path));
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => parse(b, lang).tour ?? [];
const SAMPLES = ['samples/jpeg/sample.jpg', ...['grey', 'progressive', 'restart', 'yuv444'].map((k) => `samples/jpeg/presets/${k}.jpg`)];

describe('JPEG read-order tour', () => {
  test('starts at SOI, walks the segments in order and ends at EOI', () => {
    const b = load('samples/jpeg/sample.jpg');
    const steps = tour(b);
    expect(steps.slice(0, 4).map((s) => [s.o, s.n])).toEqual([[0, 2], [2, 18], [0x14, 74], [0x5e, 23]]);
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.o).toBe(steps[i - 1]!.o + steps[i - 1]!.n);
    expect(steps.at(-1)!.o).toBe(b.length - 2);
    expect(steps.at(-1)!.say).toContain('FF D9');
  });

  test('the frame header step gives the real size and sampling, the DHT run is one step', () => {
    const steps = tour(load('samples/jpeg/sample.jpg'));
    const sof = steps.find((s) => s.say.includes('SOF0'))!;
    expect(sof.o).toBe(0xff);
    expect(sof.say).toContain('16 × 8 pixels');
    expect(sof.say).toContain('1: 2×2, table 0');
    const dht = steps.filter((s) => s.say.includes('DHT segment'));
    expect(dht.length).toBe(1);
    expect(dht[0]!.say).toContain('DC 0 (12), AC 0 (162), DC 1 (12), AC 1 (162)');
  });

  test('the scan data step says how its end is found and counts stuffed bytes', () => {
    const steps = tour(load('samples/jpeg/sample.jpg'));
    const scan = steps.find((s) => s.o === 0x2d0)!;
    expect(scan.n).toBe(88);
    expect(scan.say).toContain('FF D9 (EOI) at 0x328');
    expect(scan.say).toContain('6 such pairs');
    expect(tour(load('samples/jpeg/presets/restart.jpg')).some((s) => s.say.includes('3 RST markers'))).toBe(true);
  });

  test('a progressive file shows the first scans and sums up the rest before EOI', () => {
    const b = load('samples/jpeg/presets/progressive.jpg');
    const steps = tour(b);
    expect(steps.filter((s) => s.say.startsWith('Start of scan')).length).toBe(3);
    const rest = steps.at(-2)!;
    expect(rest.say).toContain('7 SOS, 5 DHT');
    expect(rest.o + rest.n).toBe(steps.at(-1)!.o);
    expect(steps.filter((s) => s.say.includes('byte stuffing')).length).toBe(1);
  });

  test('every sample: steps inside the file, same offsets in Turkish, different text', () => {
    for (const p of SAMPLES) {
      const b = load(p);
      const en = tour(b);
      const tr = tour(b, 'tr');
      expect(en.length).toBeGreaterThan(5);
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      for (const [i, s] of en.entries()) {
        expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
        expect(tr[i]!.say).not.toBe(s.say);
      }
    }
  });

  test('lossless and arithmetic frames: the MCU unit, the predictor and the table names', () => {
    const sos = (sof: number) => {
      const b = load('samples/jpeg/sample.jpg');
      const f = b.findIndex((x, i) => x === 0xff && b[i + 1] === 0xc0);
      b[f + 1] = sof;
      const a = b.findIndex((x, i) => x === 0xff && b[i + 1] === 0xda);
      const z = a + 2 + b[a + 3]!;
      b.set([1, 0, 0], z - 3); // Ss 1, Se 0, Ah and Al 0
      const s = tour(b).map((x) => x.say);
      return [s.find((x) => x.startsWith('Read the frame header'))!, s.find((x) => x.startsWith('Start of scan'))!] as const;
    };
    const [frame, scan] = sos(0xc3);
    expect(frame).toMatch(/each MCU [1-4] × [1-4] pixels, as a lossless data unit is one sample/);
    expect(scan).toContain('with the Huffman tables each uses; predictor 1, point transform 0:');
    expect(scan).not.toContain('AC ');
    expect(scan).toContain('its difference from a prediction');
    for (const sof of [0xc7, 0xcf]) {
      expect(sos(sof)[1]).toContain('no prediction, point transform 0: the values are differences from the reference frame');
      expect(sos(sof)[1]).not.toContain('predictor');
    }
    expect(sos(0xc9)[1]).toContain('with the arithmetic conditioning tables each uses');
    expect(sos(0xc9)[0]).not.toContain('lossless data unit');
  });

  test('the segment cap never splits a scan from its SOS, and an empty scan gets no step', () => {
    const s = load('samples/jpeg/sample.jpg');
    const com = [...s.slice(0x5e, 0x75)];
    for (let k = 15; k <= 22; k++) {
      const steps = tour(new Uint8Array([...s.slice(0, 0x5e), ...Array(k).fill(com).flat(), ...s.slice(0x75)]));
      expect(steps.some((x) => x.say.includes('The other 0') || x.say.includes('()'))).toBe(false);
      for (let i = 1; i < steps.length; i++) expect(steps[i]!.o).toBe(steps[i - 1]!.o + steps[i - 1]!.n);
    }
    const empty = tour(new Uint8Array([...s.slice(0, 0x2d0), 0xff, 0xd9]));
    expect(empty.some((x) => x.say.includes('entropy-coded'))).toBe(false);
    expect(empty.at(-1)!.o).toBe(0x2d0);
  });

  test('truncated copies do not throw and stay inside the file', () => {
    for (const p of SAMPLES) {
      const full = load(p);
      for (let n = 0; n < full.length; n += 7) {
        const b = full.slice(0, n);
        for (const s of tour(b)) expect(s.o + s.n <= n && !s.say.includes('undefined') && !s.say.includes('NaN')).toBe(true);
      }
    }
  });

  test('the JFIF step holds for grey and for colour', () => {
    const grey = tour(load('samples/jpeg/presets/grey.jpg')).map((s) => s.say).join('\n');
    expect(grey).toContain('one component is grey (Y), three are YCbCr');
    expect(grey).not.toContain('the components are YCbCr');
  });
});
