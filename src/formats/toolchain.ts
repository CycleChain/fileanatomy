/**
 * Toolchain markers shared by the executable parsers (ELF, Mach-O, PE).
 *
 * Every helper scans b[a, z) for byte strings that compilers, linkers and runtimes write
 * on purpose, and returns traits ready for `B.trait`, each pointing at the bytes that hold
 * the marker. Pure functions: no Builder, no side effects, nothing executed.
 *
 *   toolchain(b, t, groups): Trait[]  each rule on its own ranges, merged, under one byte budget per file
 *   goBuildInfo(b, a, z, t): Trait[]  the Go build info header ("\xff Go buildinf:"), 16-byte aligned in b[a, z)
 *   markers(b, a, z, t): Trait[]      compiler and linker version strings; run it only on producer ranges
 *   rustLibrary(b, a, z, t): Trait[]  Rust standard library paths
 *
 * Rules, from the tools' own output formats:
 * - GCC writes "GCC: (<vendor>) <version>" into .comment.
 * - clang writes "<vendor> clang version <version>" into .comment and DWARF producer strings.
 * - LLVM's linker writes "Linker: <vendor> LLD <version>" into .comment.
 * - rustc writes "rustc version <version> (<commit> <date>)" into .comment and its DWARF producer string.
 * - Rust's standard library is built under /rustc/<40-hex commit>/library/ and panic locations keep that path.
 * - swiftc writes "Swift version <version>" (often after "Apple ") into its producer strings.
 * - The Go linker writes a 32-byte build info header; since Go 1.18 (flag 0x2) the version
 *   and module strings follow inline as varint-prefixed strings, before that they sat behind pointers.
 */
import type { T } from '../core/i18n';
import type { Trait } from '../core/model';

/** Bytes scanned per range at most, so a huge file stays responsive. */
const MAX_SCAN = 64 << 20;
/** Bytes all toolchain rules read per file together, however many sections point at the same bytes. */
const BUDGET = 32 << 20;

const enc = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));

/** Offset of `pat` in b[a, z), or -1. */
export function find(b: Uint8Array, pat: Uint8Array, a: number, z: number) {
  z = Math.min(z, b.length, a + MAX_SCAN) - pat.length;
  for (let i = b.indexOf(pat[0]!, a); i !== -1 && i <= z; i = b.indexOf(pat[0]!, i + 1)) {
    let k = 1;
    while (k < pat.length && b[i + k] === pat[k]) k++;
    if (k === pat.length) return i;
  }
  return -1;
}

const latin = (b: Uint8Array, a: number, z: number) => new TextDecoder('latin1').decode(b.subarray(a, z));
/** End of the printable run starting at o (stops at NUL, newline or a control byte), at most max bytes. */
const runEnd = (b: Uint8Array, o: number, z: number, max = 160) => {
  let e = o;
  while (e < z && e - o < max && b[e]! >= 0x20 && b[e]! < 0x7f) e++;
  return e;
};
/** Start of the printable run that ends at o, at most max bytes back. */
const runStart = (b: Uint8Array, o: number, a: number, max = 48) => {
  let s = o;
  while (s > a && o - s < max && b[s - 1]! >= 0x20 && b[s - 1]! < 0x7f) s--;
  return s;
};

const GCC = enc('GCC: (');
const CLANG = enc('clang version ');
const LLD = enc('Linker: ');
const RUSTC = enc('rustc version ');
const RUSTLIB = enc('/rustc/');
const SWIFT = enc('Swift version ');
const GO = enc('\xff Go buildinf:');

/** Compiler and linker version strings in b[a, z). Any program can hold these as string literals, so call it only on
 *  the places tools record themselves: .comment, notes, the DWARF producer strings in .debug_str. */
