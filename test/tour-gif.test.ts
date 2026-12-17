import { describe, expect, test } from 'bun:test';
import { parse } from '../src/formats';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync(path));

describe('GIF read-order tour', () => {
  test('walks header, screen descriptor, global table, then every block to the trailer', () => {
    const b = load('samples/gif/sample.gif');
    const steps = parse(b, 'en').tour!;
    expect(steps.slice(0, 3).map((s) => [s.o, s.n])).toEqual([[0, 6], [6, 7], [13, 12]]);
    expect(steps[1]!.say).toContain('8 × 8');
    expect(steps[3]!.say).toContain('NETSCAPE2.0');
    expect(steps[3]!.say).toContain('forever');
    const gce = steps.find((s) => s.say.includes('graphic control'))!;
    expect(gce.say).toContain('Delay 200 ms');
    expect(gce.say).toContain('transparent colour index 0');
    // the data step runs from the code size byte through the 00 terminator
    const data = steps.find((s) => s.say.startsWith('LZW'))!;
    expect(b[data.o + data.n - 1]).toBe(0);
    expect(data.say).toContain('24 bytes');
    for (let i = 1; i < steps.length; i++) expect(steps[i]!.o).toBe(steps[i - 1]!.o + steps[i - 1]!.n);
    expect(steps.at(-1)!).toMatchObject({ o: b.length - 1, n: 1 });
  });

  test('frames past TOUR_FRAMES are summed up in one step before the trailer', () => {
    const a = load('samples/gif/presets/animated.gif');
    const frame = a.slice(0x42, 0x64);
    const big = new Uint8Array([...a.slice(0, 0x42), ...Array.from({ length: 9 }, () => [...frame]).flat(), 0x3b]);
    const steps = parse(big, 'en').tour!;
    const sum = steps.at(-2)!;
    expect(sum.say).toContain('The other 4 images');
    expect(sum.o + sum.n).toBe(big.length - 1);
    // cut inside the summed-up frames: the summary still runs to the end of the file
    const cut = big.slice(0, big.length - 5);
    const last = parse(cut, 'en').tour!.at(-1)!;
    expect(last.say).toContain('The other 4 images');
    expect(last.o + last.n).toBe(cut.length);
  });

  test('EN and TR name the same bytes; a truncated copy does not throw and stays inside the file', () => {
    for (const p of ['samples/gif/sample.gif', 'samples/gif/presets/animated.gif', 'samples/gif/presets/interlaced.gif']) {
      const b = load(p);
      const en = parse(b, 'en').tour!, tr = parse(b, 'tr').tour!;
      expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
      for (const [i, s] of en.entries()) expect(tr[i]!.say).not.toBe(s.say);
    }
    const b = load('samples/gif/sample.gif');
    for (let n = 0; n < b.length; n++) {
      const steps = parse(b.slice(0, n), 'en').tour ?? [];
      for (const s of steps) expect(s.o >= 0 && s.n > 0 && s.o + s.n <= n).toBe(true);
    }
    expect(parse(b.slice(0, 0x60), 'en').tour!.at(-1)!.say).toContain('cut short');
  });
});
