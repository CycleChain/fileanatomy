import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { carve, entropy } from '../src/core/carve';
import { translator } from '../src/core/i18n';
import { FORMATS, parse } from '../src/formats';
import { builder } from '../src/core/model';
import type { Builder } from '../src/core/model';
import { traitsPanel } from '../src/view/render';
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

  test('a signature followed by zeros or garbage is not an embedded file', async () => {
    const sigs = ['\x89PNG\r\n\x1a\n', '\xcf\xfa\xed\xfe', '\x7fELF', "7z\xbc\xaf\x27\x1c", 'Rar!\x1a\x07', 'fLaC', '\x1a\x45\xdf\xa3', '\0asm\x01\0\0\0'];
    for (const sig of sigs) expect([sig, kinds(cat('xx', sig, new Uint8Array(300)))]).toEqual([sig, []]);
    expect(kinds(cat('x', '\x7fELFx'.repeat(100)))).toEqual([]);
    // GIF8 without 7a or 9a turns up by chance in large data such as model weights, so the bytes of a GIF do not count after it
    const gif = await load('sample.gif');
    expect(kinds(cat('xx', gif))).toContain(`embedded:GIF@2+${gif.length}`);
    expect(kinds(cat('xx', 'GIF8\x7f\xa6', gif.subarray(6)))).toEqual([]);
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

  test('a ZIP after a file whose parser flags its trailing data is an overlay and embedded', async () => {
    const zip = await load('sample.zip');
    // each of these parsers maps the appended bytes itself and marks them with B.trailing()
    for (const host of ['sample.dds', 'sample.blend', 'sample.jpg', 'sample.gif', 'sample.bmp', 'sample.webp', 'sample.avi', 'sample.7z', 'sample.glb', 'sample.tar', 'sample.crt']) {
      const h = await load(host);
      const ks = kinds(cat(h, zip));
      expect([host, ks.some((k) => k.startsWith('overlay:') && k.endsWith(`+${zip.length}`))]).toEqual([host, true]);
      expect(ks).toContain(`embedded:ZIP@${h.length}+${zip.length}`);
    }
  });

  test('a WAV or RF64 file with other bytes after it is found, and ends where its own chunks end', async () => {
    const bmp = await load('bmp/sample.bmp');
    const gif = await load('gif/sample.gif');
    for (const [name, p] of [['WAV', 'wav/tone.wav'], ['RF64 / BW64', 'rf64/sample.wav'], ['RF64 / BW64', 'rf64/presets/bw64-adm.wav']] as const) {
      const a = await load(p);
      const m = parse(new Uint8Array([...bmp, ...a, ...gif]), 'en');
      const found = m.traits!.filter((x) => x.kind === 'embedded').map((x) => [x.name, x.o, x.n]);
      expect(found).toEqual([[name, bmp.length, a.length], ['GIF', bmp.length + a.length, gif.length]]);
    }
  });

  test('trailing data is found by the field flag, not by its name', () => {
    const fmt = (name: string) => ({ key: 'x', name: 'X', category: 'x', match: () => true, parser: (b: Uint8Array, B: Builder) => {
      B.add(0, 64, 'hdr', 'Header');
      B.group('Whatever');
      B.add(64, b.length - 64, 'dat', name);
      if (name === 'flagged') B.trailing?.();
    } });
    const b = cat(new Uint8Array(64), noise(100));
    for (const [name, overlay] of [['flagged', true], ['Trailing data', false]] as const) {
      const B = builder(t);
      fmt(name).parser(b, B);
      const m = { fmt: 'X', err: '', ...B.done(b) };
      expect([name, carve(m, b, [], 'en', t).some((x) => x.kind === 'overlay' && x.o === 64 && x.n === 100)]).toEqual([name, overlay]);
    }
  });

  test('a PNG appended to a PDF is found although the PDF reader maps its first bytes as whitespace', async () => {
    const pdf = await load('sample.pdf');
    const png = await load('sample.png');
    const m = parse(cat(pdf, png));
    // the PDF reader takes the PNG's 0x0D/0x00 bytes for whitespace after %%EOF
    expect(m.fields.some((f) => f.o > pdf.length && f.k === 'dat')).toBe(true);
    expect(m.traits!.find((x) => x.kind === 'embedded')).toMatchObject({ name: 'PNG', o: pdf.length, n: png.length });
  });

  test('a file hidden inside a data field is found; one at the field start is the host format\'s own content', async () => {
    const png = await load('sample.png');
    // a host whose one data field holds a PNG at offset `at` of the field
    const host = (at: number) => {
      const b = cat(new Uint8Array(64), noise(at), png, noise(50, 3));
      const B = builder(t);
      B.add(0, 64, 'hdr', 'Header');
      B.add(64, b.length - 64, 'dat', 'Payload');
      return { b, m: { fmt: 'Host', err: '', ...B.done(b) } };
    };
    // at the field start: what the format stores there (a ZIP entry, an ICO image), not a hidden file
    const own = host(0);
    expect(carve(own.m, own.b, FORMATS, 'en', t)).toEqual([]);
    const hid = host(40);
    const found = carve(hid.m, hid.b, FORMATS, 'en', t);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ kind: 'embedded', name: 'PNG', o: 104, n: png.length });
    expect(found[0]!.why).toContain('inside the Host field "Payload"');
    expect(found[0]!.why).toContain('likely not the field');
  });

  test('a PNG icon inside an executable section is its own resource, not a hidden file', async () => {
    const png = await load('sample.png');
    // a PE whose .rsrc, mapped as one data field, holds a PNG icon 0xA0 bytes in (as RT_ICON leaves do)
    const b = cat(new Uint8Array(64), noise(0xa0), png, noise(50, 3));
    const B = builder(t);
    B.add(0, 64, 'hdr', 'Header');
    B.add(64, b.length - 64, 'dat', '.rsrc');
    expect(carve({ fmt: 'PE / EXE', err: '', ...B.done(b) }, b, FORMATS, 'en', t)).toEqual([]);
  });

  test('a signature past its offset beyond a short data field does not loop the scan', () => {
    // 'ustar' sits 257 bytes past the start of a 32-byte data field: the field ends before the signature
    const b = new Uint8Array(4096);
    b.set([...'ustar'].map((c) => c.charCodeAt(0)), 64 + 257);
    const B = builder(t);
    B.add(0, 64, 'hdr', 'Header');
    B.add(64, 32, 'dat', 'Padding');
    B.add(96, b.length - 96, 'dat', 'Rest');
    const m = { fmt: 'Host', err: '', ...B.done(b) };
    const t0 = performance.now();
    carve(m, b, FORMATS, 'en', t);
    expect(performance.now() - t0).toBeLessThan(2000);
  }, 5_000);

  test('a scan stopped by its work cap says how far it got; a full scan goes on', () => {
    // every 'RIFF' is a candidate WebP, WAV and AVI turn down, so the cap on rejections is reached
    const b = new Uint8Array(1 << 20);
    for (let i = 1; i + 5 <= b.length; i += 5) b.set([0x78, 0x52, 0x49, 0x46, 0x46], i);
    const m = parse(b);
    expect(m.raw).toBe(true);
    expect(m.scan).toBeDefined();
    expect(m.scan!.done).toBeLessThan(m.scan!.total);
    expect(m.scan!.total).toBe(b.length);
    const ticks: number[] = [];
    carve(m, b, FORMATS, 'en', t, { full: true, tick: (d) => ticks.push(d) });
    expect(m.scan).toBeUndefined();
    expect(ticks[ticks.length - 1]).toBe(b.length);
  }, 60_000);

  test('the Findings panel says where a stopped scan got to, offers the full scan and shows its progress', () => {
    const m = { fmt: 'X', err: '', fields: [], groups: [], scan: { done: 1234567, total: 9876543 } };
    const en = traitsPanel(m, 'en');
    expect(en).toContain('after 1,234,567 of 9,876,543 bytes (12%)');
    expect(en).toContain('<button type=button class=pb data-scan>Scan the whole file</button>');
    expect(traitsPanel(m, 'tr')).toContain('9.876.543 byte’ın 1.234.567 byte’ı tarandı (%12)');
    const run = traitsPanel(m, 'en', { done: 50, total: 200 });
    expect(run).toContain('<progress max=200 value=50');
    expect(run).toContain('data-scan-stop>Cancel</button>');
    expect(run).not.toContain('data-scan>');
    expect(traitsPanel({ ...m, scan: undefined }, 'en')).toBe('');
    expect(traitsPanel({ ...m, scan: undefined }, 'en', { done: 200, total: 200 })).toContain('Every byte was searched for embedded files (200 bytes).');
  });

  test('entropy', () => {
    expect(entropy(new Uint8Array(100), 0, 100)).toBe(0);
    const all = Uint8Array.from({ length: 256 }, (_, i) => i);
    expect(entropy(all, 0, 256)).toBeCloseTo(8, 6);
  });

  test('chance FF D8 FF bytes are no JPEG; a real one in the same place is', async () => {
    const jpegs = (mid: Uint8Array | number[]) => {
      const b = cat([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10], new Uint8Array(300).fill(7), mid, new Uint8Array(300).fill(0x13));
      const m = { fmt: 'PNG', err: '', groups: [], fields: [{ o: 0, n: b.length, k: 'dat', name: 'Data', val: '', desc: '', gi: 0 }] } as unknown as Parameters<typeof carve>[0];
      return carve(m, b, FORMATS, 'en', t).filter((x) => x.kind === 'embedded').map((x) => [x.name, x.o, x.n]);
    };
    expect(jpegs(cat([0xff, 0xd8, 0xff, 0xe1, 0, 0x40], new Uint8Array(200).fill(0x11)))).toEqual([]);
    // the chain runs to a scan, but no frame header came before it
    expect(jpegs([0xff, 0xd8, 0xff, 0xe1, 0, 2, 0xff, 0xda, 0, 2])).toEqual([]);
    const real = await load('jpeg/sample.jpg');
    expect(jpegs(real)).toEqual([['JPEG', 308, real.length]]);
    // extra FF fill bytes before a marker are legal
    expect(jpegs(cat(real.slice(0, 2), [0xff, 0xff], real.slice(2)))).toEqual([['JPEG', 308, real.length + 2]]);
    // but a long run of them is not followed: many candidates could each lead into the same one
    expect(jpegs(cat(real.slice(0, 2), new Uint8Array(2000).fill(0xff), real.slice(2)))).toEqual([]);
  });
});
