// The files inside an archive, read straight from its bytes for the Contents tree: ZIP from its
// central directory, tar from its 512-byte headers (with GNU long names and pax paths) and a
// gzip-compressed tar after inflating it. The other archives are listed next to their parsers.

import { at, concat, gzipDataStart, inflate, INFLATE_MAX } from './bytes';

export interface ArchiveEntry {
  path: string;
  /** Uncompressed size; -1 when unknown. */
  size: number;
  /** Offset of the entry's header in the file, so the tree can select it. */
  o: number;
  dir: boolean;
}

/** At most this many entries are listed; a huge archive still opens quickly. */
export const ENTRIES_MAX = 5000;

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
const u64 = (b: Uint8Array, o: number) => u32(b, o) + u32(b, o + 4) * 2 ** 32;
const utf = new TextDecoder();
const cstr = (b: Uint8Array, o: number, n: number) => {
  const s = b.subarray(o, Math.min(b.length, o + n));
  const z = s.indexOf(0);
  return utf.decode(z < 0 ? s : s.subarray(0, z));
};

const utfStrict = new TextDecoder('utf-8', { fatal: true });
/** CP437 characters of bytes 0x80 to 0xFF. */
export const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

/** A ZIP name or comment. Without flag bit 11 it is CP437 (APPNOTE.TXT appendix D), but many writers put UTF-8 there and leave the bit clear, so UTF-8 goes first. */
export function zipText(s: Uint8Array, flags: number) {
  if (flags & 0x800) return utf.decode(s);
  try {
    return utfStrict.decode(s);
  } catch {
    return Array.from(s, (c) => (c < 128 ? String.fromCharCode(c) : CP437[c - 128])).join('');
  }
}

/** A tar number field: octal ASCII after optional spaces, or GNU base-256 (two's complement) when the high bit of the first byte is set. */
export function tarNum(b: Uint8Array, o: number, n: number) {
  if (b[o]! & 0x80) {
    let x = (b[o]! & 0x7f) - (b[o]! & 0x40 ? 0x80 : 0);
    for (let i = o + 1; i < o + n; i++) x = x * 256 + b[i]!;
    return x;
  }
  let x = 0;
  let i = o;
  while (i < o + n && b[i] === 0x20) i++;
  for (; i < o + n && b[i]! >= 0x30 && b[i]! <= 0x37; i++) x = x * 8 + b[i]! - 0x30;
  return x;
}

/** The sum of the tar header at `o` with its checksum field as spaces: of unsigned bytes, and of signed bytes as some old tars wrote it. */
export function tarSum(b: Uint8Array, o: number): [unsigned: number, signed: number] {
  let s = 0;
  let high = 0;
  for (let i = o; i < o + 512; i++) {
    const c = i >= o + 148 && i < o + 156 ? 0x20 : b[i]!;
    s += c;
    if (c > 127) high++;
  }
  return [s, s - 256 * high];
}

/** The ustar magic, or for a V7 header, which has none, a checksum that matches; the field must hold an octal number, as the sums of other data can meet an empty one. */
export const tarMatch = (b: Uint8Array) => at(b, 257, 'ustar') || (b.length >= 512 && /^ *[0-7]{3,}[ \0]/.test(utf.decode(b.subarray(148, 156))) && tarSum(b, 0).includes(tarNum(b, 148, 8)));

/** Tar entry types with no data blocks whatever their size field says, as GNU tar, Go and Python read them. */
export const TAR_NO_DATA = '123456';

/** Where the data of the tar header at `p` starts: after the header and, for an old GNU sparse file, the 512-byte map blocks that byte 482 of the header, then byte 504 of each block, announce. */
export function tarData(b: Uint8Array, p: number) {
  let d = p + 512;
  if (b[p + 156] !== 0x53 || !at(b, p + 257, 'ustar  \0') || !b[p + 482]) return d;
  do d += 512;
  while (d < b.length && b[d - 8]);
  return d;
}

/** An entry's uncompressed size and local header offset: full (0xFFFFFFFF) 32-bit fields have their value in the ZIP64 extra record, in the order size, compressed size, offset. */
function zipPlace(b: Uint8Array, p: number, q: number, end: number): [number, number] {
  let size = u32(b, p + 24);
  const packed = u32(b, p + 20);
  let o = u32(b, p + 42);
  for (; q + 4 <= end; q += 4 + u16(b, q + 2)) {
    if (u16(b, q) !== 1) continue;
    const z = Math.min(end, q + 4 + u16(b, q + 2));
    let at = q + 4;
    const next = (v: number) => {
      if (v !== 0xffffffff || at + 8 > z) return v;
      at += 8;
      return u64(b, at - 8);
    };
    size = next(size);
    next(packed);
    o = next(o);
    break;
  }
  return [size, o];
}

