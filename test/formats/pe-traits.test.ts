import { describe, expect, test } from 'bun:test';
import type { Model } from '../../src/core/model';
import { parse } from '../../src/formats';
import { pe } from '../../src/formats/pe';
import { HOT, authenticode, entropy, imphash, md5, richTool } from '../../src/formats/pe-traits';
import { loadPresets } from '../../src/site/presets';
import { expectCoverage, field, load, mutations, run } from '../helpers';

// pe-dotnet.exe: Mono csc, /deterministic /debug:full /platform:anycpu32bitpreferred /pathmap to C:\src
// pe-signed.exe: hello.exe with a WIN_CERTIFICATE holding an `openssl cms -sign` SignedData (throwaway EC test keys)
// Real tool output, built on macOS with the tools named; a C table of 24 000 pseudo-random 4-bit values gives the packer
// something to compress (x = x * 1103515245 + 12345 mod 2^31, value (x >> 16) & 15, seed 12345):
// pe-lld.exe: clang-cl --target=x86_64-pc-windows-msvc /c /O2 /GS- (a mainCRTStartup returning 42), then rust-lld -flavor link
//   /Brepro /entry:mainCRTStartup /subsystem:console /nodefaultlib. The LLVM linker writes no Rich header, so it has none.
// upx.exe: the same link of the table program, then upx 5.3.1 -9 (26 112 -> 18 944 byte).
// nsis.exe: makensis 3.13 on `Unicode false`, Name "Sample", OutFile, RequestExecutionLevel user, one empty Section.
// nsis-unicode.exe: the same script on `Unicode true` (x86-unicode stub). makensis on macOS aborts with std::bad_alloc
//   at "Generating language tables" when no locale is set (LANG unset, C locale); LANG=en_US.UTF-8 builds it.
// Inno Setup 7.1.1 output is 2.1 MB (1.5 MB as xz), so its test builds one when iscc is on PATH.
const fixture = async (name: string) => new Uint8Array(await Bun.file(`test/fixtures/${name}`).arrayBuffer());
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const traits = (m: Model, kind: string) => (m.traits ?? []).filter((x) => x.kind === kind);
const FIXTURES = ['pe-dotnet.exe', 'pe-signed.exe', 'pe-lld.exe', 'upx.exe', 'nsis.exe', 'nsis-unicode.exe'];