export function markers(b: Uint8Array, a: number, z: number, t: T): Trait[] {
  const out: Trait[] = [];
  z = Math.min(z, b.length);
  let i = find(b, GCC, a, z);
  if (i >= 0) {
    const e = runEnd(b, i, z);
    const s = latin(b, i, e);
    // the vendor text may hold parentheses of its own: the version follows the one that closes it
    out.push({ kind: 'compiler', name: 'GCC', detail: (s.match(/^GCC: \((?:[^()]|\([^()]*\))*\)\s*(\S+)/) ?? s.match(/\)\s+(\d\S*)/))?.[1] ?? s.slice(5), o: i, n: e - i, why: t(`GCC records itself as “${s}” in the .comment section of every object it compiles.`, `GCC derlediği her nesnenin .comment bölümüne kendini “${s}” diye yazar.`) });
  }
  i = find(b, CLANG, a, z);
  if (i >= 0) {
    const s0 = runStart(b, i, a);
    const e = runEnd(b, i, z);
    const s = latin(b, s0, e);
    out.push({ kind: 'compiler', name: /Apple/.test(s.slice(0, i - s0)) ? 'Apple clang' : 'clang', detail: latin(b, i + CLANG.length, e).split(' ')[0], o: s0, n: e - s0, why: t(`clang writes “${s}” into .comment and into the DWARF producer string of what it compiles.`, `clang derlediği şeyin .comment bölümüne ve DWARF üretici string’ine “${s}” yazar.`) });
  }
  for (let j = find(b, LLD, a, z); j >= 0 && j < z; j = find(b, LLD, j + 1, z)) {
    const e = runEnd(b, j, z);
    const s = latin(b, j, e);
    const m = s.match(/LLD (\S+)/);
    if (!m) continue;
    out.push({ kind: 'linker', name: 'LLD', detail: m[1], o: j, n: e - j, why: t(`The LLVM linker adds “${s}” to the .comment section of the files it links.`, `LLVM bağlayıcısı bağladığı dosyaların .comment bölümüne “${s}” ekler.`) });
    break;
  }
  i = find(b, RUSTC, a, z);
  if (i >= 0) {
    const e = runEnd(b, i, z);
    const s = latin(b, i, e);
    out.push({ kind: 'compiler', name: 'rustc', detail: s.slice(RUSTC.length), o: i, n: e - i, why: t(`rustc writes “${s}” into the .comment section and the DWARF producer string of what it compiles.`, `rustc derlediği şeyin .comment bölümüne ve DWARF üretici string’ine “${s}” yazar.`) });
  }
  i = find(b, SWIFT, a, z);
  if (i >= 0) {
    const s0 = runStart(b, i, a, 16);
    const e = runEnd(b, i, z);
    const s = latin(b, s0, e);
    out.push({ kind: 'compiler', name: 'Swift', detail: latin(b, i + SWIFT.length, e).split(' ')[0], o: s0, n: e - s0, why: t(`swiftc writes “${s}” into the producer strings of what it compiles.`, `swiftc derlediği şeyin üretici string’lerine “${s}” yazar.`) });
  }
  return out;
}

/** Rust standard library paths (/rustc/<40-hex commit>/library/) in b[a, z): a language finding, valid in any data section. */
export function rustLibrary(b: Uint8Array, a: number, z: number, t: T): Trait[] {
  z = Math.min(z, b.length);
  for (let j = find(b, RUSTLIB, a, z); j >= 0; j = find(b, RUSTLIB, j + 1, z)) {
    const e = j + 7 + 40 + 9;
    if (e > z || !/^[0-9a-f]{40}\/library\/$/.test(latin(b, j + 7, e))) continue;
    return [{ kind: 'language', name: 'Rust', detail: t('standard library commit ', 'standart kütüphane commit’i ') + latin(b, j + 7, j + 16), o: j, n: e - j, why: t('Rust’s standard library is built under /rustc/<commit>/library/, and panic messages keep that path; the commit names the rustc release.', 'Rust standart kütüphanesi /rustc/<commit>/library/ altında derlenir ve panik mesajları bu yolu korur; commit rustc sürümünü belirtir.') }];
  }
  return [];
}

/** Reads an unsigned LEB128 varint at o; [value, next offset] or null past z. */
const uvarint = (b: Uint8Array, o: number, z: number): [number, number] | null => {
  let v = 0;
  for (let k = 0; k < 5 && o < z; k++, o++) {
    v += (b[o]! & 0x7f) * 2 ** (7 * k);
    if (b[o]! < 0x80) return [v, o + 1];
  }
  return null;
};

