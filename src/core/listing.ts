// The files inside an archive, read straight from its bytes for the Contents tree: ZIP from its
// central directory, tar from its 512-byte headers (with GNU long names and pax paths) and a
// gzip file after inflating it: the files of a tar, or the one file it holds. Each entry says how to get its bytes. The other archives are listed next to their parsers.

import { at, concat, crc32, gzipDataStart, inflate, INFLATE_MAX } from './bytes';

export interface ArchiveEntry {
  path: string;
  /** Uncompressed size; -1 when unknown. */
  size: number;
  /** Offset of the entry's header in the file, so the tree can select it. */
  o: number;
  dir: boolean;
  /** Where its data is, when this page can unpack it. */
  data?: EntryData;
  /** Why it cannot be opened: a key of WHY in view/render.ts, a compression method's name, or "#" and a method's number. */
  no?: string;
}

/** Ranges of a file as [offset, length]; offset -1 is a hole, which reads as zeros. */
export type Runs = [o: number, n: number][];

/** How to get an entry's bytes out of the archive. */
export interface EntryData {
  runs: Runs;
  codec: 'stored' | 'deflate' | 'zlib' | 'gzip' | 'zstd';
  /** Unpacked size, -1 when the archive does not say. */
  size: number;
  /** CRC-32 of the unpacked bytes, when the archive has one. */
  crc?: number;
  /** The entry is only this part of what the runs unpack to. */
  part?: Runs[number];
}

/** An entry's `data`, or why it has none. Stored data may be as large as the archive; ranges that add up to more overlap. */
export function held(b: Uint8Array, codec: EntryData['codec'], runs: Runs, size: number, crc?: number, part?: Runs[number]): Pick<ArchiveEntry, 'data' | 'no'> {
  const n = runs.reduce((a, r) => a + r[1], 0);
  if (!n || (!size && !crc)) return { no: 'empty' };
  if (runs.some(([o, k]) => o >= 0 && o + k > b.length)) return { no: 'cut' };
  if (n > Math.max(INFLATE_MAX, b.length) || (codec !== 'stored' && size > INFLATE_MAX)) return { no: 'big' };
  return { data: { runs, codec, size, ...(crc === undefined ? {} : { crc }), ...(part ? { part } : {}) } };
}

/** The packed bytes of an entry in one buffer, without its holes. */
export function gather(b: Uint8Array, { runs }: EntryData): ArrayBuffer {
  const real = runs.filter(([o]) => o >= 0);
  const out = new Uint8Array(real.reduce((n, r) => n + r[1], 0));
  let p = 0;
  for (const [o, n] of real) out.set(b.subarray(o, o + n), (p += n) - n);
  return out.buffer;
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

/** An entry's uncompressed size, compressed size and local header offset: full (0xFFFFFFFF) 32-bit fields have their value in the ZIP64 extra record, in the order size, compressed size, offset. */
function zipPlace(b: Uint8Array, p: number, q: number, end: number): [size: number, packed: number, o: number] {
  let size = u32(b, p + 24);
  let packed = u32(b, p + 20);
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
    packed = next(packed);
    o = next(o);
    break;
  }
  return [size, packed, o];
}

/** Method numbers of APPNOTE.TXT 4.4.5 that this page does not unpack. */
const ZIP_METHOD: Record<number, string> = { 1: 'Shrink', 2: 'Reduce', 3: 'Reduce', 4: 'Reduce', 5: 'Reduce', 6: 'Implode', 9: 'Deflate64', 12: 'BZip2', 14: 'LZMA', 95: 'XZ', 96: 'JPEG', 97: 'WavPack', 98: 'PPMd' };

/** The data of the entry whose central record is at p: it starts after the local header, whose name and extra field have lengths of their own. */
function zipData(b: Uint8Array, p: number, size: number, packed: number, o: number) {
  if (!size && !u32(b, p + 16)) return { no: 'empty' };
  if (u16(b, p + 8) & 1) return { no: 'encrypted' };
  const m = u16(b, p + 10);
  const codec = m === 0 ? 'stored' : m === 8 ? 'deflate' : m === 93 ? 'zstd' : null;
  if (!codec) return { no: ZIP_METHOD[m] ?? '#' + m };
  if (o + 30 > b.length || u32(b, o) !== 0x04034b50) return { no: 'cut' };
  return held(b, codec, [[o + 30 + u16(b, o + 26) + u16(b, o + 28), packed]], size, u32(b, p + 16));
}

