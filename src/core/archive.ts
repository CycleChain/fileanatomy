// The files inside an archive, read straight from its bytes for the Contents tree: ZIP from its
// central directory, tar from its 512-byte headers (with GNU long names and pax paths), 7-Zip from
// its plain header, RAR from its file headers, ISO 9660 from its directory records, MSI from its compound file directory, and a gzip-compressed tar after inflating it.

import { concat, gzipDataStart, inflate, INFLATE_MAX } from './bytes';
import { debEntries } from '../formats/deb';
import { isoEntries } from '../formats/iso';
import { msiEntries } from '../formats/msi';
import { rarEntries } from '../formats/rar';
import { sevenZipEntries } from '../formats/sevenzip';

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
    const path = utf.decode(b.subarray(p + 46, p + 46 + nl));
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
  for (let p = 0; p + 512 <= b.length && out.length < ENTRIES_MAX; ) {
    if (b[p] === 0) {
      if (!zeros) break; // end-of-archive blocks
      p += 512;
      continue;
    }
    const n = parseInt(cstr(b, p + 124, 12).trim(), 8);
    const size = n > 0 ? n : 0; // a negative or junk size must not move p backwards
    const type = String.fromCharCode(b[p + 156] || 48);
    const body = p + 512;
    if (type === 'L') long = cstr(b, body, size);
    else if (type === 'x') long = /(?:^|\n)\d+ path=([^\n]*)\n/.exec(cstr(b, body, size))?.[1] ?? '';
    else if (type !== 'g') {
      const prefix = cstr(b, p + 345, 155);
      const name = long || (prefix ? prefix + '/' : '') + cstr(b, p, 100);
      long = '';
      out.push({ path: name, size: type === '5' ? -1 : size, o: p, dir: type === '5' || name.endsWith('/') });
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
  if (out.length < 512 || cstr(out, 257, 5) !== 'ustar') return null;
  // the tar offsets are inside the inflated data, so every entry points at the compressed data of the member it starts in
  const member = (o: number) => {
    let p = starts[1]!;
    for (let i = 0; i < starts.length && starts[i]! <= o; i += 2) p = starts[i + 1]!;
    return p;
  };
  return tar(out, parts.length > 1).map((e) => ({ ...e, o: member(e.o) }));
}

/** The archive's entries, or null for formats that are not archives. */
export function archiveEntries(fmt: string, b: Uint8Array): ArchiveEntry[] | null {
  // Office documents and Android packages are ZIP archives
  if (fmt === 'ZIP' || fmt === 'DOCX' || fmt === 'XLSX' || fmt === 'PPTX' || fmt === 'APK') return zip(b);
  if (fmt === 'tar') return tar(b);
  if (fmt === 'Debian package') return debEntries(b);
  if (fmt === '7-Zip') return sevenZipEntries(b);
  if (fmt === 'RAR') return rarEntries(b);
  if (fmt === 'ISO 9660') return isoEntries(b);
  if (fmt === 'MSI') return msiEntries(b);
  if (fmt === 'gzip') return tgz(b);
  return null;
}
