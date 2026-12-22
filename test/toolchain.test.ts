import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { goBuildInfo, markers, merge, rustLibrary, toolchain } from '../src/formats/toolchain';

const t = translator('en');
const fixture = async (name: string) => new Uint8Array(await Bun.file(`test/fixtures/${name}`).arrayBuffer());
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const brief = (b: Uint8Array) => [...markers(b, 0, b.length, t), ...rustLibrary(b, 0, b.length, t)].map((x) => [x.kind, x.name, x.detail, x.o, x.n]);

describe('toolchain markers', () => {
  test('Go 1.18+ build info: version and main module are decoded from the inline strings', async () => {
    const b = await fixture('go-buildinfo.bin');
    const [ver, mod] = goBuildInfo(b, 0, b.length, t);
    expect(ver).toMatchObject({ kind: 'compiler', name: 'Go', detail: 'go1.21.6', o: 0, n: 41 });
    expect(new TextDecoder().decode(b.subarray(ver!.n - 8, ver!.n))).toBe('go1.21.6');
    expect(mod).toMatchObject({ kind: 'language', name: 'Go', detail: 'module example.com/hello', o: 43 });
    expect(new TextDecoder().decode(b.subarray(mod!.o, mod!.o + mod!.n))).toContain('mod\texample.com/hello');
  });

  test('Go build info before 1.18 is reported, not decoded', async () => {
    const b = (await fixture('go-buildinfo.bin')).slice();
    b[15] = 0; // no inline-strings flag: version and module sit behind pointers
    expect(goBuildInfo(b, 0, b.length, t)).toEqual([expect.objectContaining({ name: 'Go', detail: 'before 1.18', o: 0, n: 32 })]);
  });

  test('a cut Go header gives nothing and does not throw', async () => {
    const b = await fixture('go-buildinfo.bin');
    for (let n = 0; n < 60; n++) goBuildInfo(b.subarray(0, n), 0, n, t);
    expect(goBuildInfo(b.subarray(0, 31), 0, 31, t)).toEqual([]);
  });

  test('GCC, clang, LLD, Swift and Rust strings point at the bytes that hold them', () => {
    const s = '\0GCC: (Ubuntu 13.2.0-23ubuntu4) 13.2.0\0Apple clang version 17.0.0 (clang-1700.6.3.2)\0Linker: LLD 18.1.3\0Apple Swift version 6.2.3 (swiftlang-6.2.3.3.21)\0/rustc/' + 'a'.repeat(40) + '/library/core/src/panicking.rs\0';
    const b = bytes(s);
    const at = (x: string) => s.indexOf(x);
    expect(brief(b)).toEqual([
      ['compiler', 'GCC', '13.2.0', 1, 37],
      ['compiler', 'Apple clang', '17.0.0', at('Apple clang'), 'Apple clang version 17.0.0 (clang-1700.6.3.2)'.length],
      ['linker', 'LLD', '18.1.3', at('Linker'), 'Linker: LLD 18.1.3'.length],
      ['compiler', 'Swift', '6.2.3', at('Apple Swift'), 'Apple Swift version 6.2.3 (swiftlang-6.2.3.3.21)'.length],
      ['language', 'Rust', 'standard library commit aaaaaaaaa', at('/rustc/'), 56],
    ]);
  });

  test('GCC: the version follows the parenthesis that closes the vendor text', () => {
    for (const [vendor, tail] of [['ACME Toolchain 1 (rel-2)', ''], ['A (b) 2 c', ' 20190101'], ['GNU', ' 20150623 (Red Hat 4.8.5-28)'], ['a (b (c))', '']])
      expect(brief(bytes(`GCC: (${vendor}) 8.3.0${tail}\0`))[0]!.slice(0, 3)).toEqual(['compiler', 'GCC', '8.3.0']);
  });

  test('near misses are not findings', () => {
    expect(brief(bytes('GCC: 13\0clang version\0Linker: GNU ld\0/rustc/1234/library/\0/rustc/' + 'g'.repeat(40) + '/library/'))).toEqual([]);
  });

  test('rustc in the .comment of a real object file', async () => {
    const b = await fixture('rust-lib.o');
    expect(toolchain(b, t, [[markers, [{ o: 0, n: b.length }]]]).map((x) => [x.name, x.detail])).toEqual([['rustc', '1.90.0 (1159e78c4 2025-09-14)']]);
  });

  test('a Go header off the 16-byte alignment is not build info', async () => {
    const g = await fixture('go-buildinfo.bin');
    const b = new Uint8Array(g.length + 8);
    b.set(g, 8);
    expect(goBuildInfo(b, 0, b.length, t)).toEqual([]);
    expect(goBuildInfo(b, 8, b.length, t)[0]).toMatchObject({ detail: 'go1.21.6', o: 8 });
  });

  test('overlapping ranges merge, out-of-file parts are dropped', () => {
    expect(merge([{ o: 10, n: 5 }, { o: 0, n: 4 }, { o: 3, n: 4 }, { o: 12, n: 100 }, { o: 200, n: 5 }, { o: -5, n: 6 }], 50)).toEqual([[0, 7], [10, 50]]);
  });

  test('512 overlapping ranges are scanned once, under one budget, first finding per name', () => {
    const b = new Uint8Array(8 << 20).fill(0x47); // every byte starts "GCC: (": the slow path of the search
    b.set(bytes('GCC: (X) 1\0'), 100);
    const ranges = Array.from({ length: 512 }, (_, i) => ({ o: i, n: b.length - i }));
    const t0 = performance.now();
    const out = toolchain(b, t, [[markers, ranges], [markers, ranges], [rustLibrary, ranges]]);
    expect(performance.now() - t0).toBeLessThan(1500);
    expect(out.map((x) => [x.name, x.o])).toEqual([['GCC', 100]]);
  });

  test('Turkish explanations', async () => {
    const b = await fixture('go-buildinfo.bin');
    expect(goBuildInfo(b, 0, b.length, translator('tr'))[1]!.detail).toBe('modül example.com/hello');
  });
});