/**
 * Where the end record of a ZIP is, or -1: in the last 22 + 65535 bytes, as its comment is at most 64 KB. The comment may hold
 * the signature too, so the record whose comment ends with the file and whose directory is where it says goes first, then the last one.
 */
export function zipEnd(b: Uint8Array) {
  let last = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (u32(b, i) !== 0x06054b50) continue;
    const dir = u32(b, i + 16);
    if (i + 22 + u16(b, i + 20) === b.length && (dir === 0xffffffff || u32(b, dir) === 0x02014b50)) return i;
    if (last < 0) last = i;
  }
  return last;
}

function zip(b: Uint8Array): ArchiveEntry[] {
  const eocd = zipEnd(b);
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
    const [size, packed, o] = zipPlace(b, p, x, end);
    const dir = path.endsWith('/');
    out.push({ path, size, o, dir, ...(dir ? {} : zipData(b, p, size, packed, o)) });
    p = x + u16(b, p + 30) + u16(b, p + 32);
  }
  return out;
}

/** Longer names and pax values are cut; PATH_MAX on Linux is 4096. */
export const TAR_TEXT = 4096;

/** The pax record "LEN key=value\n" at q: its length and its key=value; null when no valid one ends by z. A value may hold any byte, so only LEN says where it ends. */
export function paxRecord(b: Uint8Array, q: number, z: number): [len: number, rec: string] | null {
  let len = 0;
  let i = q;
  while (i < z && i - q < 20 && b[i]! >= 0x30 && b[i]! <= 0x39) len = len * 10 + b[i++]! - 0x30;
  if (b[i] !== 0x20 || len <= i - q || q + len > z) return null;
  return [len, utf.decode(b.subarray(i + 1, Math.min(q + len - 1, i + 1 + TAR_TEXT)))];
}

/** With `zeros`, end-of-archive blocks are skipped (as tar -i does), so tars joined by concatenating .tar.gz files all list. */
function tar(b: Uint8Array, zeros = false): ArchiveEntry[] {
  const out: ArchiveEntry[] = [];
  let long = ''; // a GNU 'L' or pax 'path' record names the next entry
  let paxSize = -1; // a pax 'size' record gives its data size
  let paxSparse = false; // the data is only the pieces a map lists
  for (let p = 0; p + 512 <= b.length && out.length < ENTRIES_MAX; ) {
    if (b[p] === 0) {
      if (!zeros) break; // end-of-archive blocks
      p += 512;
      continue;
    }
    // as the parser: past the first entry, a block that is no header is trailing data
    if (out.length && !tarMatch(b.subarray(p, p + 512))) break;
    const type = String.fromCharCode(b[p + 156] || 48);
    const meta = 'xXgLK'.includes(type); // X is the pax header of old Solaris tars
    const size = TAR_NO_DATA.includes(type) ? 0 : !meta && paxSize >= 0 ? paxSize : Math.max(0, tarNum(b, p + 124, 12)); // a negative size must not move p backwards
    const body = tarData(b, p);
    if (type === 'L') long = cstr(b, body, Math.min(size, TAR_TEXT));
    else if (type === 'x' || type === 'X') {
      const z = Math.min(body + size, b.length);
      for (let q = body, x; (x = paxRecord(b, q, z)); q += x[0]) {
        const [, key, val] = /^([^=]*)=(.*)$/s.exec(x[1]) ?? [];
        if (key === 'path') long = val || long;
        if (key === 'size' && /^\d+$/.test(val!)) paxSize = Number(val);
        paxSparse ||= !!key?.startsWith('GNU.sparse.');
      }
    } else if (!meta) {
      const prefix = at(b, p + 257, 'ustar\0') ? cstr(b, p + 345, 155) : ''; // old GNU headers have times there
      const name = long || (prefix ? prefix + '/' : '') + cstr(b, p, 100);
      const dir = type === '5' || name.endsWith('/');
      const no = type === 'S' || paxSparse ? 'split' : type === 'M' ? 'volume' : '';
      long = '';
      paxSize = -1;
      paxSparse = false;
      out.push({ path: name, size: type === '5' ? -1 : body > p + 512 ? tarNum(b, p + 483, 12) : size, o: p, dir, ...(dir ? {} : no ? { no } : held(b, 'stored', [[body, size]], size)) });
    }
    p = body + Math.ceil(size / 512) * 512;
  }
  return out;
}

