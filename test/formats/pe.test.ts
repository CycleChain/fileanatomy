import { describe, expect, test } from 'bun:test';
import { pe } from '../../src/formats/pe';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('PE', () => {
  test('sample: DOS header, Rich header, PE headers, sections, imports, overlay', async () => {
    const b = await load('hello.exe');
    const m = run(pe, b);
    expectCoverage(m, b.length);
    const groups = [...new Set(m.groups.map((g) => g.name))];
    expect(groups.slice(0, 8)).toEqual(['DOS header', 'DOS stub', 'Rich header', 'Alignment padding', 'PE signature', 'COFF file header', 'Optional header', 'Data directories']);
    expect(groups).toContain('Section header #1 · .rdata');
    expect(groups).toContain('Import · KERNEL32.dll');
    expect(groups.at(-1)).toBe('Overlay');
    expect(field(m, 'e_lfanew')?.val).toBe('0xB0');
    expect(field(m, 'DOS stub program')?.val).toBe('This program needs Windows.');
    expect(m.fields.filter((f) => f.name.startsWith('Tool entry')).map((f) => f.val)).toEqual(['0x104 C · build 30159 · VS 2019 16.11 (MSVC 19.29.30159)', '×3', '0x102 Linker · build 30159 · VS 2019 16.11 (MSVC 19.29.30159)', '×1']);
    expect(field(m, 'XOR key')?.val).toBe('0x537FDB94 · valid');
    expect(field(m, 'Machine')?.val).toBe('0x8664 · x64 (AMD64)');
    expect(field(m, 'NumberOfSections')?.val).toBe('3');
    expect(field(m, 'Magic')?.val).toBe('0x20B · PE32+');
    expect(field(m, 'AddressOfEntryPoint')?.val).toBe('0x1000');
    expect(field(m, 'Subsystem')?.val).toBe('0x3 · WINDOWS_CUI');
    expect(field(m, 'CheckSum')?.val).toBe('0x9292 · valid');
    expect(field(m, 'DLL name')?.val).toBe('KERNEL32.dll');
    expect(field(m, 'Function name')?.val).toBe('ExitProcess');
    expect(field(m, 'Hint')?.val).toBe('359');
    expect(field(m, '.text')).toMatchObject({ o: 0x400, n: 0x200 });
    expect(field(m, 'Overlay')).toMatchObject({ o: 0x800, n: 16 });
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('a changed byte makes the checksum mismatch', async () => {
    const b = (await load('hello.exe')).slice();
    b[0x410] ^= 1;
    expect(field(run(pe, b), 'CheckSum')?.val).toEndWith('MISMATCH');
  });

  test('regression: the Rich key is checked against the Rich checksum', async () => {
    const b = (await load('hello.exe')).slice();
    b[0x70] = 1; // a stub byte the checksum covers
    expect(field(run(pe, b), 'XOR key')?.val).toEndWith('MISMATCH');
  });

  test('regression: a short SizeOfOptionalHeader does not swallow the section table', async () => {
    const b = (await load('hello.exe')).slice();
    new DataView(b.buffer).setUint16(0xc4, 16, true);
    const m = run(pe, b);
    expectCoverage(m, b.length);
    expect(m.fields.find((f) => f.o === 0xd8)?.name).toBe('Name');
    expect(field(m, 'ImageBase')).toBeUndefined();
    expect(field(m, 'CheckSum')).toBeUndefined();
  });

  test('regression: a COFF symbol table running past the file is ignored', async () => {
    const b = (await load('hello.exe')).slice();
    const d = new DataView(b.buffer);
    d.setUint32(0xbc, 0x40, true);
    d.setUint32(0xc0, 0xffffffff, true);
    const m = run(pe, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Symbols')).toBeUndefined();
    expect(field(m, 'DOS stub program')?.val).toBe('This program needs Windows.');
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('regression: a certificate offset past the end keeps the overlay', async () => {
    const b = (await load('hello.exe')).slice();
    const d = new DataView(b.buffer);
    d.setUint32(0x158, 0x100000, true);
    d.setUint32(0x15c, 0x100, true);
    expect(field(run(pe, b), 'Overlay')).toMatchObject({ o: 0x800, n: 16 });
  });

  test('Turkish gives the same offsets with Turkish names', async () => {
    const b = await load('hello.exe');
    const en = run(pe, b);
    const tr = run(pe, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups[0]!.name).toBe('DOS başlığı');
    expect(field(tr, 'CheckSum')?.val).toBe('0x9292 · doğru');
    expect(field(tr, 'Fonksiyon adı')?.val).toBe('ExitProcess');
    expect(tr.groups.map((g) => g.name)).toContain('İçe aktarım · KERNEL32.dll');
  });

  test('plain MS-DOS executable without a PE header', () => {
    const b = new Uint8Array(160);
    b.set([0x4d, 0x5a, 160, 0, 1, 0, 0, 0, 4, 0], 0);
    b.fill(0x90, 64);
    const m = run(pe, b);
    expectCoverage(m, b.length);
    expect(field(m, 'Load module')).toMatchObject({ o: 64, n: 96 });
  });

  test('every truncation parses and stays covered', async () => {
    const b = await load('hello.exe');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(pe, b.subarray(0, n)), n);
  });

  test('300 mutations do not throw', async () => {
    const b = await load('hello.exe');
    for (const c of mutations(b, 300)) expectCoverage(run(pe, c), c.length);
  });

  test('large inputs stay fast', async () => {
    const s = await load('hello.exe');
    const big = new Uint8Array(20 << 20);
    big.set(s);
    big.fill(0x41, s.length);
    let t0 = performance.now();
    let m = run(pe, big);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, big.length);
    expect(field(m, 'Overlay')?.n).toBe(big.length - 0x800);
    // huge declared counts: sections, import descriptors spanning the whole file
    const evil = big.slice();
    evil[0xb6] = 0xff;
    evil[0xb7] = 0xff;
    t0 = performance.now();
    m = run(pe, evil);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, evil.length);
  });

  const verdict = (b: Uint8Array) => {
    const m = parse(b, 'en');
    expectCoverage(m, b.length);
    return diagnose(m, b, translator('en'));
  };

  test('a wrong CheckSum is a warning for a program and an error for a driver; a wrong Rich key is a warning', async () => {
    const b = (await load('hello.exe')).slice();
    const h = b[0x3c]! + 24;
    b[h + 64] ^= 1;
    expect(verdict(b).status).toBe('suspicious');
    expect(verdict(b).findings.some((f) => f.why === 'chk' && f.title.startsWith('Checksum does not match: CheckSum'))).toBe(true);
    b[h + 68] = 10; // EFI application
    expect(verdict(b).status).toBe('suspicious');
    b[h + 68] = 1; // NATIVE
    expect(verdict(b).status).toBe('broken');
    const rich = (await load('hello.exe')).slice();
    new DataView(rich.buffer).setUint32(h + 64, 0, true);
    rich[0x50] ^= 1;
    expect(verdict(rich)).toMatchObject({ status: 'suspicious', findings: [{ why: 'chk' }] });
  });

  test('a file cut inside the section table is broken', async () => {
    const b = await load('hello.exe');
    const h = new DataView(b.buffer, b.byteOffset).getUint32(0x3c, true);
    const table = h + 24 + b[h + 20]! + b[h + 21]! * 256;
    for (const n of [table - 4, table + 60]) expect(verdict(b.slice(0, n)).status).toBe('broken');
  });

  /** An MZ header whose e_lfanew 0x80 leads to `sig` and 400 non-zero bytes; the DOS image size it states ends past them. */
  const mz = (sig: string, lfarlc = 0x40) => {
    const b = new Uint8Array(0x80 + 402).fill(0x55, 64);
    b.set([0x4d, 0x5a, 0x0d, 1, 1, 0, 0, 0, 4, 0]);
    b[0x18] = lfarlc;
    b[0x3c] = 0x80;
    b.set([sig.charCodeAt(0), sig.charCodeAt(1)], 0x80);
    return b;
  };

  test('NE, LE and LX files: the DOS part ends at e_lfanew, the rest is one field, not appended data', () => {
    for (const sig of ['NE', 'LE', 'LX']) {
      const b = mz(sig);
      const m = parse(b, 'en');
      expect(field(m, 'Load module')).toMatchObject({ o: 64, n: 64 });
      expect(field(m, 'Signature')).toMatchObject({ o: 0x80, n: 2, val: sig });
      expect(field(m, `${sig} data`)).toMatchObject({ o: 0x82, n: 400 });
      expect(m.traits ?? []).toEqual([]);
      expect(m.tour!.map((s) => s.o)).toEqual([0, 60, 0x80]);
      expect(m.tour!.map((s) => s.say).join()).not.toContain('plain MS-DOS');
      expect(parse(b, 'tr').tour!.length).toBe(3);
      expect(verdict(b).status).toBe('healthy');
      expect(verdict(b.slice(0, 0x80 + 40)).status).toBe('broken'); // cut inside the header
    }
  });

  test('a plain MS-DOS program has a read order, and e_lfarlc below 0x40 means e_lfanew is not one', () => {
    for (const b of [mz('XX'), mz('NE', 0x1c)]) {
      const m = parse(b, 'en');
      expect(field(m, 'Signature')).toBeUndefined();
      expect(m.tour!.map((s) => s.o)).toEqual([0, 60]);
      expect(m.tour![1]!.say).toContain('plain MS-DOS program');
    }
  });

  test('a long section name is read from the string table, also without symbols', async () => {
    const s = await load('hello.exe');
    const str = Uint8Array.from('\x0e\0\0\0.eh_frame\0', (c) => c.charCodeAt(0));
    const b = new Uint8Array(0x800 + str.length);
    b.set(s.subarray(0, 0x800));
    b.set(str, 0x800);
    const d = new DataView(b.buffer);
    const h = d.getUint32(0x3c, true);
    d.setUint32(h + 24 + 64, 0, true); // CheckSum
    d.setUint32(h + 12, 0x800, true); // PointerToSymbolTable
    const q = h + 24 + d.getUint16(h + 20, true) + 40; // the header of .rdata
    b.fill(0, q, q + 8);
    b.set([0x2f, 0x34], q); // "/4"
    const m = parse(b, 'en');
    expect(String(m.fields.find((f) => f.o === q)!.val)).toStartWith('/4 → .eh_frame');
    expect(m.groups.map((g) => g.name)).toContain('Section data · .eh_frame');
    expect(field(m, 'String table')).toMatchObject({ o: 0x804, n: 10 });
    expect(verdict(b).status).toBe('healthy');
    b.set(Uint8Array.from('toString\0', (c) => c.charCodeAt(0)), 0x804); // a name every JavaScript object has
    expect(() => structuredClone(parse(b, 'en'))).not.toThrow();
    b[q + 1] = 0x39; // "/9" is inside a name; "/99" is past the table
    b[q + 2] = 0x39;
    expect(String(parse(b, 'en').fields.find((f) => f.o === q)!.val)).toMatch(/^\/99( ·|$)/);
  });

  test('.NET ReadyToRun machines and the perfmap debug entry have names', async () => {
    const b = (await load('hello.exe')).slice();
    const d = new DataView(b.buffer);
    for (const [x, name] of [[0xc020, 'x64 (.NET, macOS)'], [0xec20, 'ARM64 (.NET, macOS)'], [0xfd1d, 'x64 (.NET, Linux)'], [0xd11d, 'ARM64 (.NET, Linux)']] as const) {
      d.setUint16(b[0x3c]! + 4, x, true);
      expect(field(run(pe, b), 'Machine')?.val).toEndWith('· ' + name);
    }
  });
});
