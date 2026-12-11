import { describe, expect, test } from 'bun:test';
import { pe } from '../../src/formats/pe';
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
});