/** The Go build info header in b[a, z): toolchain version and main module, decoded when stored inline (Go 1.18+).
 *  Like Go's debug/buildinfo, only a header 16-byte aligned from the start of the range counts. */
export function goBuildInfo(b: Uint8Array, a: number, z: number, t: T): Trait[] {
  z = Math.min(z, b.length);
  let h = find(b, GO, a, z);
  while (h >= 0 && (h - a) % 16) h = find(b, GO, h + 1, z);
  if (h < 0 || h + 32 > z) return [];
  const flags = b[h + 15]!;
  if (!(flags & 2))
    return [{ kind: 'compiler', name: 'Go', detail: t('before 1.18', '1.18 öncesi'), o: h, n: 32, why: t('The Go linker writes this 32-byte “\\xff Go buildinf:” header. Its flags say the version and module strings sit behind pointers into memory (Go before 1.18); they are not followed here.', 'Go bağlayıcısı bu 32 byte’lık “\\xff Go buildinf:” başlığını yazar. Bayrakları, sürüm ve modül string’lerinin belleğe işaretçilerin arkasında olduğunu söylüyor (Go 1.18 öncesi); burada izlenmiyor.') }];
  const v = uvarint(b, h + 32, z);
  if (!v || v[1] + v[0] > z) return [];
  const ver = latin(b, v[1], v[1] + v[0]);
  const out: Trait[] = [{ kind: 'compiler', name: 'Go', detail: ver, o: h, n: v[1] + v[0] - h, why: t(`The Go linker writes the “\\xff Go buildinf:” header followed by the toolchain version “${ver}” as an inline string (Go 1.18+).`, `Go bağlayıcısı “\\xff Go buildinf:” başlığını ve ardından satır içi string olarak “${ver}” araç zinciri sürümünü yazar (Go 1.18+).`) }];
  const m = uvarint(b, v[1] + v[0], z);
  if (!m || m[1] + m[0] > z || m[0] < 33) return out;
  // module info is wrapped in two 16-byte sentinels
  const mod = latin(b, m[1] + 16, m[1] + m[0] - 16);
  const path = mod.match(/^mod\t([^\t\n]+)/m)?.[1] ?? mod.match(/^path\t([^\t\n]+)/m)?.[1];
  if (path) out.push({ kind: 'language', name: 'Go', detail: t('module ', 'modül ') + path, o: m[1], n: m[0], why: t(`The build info holds the module list the Go toolchain embeds (“path”, “mod”, “dep”, “build” lines); the main module is ${path}.`, `Build info, Go araç zincirinin gömdüğü modül listesini taşır (“path”, “mod”, “dep”, “build” satırları); ana modül ${path}.`) });
  return out;
}

export type Rule = (b: Uint8Array, a: number, z: number, t: T) => Trait[];
export type Range = { o: number; n: number };

/** The ranges as sorted, disjoint [a, z) intervals inside the file, so overlapping sections are read once. */
export function merge(ranges: Range[], len: number): [number, number][] {
  const out: [number, number][] = [];
  for (const { o, n } of [...ranges].sort((x, y) => x.o - y.o)) {
    const a = Math.max(0, o);
    const z = Math.min(len, o + n);
    if (a >= z) continue;
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], z);
    else out.push([a, z]);
  }
  return out;
}

/** Each rule on its merged ranges, in order, all sharing one byte budget; first finding per kind and name. */
export function toolchain(b: Uint8Array, t: T, groups: [Rule, Range[]][]): Trait[] {
  let left = BUDGET;
  const seen = new Set<string>();
  const out: Trait[] = [];
  for (const [rule, ranges] of groups)
    for (const [a, z] of merge(ranges, b.length)) {
      const n = Math.min(z - a, left);
      if (n <= 0) return out;
      left -= n;
      for (const x of rule(b, a, a + n, t)) {
        if (seen.has(x.kind + x.name)) continue;
        seen.add(x.kind + x.name);
        out.push(x);
      }
    }
  return out;
}