/**
 * Inflates a gzip file, every member in turn (cat a.tar.gz b.tar.gz, pigz, BGZF) as gzip -d joins them, up to INFLATE_MAX; null without a whole header.
 * `starts` has where the output of each member begins, with the offset of its compressed data.
 */
export function gunzip(b: Uint8Array) {
  const parts: Uint8Array[] = [];
  const starts: number[] = [];
  let n = 0;
  let bad: 'stream' | 'crc' | '' = '';
  for (let q = 0; n <= INFLATE_MAX && b[q] === 0x1f && b[q + 1] === 0x8b; ) {
    const h = gzipDataStart(b.subarray(q));
    const p = q + h;
    // the same ranges as the gzip parser, so the inflate result is shared
    let r = h < 0 ? null : inflate(b, p, Math.max(p, b.length - 8), 'deflate');
    if (r && !r.end && !r.err && r.out.length < INFLATE_MAX) r = inflate(b, p, b.length, 'deflate');
    if (!r) {
      bad = 'stream';
      break;
    }
    starts.push(n, p);
    parts.push(r.out);
    n += r.out.length;
    q = p + r.used + 8;
    if (!r.end || q > b.length) {
      bad = 'stream';
      break;
    }
    if (crc32(r.out, 0, r.out.length) !== u32(b, q - 8)) bad ||= 'crc';
  }
  return starts.length ? { out: concat(parts, Math.min(n, INFLATE_MAX)), starts, bad, over: n > INFLATE_MAX || (bad === 'stream' && n === INFLATE_MAX) } : null;
}

/** The FNAME of a gzip header (RFC 1952: ISO 8859-1, no directory), or ''. */
function gzipName(b: Uint8Array) {
  if (!(b[3]! & 8)) return '';
  const p = b[3]! & 4 ? 12 + u16(b, 10) : 10;
  const s = b.subarray(p, b.indexOf(0, p));
  let name: string;
  try {
    name = utfStrict.decode(s); // what most writers put there
  } catch {
    name = Array.from(s, (c) => String.fromCharCode(c)).join('');
  }
  return name.split(/[/\\]/).pop()!;
}

/** The name gzip -d gives the file in an archive of this name. */
export const unnamed = (archive: string) => archive.replace(/\.tgz$/i, '.tar').replace(/\.svgz$/i, '.svg').replace(/\.gz$/i, '');

/** The files of a gzip-compressed tar, or the one file any other gzip file holds; its path is '' when the header does not name it. */
function gz(b: Uint8Array): ArchiveEntry[] | null {
  const r = gunzip(b);
  if (!r) return null;
  const { out, starts, bad, over } = r;
  if (out.length < 512 || !tarMatch(out)) return [{ path: gzipName(b), size: bad ? -1 : out.length, o: 0, dir: false, ...(over ? { no: 'big' } : held(b, 'gzip', [[0, b.length]], bad ? -1 : out.length)) }];
  // the tar offsets are inside the inflated data, so every entry points at the compressed data of the member it starts in
  const member = (o: number) => {
    let p = starts[1]!;
    for (let i = 0; i < starts.length && starts[i]! <= o; i += 2) p = starts[i + 1]!;
    return p;
  };
  return tar(out, starts.length > 2).map(({ data, no, ...e }) => ({
    ...e,
    o: member(e.o),
    ...(data ? held(b, 'gzip', [[0, b.length]], e.size, undefined, data.runs[0]) : no ? { no: no === 'cut' && over ? 'big' : no } : {}),
  }));
}

/** The entries of an archive whose listing needs no parser; null for the rest. */
export function listing(fmt: string, b: Uint8Array): ArchiveEntry[] | null {
  // Office documents and Android packages are ZIP archives
  if (fmt === 'ZIP' || fmt === 'DOCX' || fmt === 'XLSX' || fmt === 'PPTX' || fmt === 'APK') return zip(b);
  if (fmt === 'tar') return tar(b);
  if (fmt === 'gzip') return gz(b);
  return null;
}
