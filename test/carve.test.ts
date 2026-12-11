import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { carve, entropy } from '../src/core/carve';
import { translator } from '../src/core/i18n';
import { FORMATS, parse } from '../src/formats';
import { load } from './helpers';

const t = translator('en');
const cat = (...parts: (Uint8Array | string | number[])[]) => {
  const bs = parts.map((p) => (typeof p === 'string' ? new Uint8Array([...p].map((c) => c.charCodeAt(0))) : p instanceof Uint8Array ? p : new Uint8Array(p)));
  const out = new Uint8Array(bs.reduce((a, x) => a + x.length, 0));
  let o = 0;
  for (const x of bs) out.set(x, (o += x.length) - x.length);
  return out;
};
/** Deterministic noise (xorshift), free of chance signatures in practice and checked below. */
const noise = (n: number, seed = 0x9e3779b9) => {
  const b = new Uint8Array(n);
  let x = seed;
  for (let i = 0; i < n; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    b[i] = x & 0xff;
  }
  return b;
};
const kinds = (b: Uint8Array) => (parse(b).traits ?? []).map((x) => `${x.kind}:${x.name}@${x.o}+${x.n}`);

describe('carve', () => {
  test('a PNG inside an unknown file is found, with the range its parser maps', async () => {
    const png = await load('sample.png');
    const b = cat(noise(300), png, noise(200, 7));
    const m = parse(b);
    expect(m.raw).toBe(true);
    // the whole unknown file is one unmapped region, but not an overlay: there is no structure it follows
    expect(kinds(b)).toEqual([`embedded:PNG@300+${png.length}`]);
    expect(m.traits![0]!.why).toContain('The range is what that reader maps');
  });

  test('data appended to a JPEG is an overlay, and a PNG in it is embedded', async () => {
    const jpg = await load('sample.jpg');
    const png = await load('sample.png');
    const b = cat(jpg, png);
    const ks = kinds(b);
    expect(ks).toContain(`overlay:Appended data (overlay)@${jpg.length}+${png.length}`);
    expect(ks).toContain(`embedded:PNG@${jpg.length}+${png.length}`);
    // only executables become self-extracting archives
    expect(ks.some((k) => k.startsWith('installer'))).toBe(false);
  });

  test('a ZIP appended to a PE is a self-extracting archive', async () => {
    const exe = await load('hello.exe');
    const zip = await load('sample.zip');
    const b = cat(exe, zip);
    const m = parse(b);
    const by = (k: string) => m.traits!.filter((x) => x.kind === k);
    expect(by('overlay')).toHaveLength(1);
    // the PE parser maps everything past the last section as its Overlay group: the sample's own 16 bytes, then the ZIP
    expect(by('overlay')[0]).toMatchObject({ o: exe.length - 16, n: 16 + zip.length });
    expect(by('embedded')[0]).toMatchObject({ name: 'ZIP', o: exe.length, n: zip.length });
    expect(by('installer')[0]).toMatchObject({ name: 'Self-extracting archive', detail: 'ZIP', o: exe.length, n: 4 });
    // the evidence is the archive's own signature
    expect(String.fromCharCode(...b.subarray(exe.length, exe.length + 4))).toBe('PK\x03\x04');
  });

  test('a 7-Zip archive appended to an ELF or a Mach-O is a self-extracting archive too', async () => {
    const sz = await load('sample.7z');
    for (const host of ['exit42.elf', 'hello.macho']) {
      const exe = await load(host);
      const m = parse(cat(exe, sz));
      expect([host, m.traits!.find((x) => x.kind === 'installer')]).toMatchObject([host, { name: 'Self-extracting archive', detail: '7-Zip', o: exe.length, n: 6 }]);
    }
  });

  test('NSIS and Inno Setup markers in the overlay of a PE', async () => {
    const exe = await load('hello.exe');
    // NSIS first header: flags, 0xDEADBEEF, "NullsoftInst", header size, data size; at a 512-byte boundary
    const nsis = cat(new Uint8Array(512 - (exe.length % 512)), [0, 0, 0, 0, 0xef, 0xbe, 0xad, 0xde], 'NullsoftInst', [0x10, 0, 0, 0, 0x20, 0, 0, 0], noise(64));
    const m = parse(cat(exe, nsis));
    const ns = m.traits!.find((x) => x.name === 'NSIS')!;
    expect(ns.kind).toBe('installer');
    expect(ns.o).toBe(exe.length + 512 - (exe.length % 512));
    expect(ns.n).toBe(28);
    const inno = parse(cat(exe, 'Inno Setup Setup Data (6.2.0) (u)', new Uint8Array(31), noise(64)));
    const is = inno.traits!.find((x) => x.name === 'Inno Setup')!;
    expect(is).toMatchObject({ kind: 'installer', detail: '6.2.0', o: exe.length, n: 33 });
    // the same bytes after a PNG are only an overlay: installer markers count in executables
    const png = await load('sample.png');
    expect(kinds(cat(png, nsis)).filter((k) => k.startsWith('installer'))).toEqual([]);
  });

  test('zero padding past the end reads as padding, noise as compressed data', async () => {
    const exe = await load('exit42.elf');
    const z = parse(cat(exe, new Uint8Array(4096))).traits!.find((x) => x.kind === 'overlay')!;
    expect(z.why).toContain('likely padding');
    expect(z.detail).toBe('4,096 byte · entropy 0.00');
    const r = parse(cat(exe, noise(65536))).traits!.find((x) => x.kind === 'overlay')!;
    expect(r.why).toContain('likely compressed or encrypted');
    expect(parse(cat(exe, new Uint8Array(4096)), 'tr').traits!.find((x) => x.kind === 'overlay')!.detail).toBe('4.096 byte · entropi 0,00');
  });

  test('no findings on random data or on any sample', async () => {
    expect(carve(parse(noise(1 << 20)), noise(1 << 20), FORMATS, 'en', t)).toEqual([]);
    // Every sample's parser maps every byte up to the end of its format, so nothing is left over, except the
    // PE sample, which was written with a 16-byte overlay ("FILEANATOMY-OVL") past its last section on purpose.
    const expected: Record<string, string[]> = { 'samples/pe/hello.exe': ['overlay@2048+16'] };
    const files = [...new Glob('samples/*/*').scanSync('.')].filter((f) => !/\.(json|ksy|hexpat|md)$/.test(f));
    expect(files.length).toBeGreaterThan(40);
    for (const f of files) {
      const b = new Uint8Array(await Bun.file(f).arrayBuffer());
      const found = carve(parse(b), b, FORMATS, 'en', t).map((x) => `${x.kind}@${x.o}+${x.n}`);
      expect([f, found]).toEqual([f, expected[f] ?? []]);
    }
  });

  test('files full of signatures the readers reject finish the scan fast', () => {
    // each 'RIFF' is a candidate that WebP, WAV and AVI turn down; before, every one asked the whole registry
    const rep = (p: string, n: number, skip = 1) => {
      const u = Uint8Array.from(p, (c) => c.charCodeAt(0) & 255);
      const b = new Uint8Array(n);
      for (let i = skip; i < n; i += u.length) b.set(u.subarray(0, Math.min(u.length, n - i)), i);
      return b;
    };
    const cases = [
      rep('xRIFF', 32 << 20),
      rep('GIF8', 1 << 20),
      rep('BLENDER', 1 << 20),
      rep('DDS |', 1 << 20),
      // signature and header pass, so each candidate is parsed and then rejected: the work cap ends it
      rep('OggS\0\x02\0\0\0\0\0\0\0\0', 4 << 20),
      rep('%PDF-1.4\n', 4 << 20),
      rep('MZ', 32 << 20),
    ];
    for (const b of cases) {
      const t0 = performance.now();
      parse(b);
      expect([b.length, performance.now() - t0 < 300]).toEqual([b.length, true]);
    }
  }, 20_000);

  test('a signature followed by zeros or garbage is not an embedded file', () => {
    const sigs = ['\x89PNG\r\n\x1a\n', '\xcf\xfa\xed\xfe', '\x7fELF', "7z\xbc\xaf\x27\x1c", 'Rar!\x1a\x07', 'fLaC', '\x1a\x45\xdf\xa3', '\0asm\x01\0\0\0'];
    for (const sig of sigs) expect([sig, kinds(cat('xx', sig, new Uint8Array(300)))]).toEqual([sig, []]);
    expect(kinds(cat('x', '\x7fELFx'.repeat(100)))).toEqual([]);
  });

  test('a parse that stopped on an error has no overlay', async () => {
    const b = (await load('sample.msi')).slice();
    expect(kinds(b)).toEqual([]);
    b[32] = 31;
    b[33] = 142;
    const m = parse(b);
    expect(m.err).toContain('Parsing stopped early');
    expect(kinds(b).filter((k) => k.startsWith('overlay'))).toEqual([]);
  });

  test('a ZIP after a DDS or a Blender file is an overlay and embedded', async () => {
    const zip = await load('sample.zip');
    for (const host of ['sample.dds', 'sample.blend']) {
      const h = await load(host);
      const ks = kinds(cat(h, zip));
      expect([host, ks.some((k) => k.startsWith('overlay:') && k.endsWith(`+${zip.length}`))]).toEqual([host, true]);
      expect(ks).toContain(`embedded:ZIP@${h.length}+${zip.length}`);
    }
  });

  test('entropy', () => {
    expect(entropy(new Uint8Array(100), 0, 100)).toBe(0);
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(entropy(all, 0, 256)).toBeCloseTo(8, 6);
  });
});
