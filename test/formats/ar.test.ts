import { describe, expect, test } from 'bun:test';
import { ar, arEntries, arMatch } from '../../src/formats/ar';
import { fatEntries } from '../../src/formats/macho';
import { archiveEntries } from '../../src/core/archive';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { MAX_STEPS } from '../../src/core/model';
import { parse } from '../../src/formats';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const FILES = ['sample.a', 'presets/macos.a', 'presets/windows.lib', 'presets/import.lib', 'presets/thin.a', 'presets/cut.a'];
const member = (name: string, data: Uint8Array | string, size: number | string = data.length) =>
  Buffer.concat([
    Buffer.from(`${name.padEnd(16)}${'0'.padEnd(12)}${'0'.padEnd(6)}${'0'.padEnd(6)}${'644'.padEnd(8)}${String(size).padEnd(10)}\`\n`),
    Buffer.from(data as string),
    Buffer.from(data.length & 1 ? '\n' : ''),
  ]);
const lib = (...parts: Uint8Array[]) => new Uint8Array(Buffer.concat([Buffer.from('!<arch>\n'), ...parts]));
const state = (b: Uint8Array) => diagnose(run(ar, b), b, translator('en')).status;
const symbols = (b: Uint8Array) => run(ar, b).fields.filter((f) => /^Symbol \d+$/.test(f.name)).map((f) => f.val);
const be = (...n: number[]) => { const o = Buffer.alloc(n.length * 4); n.forEach((v, i) => o.writeUInt32BE(v, i * 4)); return o; };