function zip(b: Uint8Array): ArchiveEntry[] {
  // the end record sits in the last 22 + 65535 bytes (its comment is at most 64 KB)
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return [];
  const out: ArchiveEntry[] = [];
  let p = u32(b, eocd + 16);
  let count = u16(b, eocd + 10);
  // ZIP64: a locator just before the end record points at the record with the 64-bit count and offset
  const loc = eocd - 20;
  const end64 = loc >= 0 && u32(b, loc) === 0x07064b50 ? u64(b, loc + 8) : -1;
  if (end64 >= 0 && end64 + 56 <= loc && u32(b, end64) === 0x06064b50) {
    if (count === 0xffff) count = u64(b, end64 + 32);
    if (p === 0xffffffff) p = u64(b, end64 + 48);
  }
  for (let i = 0; i < count && out.length < ENTRIES_MAX && p + 46 <= b.length && u32(b, p) === 0x02014b50; i++) {
    const nl = u16(b, p + 28);
    const path = zipText(b.subarray(p + 46, p + 46 + nl), u16(b, p + 8));
    const x = p + 46 + nl;
    const end = Math.min(b.length, x + u16(b, p + 30));
    const [size, o] = zipPlace(b, p, x, end);
    out.push({ path, size, o, dir: path.endsWith('/') });
    p = x + u16(b, p + 30) + u16(b, p + 32);
  }
  return out;
}

/** With `zeros`, end-of-archive blocks are skipped (as tar -i does), so tars joined by concatenating .tar.gz files all list. */
function tar(b: Uint8Array, zeros = false): ArchiveEntry[] {
  const out: ArchiveEntry[] = [];
  let long = ''; // a GNU 'L' or pax 'path' record names the next entry
  let paxSize = -1; // a pax 'size' record gives its data size
  for (let p = 0; p + 512 <= b.length && out.length < ENTRIES_MAX; ) {
    if (b[p] === 0) {
      if (!zeros) break; // end-of-archive blocks
      p += 512;
      continue;
    }
    const type = String.fromCharCode(b[p + 156] || 48);
    const meta = 'xgLK'.includes(type);
    const size = TAR_NO_DATA.includes(type) ? 0 : !meta && paxSize >= 0 ? paxSize : Math.max(0, tarNum(b, p + 124, 12)); // a negative size must not move p backwards
    const body = tarData(b, p);
    if (type === 'L') long = cstr(b, body, size);
    else if (type === 'x') {
      const recs = cstr(b, body, size);
      long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(recs)?.[1] ?? long;
      paxSize = Number(/(?:^|\n)\d+ size=(\d+)\n/.exec(recs)?.[1] ?? paxSize);
    } else if (!meta) {
      const prefix = cstr(b, p + 345, 155);
      const name = long || (prefix ? prefix + '/' : '') + cstr(b, p, 100);
      long = '';
      paxSize = -1;
      out.push({ path: name, size: type === '5' ? -1 : body > p + 512 ? tarNum(b, p + 483, 12) : size, o: p, dir: type === '5' || name.endsWith('/') });
    }
    p = body + Math.ceil(size / 512) * 512;
  }
  return out;
}

/**
 * A gzip file is listed only when it inflates to a tar (at most INFLATE_MAX bytes of it); a corrupt or truncated stream lists what inflated.
 * Every member is inflated in turn (cat a.tar.gz b.tar.gz, pigz, BGZF), as gzip -d joins them.
 */
function tgz(b: Uint8Array): ArchiveEntry[] | null {
  const parts: Uint8Array[] = [];
  const starts: number[] = []; // the compressed data offset of each member, with where its output begins
  let n = 0;
  for (let q = 0; n < INFLATE_MAX && b[q] === 0x1f && b[q + 1] === 0x8b; ) {
    const h = gzipDataStart(b.subarray(q));
    if (h < 0) break;
    const p = q + h;
    // the same range as the gzip parser, so the inflate result is shared
    const r = inflate(b, p, Math.max(p, b.length - 8), 'deflate');
    if (!r) break;
    starts.push(n, p);
    parts.push(r.out);
    n += r.out.length;
    if (!r.end) break;
    q = p + r.used + 8;
  }
  const out = concat(parts, Math.min(n, INFLATE_MAX));
  if (out.length < 512 || !tarMatch(out)) return null;
  // the tar offsets are inside the inflated data, so every entry points at the compressed data of the member it starts in
  const member = (o: number) => {
    let p = starts[1]!;
    for (let i = 0; i < starts.length && starts[i]! <= o; i += 2) p = starts[i + 1]!;
    return p;
  };
  return tar(out, parts.length > 1).map((e) => ({ ...e, o: member(e.o) }));
}

/** The entries of an archive whose listing needs no parser; null for the rest. */
export function listing(fmt: string, b: Uint8Array): ArchiveEntry[] | null {
  // Office documents and Android packages are ZIP archives
  if (fmt === 'ZIP' || fmt === 'DOCX' || fmt === 'XLSX' || fmt === 'PPTX' || fmt === 'APK') return zip(b);
  if (fmt === 'tar') return tar(b);
  if (fmt === 'gzip') return tgz(b);
  return null;
}
