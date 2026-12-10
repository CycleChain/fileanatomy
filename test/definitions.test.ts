import { expect, test } from 'bun:test';
import { load, parseWith, sampleBytes } from '../scripts/check-ksy';
import { FORMATS } from '../src/formats';

for (const f of FORMATS) {
  test(`${f.key}: the Kaitai spec compiles and parses the sample; the ImHex pattern exists`, async () => {
    const dir = `samples/${f.key}/${f.key}`;
    expect(await Bun.file(`${dir}.hexpat`).exists()).toBe(true);
    const root = parseWith(await load(await Bun.file(`${dir}.ksy`).text()), await sampleBytes(f.sample));
    expect(Object.keys(root).some((k) => !k.startsWith('_'))).toBe(true);
  });
}