describe('ar', () => {
  test('GNU: symbols lead to members, long names come from “//”, objects are named', async () => {
    const b = await load('ar/sample.a');
    const m = run(ar, b);
    expectCoverage(m, b.length);
    expect(symbols(b)).toEqual(['greet → greet.o @ 0xD2', 'greet_count → greet.o @ 0xD2', 'add → add.o @ 0x4B6', 'multiply → a_member_with_a_long_name.o @ 0x6FA']);
    expect(field(m, 'Member data')?.val).toBe('936 byte · ELF object · x86-64');
    expect(state(b)).toBe('healthy');
    expect(arEntries(b).map((e) => [e.path, e.size])).toEqual([['greet.o', 936], ['add.o', 520], ['a_member_with_a_long_name.o', 544]]);
  });

  test('macOS: little-endian sorted table, names in front of the data are not part of the member', async () => {
    const b = await load('ar/presets/macos.a');
    expect(symbols(b).map((s) => s.split(' @')[0])).toEqual(['_add → add.o', '_greet → greet.o', '_greet_count → greet.o', '_multiply → a_member_with_a_long_name.o']);
    for (const e of arEntries(b)) {
      const [o] = e.data!.runs[0]!;
      expect([...b.subarray(o, o + 4)]).toEqual([0xcf, 0xfa, 0xed, 0xfe]);
    }
  });

  test('Windows: both linker members agree; import records name the function and the DLL', async () => {
    const b = await load('ar/presets/windows.lib');
    const all = symbols(b);
    expect(all.length).toBe(10);
    expect(all.slice(5).sort()).toEqual(all.slice(0, 5).sort());
    const im = await load('ar/presets/import.lib');
    expect(run(ar, im).fields.some((f) => f.val === '36 byte · import record · greet from greet.dll · x86-64')).toBe(true);
  });

  test('thin: members are listed with their size but cannot be opened', async () => {
    const b = await load('ar/presets/thin.a');
    expect(arMatch(b)).toBe(true);
    expect(state(b)).toBe('healthy');
    expect(field(run(ar, b), 'Member data')).toBeUndefined();
    const e = arEntries(b);
    expect(e.map((x) => [x.path, x.size, x.data])).toEqual([['obj/greet.o', 936, undefined], ['obj/add.o', 520, undefined], ['obj/a_member_with_a_long_name.o', 544, undefined]]);
  });

  test('64-bit tables', () => {
    const name = Buffer.from('f\0');
    const at = 8 + 60 + 18;
    const b = lib(member('/SYM64/', Buffer.concat([be(0, 1), be(0, at), name])), member('f.o/', 'data'));
    expect(symbols(b)).toEqual([`f → f.o @ 0x${at.toString(16).toUpperCase()}`]);
    expect(state(b)).toBe('healthy');
    const far = lib(member('/SYM64/', Buffer.concat([be(0, 1), be(0xffffffff, at), name])), member('f.o/', 'data'));
    expect(state(far)).not.toBe('healthy');
  });

  test('a symbol that leads to no member header, a cut member and a bad size are found', async () => {
    const b = (await load('ar/sample.a')).slice();
    b[0x4b] = 0xd3;
    expect(state(b)).not.toBe('healthy');
    const cut = await load('ar/presets/cut.a');
    expect(state(cut)).toBe('broken');
    expect(arEntries(cut).map((e) => e.path)).toEqual(['greet.o', 'add.o']);
    expect(state(lib(member('a.o/', 'abcd', 'x')))).toBe('broken');
    expect(state(lib(member('a.o/', 'abcd'), Buffer.from('b.o/')))).toBe('broken');
  });

  test('odd members, empty members and an empty archive are healthy', () => {
    expect(state(lib(member('a.o/', 'abc'), member('b.o/', ''), member('c.o/', 'x')))).toBe('healthy');
    const none = lib();
    expectCoverage(run(ar, none), 8);
    expect(arEntries(none)).toEqual([]);
  });

  test('the extra linker tables of a Windows library are named and not listed as files', () => {
    const b = lib(member('/<XFGHASHMAP>/', 'abcd'), member('a.obj/', 'data'));
    expect(run(ar, b).groups[1]!.name).toBe('Linker table · /<XFGHASHMAP>');
    expect(archiveEntries('ar archive', b)!.map((e) => e.path)).toEqual(['a.obj']);
  });

  test('counts that the file cannot hold do not run away', () => {
    const t0 = performance.now();
    for (const n of [0xffffffff, 0x7fffffff, 0x3fffffff]) {
      const b = lib(member('/', Buffer.concat([be(n), Buffer.alloc(4000)])), member('a.o/', 'x'));
      expectCoverage(run(ar, b), b.length);
      expect(state(b)).not.toBe('healthy');
    }
    // a table of names without an end must not be read again for every member
    const many = lib(member('//', 'n'.repeat(200000)), ...Array.from({ length: 5000 }, (_, i) => member('/' + i, '')));
    expectCoverage(run(ar, many), many.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('a universal library lists one archive per CPU', async () => {
    const [x, y] = [await load('ar/sample.a'), await load('ar/presets/macos.a')];
    const b = new Uint8Array(4096 + 4096 + y.length);
    b.set(be(0xcafebabe, 2, 0x01000007, 3, 4096, x.length, 12, 0x0100000c, 0, 8192, y.length, 12));
    b.set(x, 4096);
    b.set(y, 8192);
    const m = parse(b);
    expect(m.fmt).toBe('Mach-O');
    const e = archiveEntries(m.fmt, b)!;
    expect(e.map((v) => [v.path, v.data!.runs])).toEqual([['x86-64.a', [[4096, x.length]]], ['ARM64.a', [[8192, y.length]]]]);
    expect(fatEntries(await load('macho/hello.macho'))).toBeNull();
  });

  test('tour and fields agree in both languages', async () => {
    for (const f of FILES) {
      const b = await load('ar/' + f);
      const [en, tr] = [parse(b, 'en'), parse(b, 'tr')];
      expect(tr.fields.map((x) => [x.o, x.n])).toEqual(en.fields.map((x) => [x.o, x.n]));
      expect(tr.tour!.map((s) => [s.o, s.n])).toEqual(en.tour!.map((s) => [s.o, s.n]));
      expect(en.tour!.length).toBeGreaterThan(2);
      expect(en.tour!.length).toBeLessThan(MAX_STEPS);
      for (const [i, s] of en.tour!.entries()) {
        expect(s.n > 0 && s.o + s.n <= b.length).toBe(true);
        expect(tr.tour![i]!.say).not.toBe(s.say);
      }
    }
  });

  test('damaged and cut files never throw and stay covered', async () => {
    for (const f of FILES) {
      const b = await load('ar/' + f);
      const cuts = Array.from({ length: 60 }, (_, i) => b.subarray(0, Math.ceil((b.length * (i + 1)) / 61)));
      for (const c of [...mutations(b, 400), ...cuts]) {
        const [en, tr] = [run(ar, c), run(ar, c, 'tr')];
        expectCoverage(en, c.length);
        expect(tr.fields.length).toBe(en.fields.length);
        for (const m of [en, tr]) expect(m.fields.map((x) => x.val + x.desc).join()).not.toMatch(/undefined|\bNaN\b|Infinity/);
        arEntries(c);
      }
    }
  });
});
