import { describe, expect, test } from 'bun:test';
import type { Model } from '../../src/core/model';
import { parse } from '../../src/formats';
import { pe } from '../../src/formats/pe';
import { entropy, imphash, md5, richTool } from '../../src/formats/pe-traits';
import { loadPresets } from '../../src/site/presets';
import { expectCoverage, field, load, mutations, run } from '../helpers';

// pe-dotnet.exe: Mono csc, /deterministic /debug:full /platform:anycpu32bitpreferred /pathmap to C:\src
// pe-signed.exe: hello.exe with a WIN_CERTIFICATE holding an `openssl cms -sign` SignedData (throwaway EC test keys)
// pe-upx-synthetic.exe: written by a script, not by the packer: UPX section names, the marker and random bytes
const fixture = async (name: string) => new Uint8Array(await Bun.file(`test/fixtures/${name}`).arrayBuffer());
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));
const traits = (m: Model, kind: string) => (m.traits ?? []).filter((x) => x.kind === kind);
const FIXTURES = ['pe-dotnet.exe', 'pe-signed.exe', 'pe-upx-synthetic.exe'];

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
    expect(traits(m, 'linker')[0]!.why).toContain('may have been edited');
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

  test('packers: section names, the UPX marker and the entropy heuristic, each on its evidence', async () => {
    const b = await fixture('pe-upx-synthetic.exe');
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    const p = traits(m, 'packer');
    expect(p.map((x) => [x.name, x.detail])).toEqual([
      ['UPX', undefined],
      ['UPX', '3.96'],
      ['Likely packed or encrypted', 'UPX1 · entropy 7.90'],
    ]);
    expect(ascii(b, p[0]!.o, 4)).toBe('UPX0');
    expect(ascii(b, p[1]!.o, p[1]!.n)).toBe('3.96\0UPX!');
    expect(p[2]).toMatchObject({ o: 0x400, n: 0x800 });
    expect(p[2]!.why).toStartWith('Heuristic, not proof');
    expect(field(m, 'UPX marker')?.val).toBe('UPX!');
  });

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
      expect(tr.traits!.map((x) => [x.kind, x.o, x.n])).toEqual(en.traits!.map((x) => [x.kind, x.o, x.n]));
      for (const x of tr.traits!) expect(x.why).not.toBe(en.traits!.find((y) => y.o === x.o && y.kind === x.kind)!.why);
    }
  });

  test('every trait points inside the file; damaged fixtures never throw', async () => {
    for (const f of FIXTURES) {
      const b = await fixture(f);
      expect(b.length).toBeLessThan(64 * 1024);
      for (const x of parse(b, 'en').traits!) expect(x.o + x.n).toBeLessThanOrEqual(b.length);
      for (const c of mutations(b, 300)) expectCoverage(run(pe, c), c.length);
    }
  });
});