/** A minimal PE32 with one .idata section at file 0x200 / RVA 0x1000 holding the given imports (numbers import by ordinal). */
function mkpe(imports: [string, (string | number)[]][]) {
  const b = new Uint8Array(0x4000);
  const v = new DataView(b.buffer);
  b.set([0x4d, 0x5a]);
  v.setUint32(0x3c, 0x40, true);
  b.set([0x50, 0x45, 0, 0], 0x40);
  v.setUint16(0x44, 0x14c, true);
  v.setUint16(0x46, 1, true);
  v.setUint16(0x54, 0xe0, true);
  v.setUint16(0x56, 0x102, true);
  v.setUint16(0x58, 0x10b, true);
  v.setUint32(0x58 + 92, 16, true);
  v.setUint32(0x58 + 104, 0x1000, true); // import directory RVA
  v.setUint32(0x58 + 108, (imports.length + 1) * 20, true);
  b.set([0x2e, 0x69, 0x64, 0x61, 0x74, 0x61], 0x138);
  v.setUint32(0x138 + 8, 0x3e00, true);
  v.setUint32(0x138 + 12, 0x1000, true);
  v.setUint32(0x138 + 16, 0x3e00, true);
  v.setUint32(0x138 + 20, 0x200, true);
  const off = (rva: number) => rva - 0x1000 + 0x200;
  let next = 0x1000 + (imports.length + 1) * 20;
  imports.forEach(([dll, fns], i) => {
    const d = off(0x1000 + i * 20);
    const ilt = next;
    next += (fns.length + 1) * 4;
    v.setUint32(d, ilt, true);
    v.setUint32(d + 16, ilt, true);
    v.setUint32(d + 12, next, true);
    b.set(new TextEncoder().encode(dll), off(next));
    next += dll.length + 2;
    fns.forEach((fn, k) => {
      if (typeof fn === 'number') return v.setUint32(off(ilt + k * 4), 0x80000000 | fn, true);
      v.setUint32(off(ilt + k * 4), next, true);
      b.set(new TextEncoder().encode(fn), off(next) + 2);
      next += fn.length + 4;
    });
  });
  return b;
}
/** A DER TLV with a definite length. */
const der = (tag: number, ...parts: Uint8Array[]) => {
  const n = parts.reduce((s, p) => s + p.length, 0);
  const len = n < 0x80 ? [n] : [0x84, n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const out = new Uint8Array(1 + len.length + n);
  out.set([tag, ...len]);
  let o = 1 + len.length;
  for (const p of parts) out.set(p, (o += p.length) - p.length);
  return out;
};
const u8 = (...x: number[]) => Uint8Array.from(x);

describe('PE traits', () => {
  test('md5, imphash and entropy helpers', () => {
    for (const s of ['', 'abc', 'The quick brown fox jumps over the lazy dog', 'x'.repeat(55), 'y'.repeat(56), 'z'.repeat(64), 'kernel32.exitprocess,'.repeat(40)])
      expect(md5(s)).toBe(new Bun.CryptoHasher('md5').update(s).digest('hex'));
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(imphash([['KERNEL32.dll', 'ExitProcess'], ['WS2_32.DLL', 'ord115'], ['x.ocx', 'A'], ['y.exe', 'B']])).toBe(md5('kernel32.exitprocess,ws2_32.ord115,x.a,y.exe.b'));
    expect(entropy(new Uint8Array(100), 0, 100)).toBe(0);
    expect(entropy(Uint8Array.from({ length: 512 }, (_, i) => i & 255), 0, 512)).toBe(8);
  });

  test('Rich ids: exact build, build outside the table, older generations, unknown ids', () => {
    expect(richTool(0x102, 30159)).toEqual({ tool: 'Linker', role: 'linker', vs: 'VS 2019 16.11 (MSVC 19.29.30159)', exact: true });
    expect(richTool(0x105, 33000)).toEqual({ tool: 'C++', role: 'compiler', vs: 'VS 2022 (17.x) or later', exact: false });
    expect(richTool(0x103, 24000)).toMatchObject({ tool: 'Masm', vs: 'VS 2015 (14.0)', exact: false });
    expect(richTool(0xe1, 40629)).toMatchObject({ tool: 'C++', role: 'compiler', vs: 'Visual Studio 2013 (12.0)' });
    expect(richTool(0x9d, 40219)).toMatchObject({ tool: 'Linker', vs: 'Visual Studio 2010 (10.0)' });
    expect(richTool(0x500, 1)).toEqual({ tool: '', role: 'other', vs: '', exact: false });
  });

  test('sample: Rich entries become compiler and linker traits over their 8 bytes; imphash in the import directory', async () => {
    const b = await load('hello.exe');
    const m = parse(b, 'en');
    const [c] = traits(m, 'compiler');
    const [l] = traits(m, 'linker');
    expect(c).toMatchObject({ name: 'MSVC C compiler', detail: 'VS 2019 16.11 (MSVC 19.29.30159) · build 30159 · ×3', o: 0x90, n: 8 });
    expect(l).toMatchObject({ name: 'Microsoft linker', o: 0x98, n: 8 });
    expect(l!.why).toContain('build 30159 is in the release table');
    // the evidence decodes, with the key after “Rich”, to the product and build the trait names
    const key = new DataView(b.buffer).getUint32(0xa4, true);
    expect((new DataView(b.buffer).getUint32(l!.o, true) ^ key) >>> 0).toBe((0x102 << 16) | 30159);
    expect(field(m, 'Import table · RVA')?.val).toBe('0x2010 · imphash ' + md5('kernel32.exitprocess'));
    expect(m.fields.find((f) => f.name === 'Name' || f.name.startsWith('Name'))?.val).toMatch(/^\.text · entropy \d\.\d\d$/);
    expect(traits(m, 'packer')).toEqual([]);
  });

  test('a Rich header whose checksum fails says the header may be edited', async () => {
    const b = (await load('hello.exe')).slice();
    b[0x70] = 1;
    const m = parse(b, 'en');
    expect(traits(m, 'linker')[0]!.notes!.join(' ')).toContain('may have been edited');
  });

  test('.NET: CLR header, flags bits, metadata root, streams, language and debug traits', async () => {
    const b = await fixture('pe-dotnet.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad)).toBe(false);
    const flags = m.fields.find((f) => f.name === 'Flags' && f.bits);
    expect(flags?.val).toBe('0x20003 · ILONLY | 32BITREQUIRED | 32BITPREFERRED');
    expect(m.fields.find((f) => f.val === 'BSJB')).toMatchObject({ name: 'Signature', k: 'sig' });
    expect(field(m, 'Version')).toBeDefined();
    expect(m.fields.filter((f) => f.name === 'Name' && f.k === 'str' && f.val.startsWith('#')).map((f) => f.val)).toEqual(['#~', '#Strings', '#US', '#GUID', '#Blob']);
    const [lang] = traits(m, 'language');
    expect(lang).toMatchObject({ name: '.NET (CIL)', detail: 'v4.0.30319 · IL-only · 32-bit preferred' });
    expect(ascii(b, lang!.o, 4)).toBe('BSJB');
    expect(ascii(b, lang!.o + 16, 10)).toBe('v4.0.30319');
    const [dbg] = traits(m, 'debug');
    expect(dbg!.name).toBe('PDB (CodeView RSDS)');
    expect(dbg!.detail).toStartWith('C:\\src\\dotnet.pdb · {');
    expect(ascii(b, dbg!.o, 4)).toBe('RSDS');
    expect(ascii(b, dbg!.o + 24, dbg!.n - 25)).toBe('C:\\src\\dotnet.pdb');
    expect(field(m, 'PDB path')?.val).toBe('C:\\src\\dotnet.pdb');
    expect(field(m, 'Import table · RVA')?.val).toEndWith(md5('mscoree._corexemain'));
  });

  test('debug type 21 is the .NET perfmap entry', async () => {
    const b = (await fixture('pe-dotnet.exe')).slice();
    const f = parse(b, 'en').fields.find((x) => x.name === 'Type' && String(x.val).includes('CODEVIEW'))!;
    b[f.o] = 21;
    expect(parse(b, 'en').fields.find((x) => x.o === f.o)!.val).toBe('21 · R2R_PERFMAP');
  });

  test('Authenticode: PKCS#7 structure, embedded certificates, signer trait without claiming validity', async () => {
    const b = await fixture('pe-signed.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.bad || f.k === 'gap')).toBe(false);
    expect(field(m, 'wCertificateType')?.val).toBe('0x2 · PKCS#7 SignedData');
    expect(field(m, 'contentType')?.val).toBe('signedData');
    expect(field(m, 'digestAlgorithms')?.val).toBe('SHA-256');
    expect(m.fields.filter((f) => f.name === 'Name attribute').map((f) => f.val)).toContain('CN = Test Signer');
    expect(field(m, 'issuerAndSerialNumber')?.val).toBe('Test Root CA · matches an embedded certificate');
    expect(field(m, 'Overlay')).toMatchObject({ o: 0x800, n: 16 });
    const [s] = traits(m, 'signature');
    expect(s).toMatchObject({ name: 'Authenticode', detail: 'Test Signer · issued by Test Root CA' });
    expect(s!.why).toContain('not verified');
    expect(ascii(b, s!.o, s!.n)).toContain('Test Signer');
    expect(b[s!.o]).toBe(0x30);
  });

  test('packers on real UPX 5.3.1 output: section names, the marker and the entropy heuristic, each on its evidence', async () => {
    const b = await fixture('upx.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    const p = traits(m, 'packer');
    expect(p.map((x) => [x.name, x.detail])).toEqual([
      ['UPX', undefined],
      ['UPX', '5.31'],
      ['Likely packed or encrypted', 'UPX1 · entropy 7.70'],
    ]);
    expect(ascii(b, p[0]!.o, 4)).toBe('UPX0');
    // UPX 5.3.1 starts the marker 3 bytes before SizeOfHeaders (0x200), so it runs into UPX1's data
    expect(p[1]).toMatchObject({ o: 0x1f8, n: 9 });
    expect(ascii(b, p[1]!.o, p[1]!.n)).toBe('5.31\0UPX!');
    expect(p[2]).toMatchObject({ o: 0x200, n: 0x4600 });
    expect(p[2]!.why).toStartWith('Heuristic, not proof');
    expect(field(m, 'UPX marker')?.val).toBe('UPX!');
    expect(traits(m, 'overlay')).toEqual([]);
  });

  test('the 28 bytes after the UPX marker are the pack header, as far as the PE headers go', async () => {
    const b = mkpe([['a.dll', ['f']]]);
    b.set(Uint8Array.from('3.01\0UPX!', (c) => c.charCodeAt(0)), 0x1d7);
    b.fill(0x11, 0x1e0, 0x1fc);
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(field(m, 'UPX PackHeader')).toMatchObject({ o: 0x1e0, n: 28 });
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    b.copyWithin(0x1e5, 0x1d7, 0x1fc).fill(0, 0x1d7, 0x1e5); // the marker ends 18 bytes before the first section
    expect(field(parse(b, 'en'), 'UPX PackHeader')).toMatchObject({ o: 0x1ee, n: 18 });
    expect(field(parse(await fixture('upx.exe'), 'en'), 'UPX PackHeader')).toBeUndefined();
  });

  test('packed threshold: unpacked code in the repo stays below it, high-entropy UPX output above it', async () => {
    // the distribution behind HOT (Wine PE max 6.68, system Mach-O max 7.23) is in pe-traits.ts; this checks the repo's own files
    const execEntropy = (b: Uint8Array) => {
      const v = new DataView(b.buffer, b.byteOffset);
      const pe = v.getUint32(0x3c, true);
      const at = pe + 24 + v.getUint16(pe + 20, true);
      return Array.from({ length: v.getUint16(pe + 6, true) }, (_, i) => at + i * 40)
        .filter((q) => v.getUint32(q + 36, true) & 0x20000020 && v.getUint32(q + 16, true) >= 512)
        .map((q) => entropy(b, v.getUint32(q + 20, true), v.getUint32(q + 20, true) + v.getUint32(q + 16, true)));
    };
    const plain = [...(await Promise.all(['pe-dotnet.exe', 'pe-signed.exe', 'nsis.exe'].map(fixture))), await load('hello.exe')].flatMap(execEntropy);
    expect(plain.length).toBeGreaterThan(2);
    for (const h of plain) expect(h).toBeLessThan(HOT - 0.5);
    const [upx] = execEntropy(await fixture('upx.exe'));
    expect(upx).toBeGreaterThan(HOT);
    expect(upx).toBeCloseTo(7.7, 1);
  });

  test('real UPX output of a well-compressing program is below the threshold, and still found by its names and marker', async () => {
    // upx-low.exe: UPX 5.3.1 -9 of a 24 000-byte table masked to one bit (clang + rust-lld, /subsystem:console)
    const b = await fixture('upx-low.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    const v = new DataView(b.buffer);
    const pe = v.getUint32(0x3c, true);
    const q = pe + 24 + v.getUint16(pe + 20, true) + 40; // UPX1, the second section
    expect(ascii(b, q, 4)).toBe('UPX1');
    const h = entropy(b, v.getUint32(q + 20, true), v.getUint32(q + 20, true) + v.getUint32(q + 16, true));
    expect(h).toBeLessThan(7);
    expect(traits(m, 'packer').map((x) => [x.name, x.detail])).toEqual([
      ['UPX', undefined],
      ['UPX', '5.31'],
    ]);
  });

  test('LLVM linker output has no Rich header, so no compiler or linker finding comes from one', async () => {
    const b = await fixture('pe-lld.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    expect(field(m, 'DanS')).toBeUndefined();
    expect(m.traits ?? []).toEqual([]);
  });

  test('real NSIS 3.13 installer: the first header in the overlay is the evidence', async () => {
    const b = await fixture('nsis.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    const [i] = traits(m, 'installer');
    expect(i).toMatchObject({ name: 'NSIS', o: 0x9200 });
    expect(ascii(b, i!.o + 8, 12)).toBe('NullsoftInst');
    expect(new DataView(b.buffer).getUint32(i!.o + 4, true)).toBe(0xdeadbeef);
    expect(traits(m, 'overlay')[0]).toMatchObject({ o: 0x9200, n: b.length - 0x9200 });
  });

  test('real NSIS 3.13 Unicode installer: the same overlay header marks it', async () => {
    const b = await fixture('nsis-unicode.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    const [i] = traits(m, 'installer');
    expect(i).toMatchObject({ name: 'NSIS', o: 0x9600 });
    expect(ascii(b, i!.o + 8, 12)).toBe('NullsoftInst');
    expect(new DataView(b.buffer).getUint32(i!.o + 4, true)).toBe(0xdeadbeef);
    expect(traits(m, 'overlay')[0]).toMatchObject({ o: 0x9600, n: b.length - 0x9600 });
  });

  const iscc = Bun.which('iscc');
  test.skipIf(!iscc)('real Inno Setup installer, built now with iscc (skipped when iscc is not on PATH)', async () => {
    const fs = await import('node:fs');
    const dir = fs.mkdtempSync((await import('node:os')).tmpdir() + '/fa-inno-');
    try {
      // a native Windows iscc takes the path as it is; elsewhere iscc runs under Wine, whose Z: drive is the Unix root
      const win = (x: string) => (process.platform === 'win32' ? x : 'Z:' + x.replaceAll('/', '\\'));
      await Bun.write(`${dir}/s.iss`, `[Setup]\nAppName=Sample\nAppVersion=1.0\nDefaultDirName={autopf}\\Sample\nOutputDir=${win(dir)}\nOutputBaseFilename=inno\nPrivilegesRequired=lowest\n`);
      const r = Bun.spawnSync([iscc!, '/Q', win(`${dir}/s.iss`)]);
      expect(r.exitCode).toBe(0);
      const b = new Uint8Array(await Bun.file(`${dir}/inno.exe`).arrayBuffer());
      const m = parse(b, 'en');
      expectCoverage(m, b.length);
      const [i] = traits(m, 'installer');
      expect(i!.name).toBe('Inno Setup');
      expect(ascii(b, i!.o, 23)).toBe('Inno Setup Setup Data (');
      expect(i!.detail).toMatch(/^\d+\.\d+\.\d+/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  test('no packer, .NET or signature traits on the plain presets', async () => {
    for (const p of await loadPresets('pe')) {
      const m = parse(await load(`pe/${p.file}`), 'en');
      expect((m.traits ?? []).filter((x) => x.kind !== 'compiler' && x.kind !== 'linker' && x.kind !== 'overlay')).toEqual([]); // hello.exe carries a deliberate 16-byte overlay
    }
  });

  test('Turkish: same fields and evidence, Turkish reasons', async () => {
    for (const f of FIXTURES) {
      const b = await fixture(f);
      const en = parse(b, 'en');
      const tr = parse(b, 'tr');
      expect(tr.fields.map((x) => [x.o, x.n, x.k])).toEqual(en.fields.map((x) => [x.o, x.n, x.k]));
      expect((tr.traits ?? []).map((x) => [x.kind, x.o, x.n])).toEqual((en.traits ?? []).map((x) => [x.kind, x.o, x.n]));
      for (const x of tr.traits ?? []) expect(x.why).not.toBe(en.traits!.find((y) => y.o === x.o && y.kind === x.kind)!.why);
    }
  });

  test('imphash resolves ws2_32/wsock32/oleaut32 ordinals to names as pefile does', () => {
    // pefile 2024.8.26 get_imphash() of this import list: 500b402d7a23ede01be017f400431ba8
    const m = parse(mkpe([['WS2_32.dll', [115, 'connect']], ['OLEAUT32.dll', [2, 6]], ['KERNEL32.dll', ['ExitProcess']]]), 'en');
    expect(field(m, 'Import table · RVA')?.val).toBe('0x1000 · imphash 500b402d7a23ede01be017f400431ba8');
    // other DLLs, and an ordinal outside the table, stay ord<N>
    const o = parse(mkpe([['foo.dll', [7]], ['wsock32.dll', [9999]]]), 'en');
    expect(field(o, 'Import table · RVA')?.val).toBe('0x1000 · imphash ' + md5('foo.ord7,wsock32.ord9999'));
  });

  test('imphash reads import names up to 512 bytes, as pefile does', () => {
    const long = '?' + 'A'.repeat(299);
    const m = parse(mkpe([['MSVCP140.dll', [long]]]), 'en');
    // pefile 2024.8.26 get_imphash(): d565073200cb714e0e3bbfd3c901cac1
    expect(field(m, 'Import table · RVA')?.val).toBe('0x1000 · imphash d565073200cb714e0e3bbfd3c901cac1');
    expect(field(parse(mkpe([['x.dll', ['B'.repeat(600)]]]), 'en'), 'Import table · RVA')?.val).toBe('0x1000 · imphash ' + md5('x.' + 'b'.repeat(512)));
  });

  test('Rich build table: VS 2022 17.0/17.1 and VS 2017 15.x builds map to their own release', () => {
    expect(richTool(0x105, 30705)).toEqual({ tool: 'C++', role: 'compiler', vs: 'VS 2022 17.0 (MSVC 19.30.30705)', exact: true, unsure: true });
    expect(richTool(0x105, 31104).vs).toBe('VS 2022 17.1 (MSVC 19.31.31104)');
    expect(richTool(0x105, 25017).vs).toBe('VS 2017 15.0 (MSVC 19.10.25017)');
    expect(richTool(0x105, 25019).vs).toBe('VS 2017 15.1/15.2 (MSVC 19.10.25019)');
    expect(richTool(0x105, 25547).vs).toBe('VS 2017 15.4 (MSVC 19.11.25547)');
    expect(richTool(0x105, 30401)).toMatchObject({ vs: 'VS 2022 17.0 preview (MSVC 19.30.30401)', exact: true, unsure: true });
  });

  test('Rich build table: only builds Microsoft publishes are certain', () => {
    // learn.microsoft.com/cpp/overview/compiler-versions: minimum _MSC_FULL_VER of 16.8, 16.9, 16.10, 16.11
    expect(richTool(0x105, 29333)).toMatchObject({ vs: 'VS 2019 16.8 (MSVC 19.28.29333)', exact: true });
    expect(richTool(0x105, 29909).vs).toStartWith('VS 2019 16.8 ');
    expect(richTool(0x105, 29910).vs).toStartWith('VS 2019 16.9 ');
    expect(richTool(0x105, 29917)).toMatchObject({ vs: 'VS 2019 16.10 (MSVC 19.29.29917)', exact: true });
    expect(richTool(0x105, 30128).vs).toStartWith('VS 2019 16.10 ');
    expect(richTool(0x105, 30129).vs).toStartWith('VS 2019 16.11 ');
    for (const b of [29333, 29910, 29917, 30129, 33519]) expect(richTool(0x105, b).unsure).toBeUndefined();
    // predefined-macros: 19.39.33519 is 17.9.0; neighbouring builds come from public logs only
    expect(richTool(0x105, 33519).vs).toBe('VS 2022 17.9 (MSVC 19.39.33519)');
    expect(richTool(0x105, 33521)).toMatchObject({ vs: 'VS 2022 17.9 (MSVC 19.39.33521)', unsure: true });
    expect(richTool(0x105, 35207).unsure).toBe(true);
  });

  test('Turkish: Rich entry values and trait details use “derleme” and “entropi”', async () => {
    const m = parse(await load('hello.exe'), 'tr');
    expect(m.fields.filter((f) => f.name.startsWith('Araç kaydı'))[0]!.val).toBe('0x104 C · derleme 30159 · VS 2019 16.11 (MSVC 19.29.30159)');
    expect(traits(m, 'compiler')[0]!.detail).toBe('VS 2019 16.11 (MSVC 19.29.30159) · derleme 30159 · ×3');
    const p = traits(parse(await fixture('upx.exe'), 'tr'), 'packer').find((x) => x.detail?.includes('entropi'));
    expect(p?.detail).toMatch(/ · entropi \d\.\d\d$/);
  });

  test('a huge BMPString in the signer issuer decodes without overflowing the call stack', () => {
    const name = 1_200_000;
    const bmp = new Uint8Array(name * 2).fill(0x41).map((x, i) => (i & 1 ? x : 0));
    const iss = der(0x30, der(0x31, der(0x30, der(6, u8(0x55, 4, 3)), der(0x1e, bmp))));
    const sd = der(0x30, der(2, u8(1)), der(0x31), der(0x30, der(6, u8(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 7, 1))), der(0x31, der(0x30, der(2, u8(1)), der(0x30, iss, der(2, u8(1))))));
    const blob = der(0x30, der(6, u8(0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 1, 7, 2)), der(0xa0, sd));
    const t0 = performance.now();
    const m = run((b, B) => void authenticode(b, B, 0, b.length, 'sig'), blob);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(field(m, 'issuerAndSerialNumber')?.val).toStartWith('AAAA');
  });

  test('section entropy work is capped when 96 headers cover the whole file', () => {
    const L = 16 * 1024 * 1024;
    const b = new Uint8Array(L);
    for (let i = 0x2000; i < L; i++) b[i] = (i * 2654435761) >>> 24;
    const v = new DataView(b.buffer);
    b.set([0x4d, 0x5a]);
    v.setUint32(0x3c, 0x40, true);
    b.set([0x50, 0x45, 0, 0], 0x40);
    v.setUint16(0x44, 0x14c, true);
    v.setUint16(0x46, 96, true);
    v.setUint16(0x54, 0xe0, true);
    v.setUint16(0x58, 0x10b, true);
    v.setUint32(0x58 + 92, 16, true);
    // every header covers almost the whole file, each by a different size so a range cache alone does not help
    for (let i = 0; i < 96; i++) {
      const q = 0x138 + i * 40;
      b.set([0x2e, 0x74], q);
      v.setUint32(q + 8, L, true);
      v.setUint32(q + 12, 0x1000, true);
      v.setUint32(q + 16, L - i, true);
    }
    const t0 = performance.now();
    const m = run(pe, b);
    expect(performance.now() - t0).toBeLessThan(500);
    const names = m.fields.filter((f) => f.name === 'Name' && String(f.val).startsWith('.t')).map((f) => String(f.val));
    expect(names).toHaveLength(96);
    expect(names[0]).toMatch(/^\.t · entropy \d\.\d\d$/);
    expect(names.slice(1).filter((x) => x !== '.t · entropy skipped (overlapping sections)')).toEqual([]);
  });

  test('every trait points inside the file; damaged fixtures never throw', async () => {
    for (const f of FIXTURES) {
      const b = await fixture(f);
      expect(b.length).toBeLessThan(64 * 1024);
      for (const x of parse(b, 'en').traits ?? []) expect(x.o + x.n).toBeLessThanOrEqual(b.length);
      for (const c of mutations(b, 300)) expectCoverage(run(pe, c), c.length);
    }
  });
});
