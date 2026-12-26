import { at, by, crc32, hx, pad, reader, typed } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder, Kind } from '../core/model';

/** Pages and single values that get fields of their own; the rest of a chunk or a page is one field. */
const MAX_PAGES = 4000;
const MAX_VALUES = 8000;
const PAGE_VALUES = 100;
/** Structures of each kind in the footer and the page index that are shown one by one. */
const SHOWN: Record<string, number> = { SchemaElement: 2000, RowGroup: 2000, ColumnChunk: 1500, KeyValue: 500, PageLocation: 4000, ColumnOrder: 1000, PageEncodingStats: 4000, SortingColumn: 1000 };
/** Structures kept in memory; the metadata of a file with more is read to its end, but not all of its pages are looked up. */
const MAX_KEPT = 300_000;
/** Values of one list that are kept for showing, and bytes of one value. */
const LIST_SHOWN = 32;
const TEXT_MAX = 256;
const MAX_DEPTH = 24;

// The first byte after PAR1 is the header of the first page, or of the footer when there are no rows: both start with
// field 1 as a 32-bit integer, 0x15. After PARE comes the 4-byte length of an encrypted module, whose top byte is 0.
export const parquetMatch = (b: Uint8Array) =>
  b.length >= 8 && ((at(b, 0, 'PAR1') && (b[4] === 0x15 || at(b, b.length - 4, 'PAR1'))) || (at(b, 0, 'PARE') && (b[7] === 0 || at(b, b.length - 4, 'PARE'))));

// parquet.thrift: the names of every enum value and of every field, by its number
const ENUM: Record<string, (string | undefined)[]> = {
  Type: ['BOOLEAN', 'INT32', 'INT64', 'INT96', 'FLOAT', 'DOUBLE', 'BYTE_ARRAY', 'FIXED_LEN_BYTE_ARRAY'],
  ConvertedType: ['UTF8', 'MAP', 'MAP_KEY_VALUE', 'LIST', 'ENUM', 'DECIMAL', 'DATE', 'TIME_MILLIS', 'TIME_MICROS', 'TIMESTAMP_MILLIS', 'TIMESTAMP_MICROS', 'UINT_8', 'UINT_16', 'UINT_32', 'UINT_64', 'INT_8', 'INT_16', 'INT_32', 'INT_64', 'JSON', 'BSON', 'INTERVAL'],
  FieldRepetitionType: ['REQUIRED', 'OPTIONAL', 'REPEATED'],
  Encoding: ['PLAIN', undefined, 'PLAIN_DICTIONARY', 'RLE', 'BIT_PACKED', 'DELTA_BINARY_PACKED', 'DELTA_LENGTH_BYTE_ARRAY', 'DELTA_BYTE_ARRAY', 'RLE_DICTIONARY', 'BYTE_STREAM_SPLIT', 'ALP'],
  CompressionCodec: ['UNCOMPRESSED', 'SNAPPY', 'GZIP', 'LZO', 'BROTLI', 'LZ4', 'ZSTD', 'LZ4_RAW'],
  PageType: ['DATA_PAGE', 'INDEX_PAGE', 'DICTIONARY_PAGE', 'DATA_PAGE_V2'],
  BoundaryOrder: ['UNORDERED', 'ASCENDING', 'DESCENDING'],
  EdgeInterpolationAlgorithm: ['SPHERICAL', 'VINCENTY', 'THOMAS', 'ANDOYER', 'KARNEY'],
};
const [DATA, , DICT, V2] = [0, 1, 2, 3];
const RLE_DICT = [2, 8];

/** Field number to name and type: a number type, `bin`, `str`, `val` (a value of the column), an enum, a struct, or a list of one of them; `!` after it when the field is required. */
const struct = (...f: string[]) => Object.fromEntries(f.map((x) => { const [id, name, type, must] = x.split(' '); return [id, [name, type, !!must]]; })) as Record<string, [name: string, type: string, must: boolean] | undefined>;
const AAD = ['1 aad_prefix bin', '2 aad_file_unique bin', '3 supply_aad_prefix bool'];
const STRUCT: Record<string, ReturnType<typeof struct>> = {
  FileMetaData: struct('1 version i32 !', '2 schema [SchemaElement !', '3 num_rows i64 !', '4 row_groups [RowGroup !', '5 key_value_metadata [KeyValue', '6 created_by str', '7 column_orders [ColumnOrder', '8 encryption_algorithm EncryptionAlgorithm', '9 footer_signing_key_metadata bin'),
  SchemaElement: struct('1 type Type', '2 type_length i32', '3 repetition_type FieldRepetitionType', '4 name str !', '5 num_children i32', '6 converted_type ConvertedType', '7 scale i32', '8 precision i32', '9 field_id i32', '10 logicalType LogicalType'),
  RowGroup: struct('1 columns [ColumnChunk !', '2 total_byte_size i64 !', '3 num_rows i64 !', '4 sorting_columns [SortingColumn', '5 file_offset i64', '6 total_compressed_size i64', '7 ordinal i16'),
  ColumnChunk: struct('1 file_path str', '2 file_offset i64 !', '3 meta_data ColumnMetaData', '4 offset_index_offset i64', '5 offset_index_length i32', '6 column_index_offset i64', '7 column_index_length i32', '8 crypto_metadata ColumnCryptoMetaData', '9 encrypted_column_metadata bin'),
  ColumnMetaData: struct('1 type Type !', '2 encodings [Encoding !', '3 path_in_schema [str !', '4 codec CompressionCodec !', '5 num_values i64 !', '6 total_uncompressed_size i64 !', '7 total_compressed_size i64 !', '8 key_value_metadata [KeyValue', '9 data_page_offset i64 !', '10 index_page_offset i64', '11 dictionary_page_offset i64', '12 statistics Statistics', '13 encoding_stats [PageEncodingStats', '14 bloom_filter_offset i64', '15 bloom_filter_length i32', '16 size_statistics SizeStatistics', '17 geospatial_statistics GeospatialStatistics'),
  Statistics: struct('1 max val', '2 min val', '3 null_count i64', '4 distinct_count i64', '5 max_value val', '6 min_value val', '7 is_max_value_exact bool', '8 is_min_value_exact bool', '9 nan_count i64'),
  SizeStatistics: struct('1 unencoded_byte_array_data_bytes i64', '2 repetition_level_histogram [i64', '3 definition_level_histogram [i64'),
  GeospatialStatistics: struct('1 bbox BoundingBox', '2 geospatial_types [i32'),
  BoundingBox: struct('1 xmin double !', '2 xmax double !', '3 ymin double !', '4 ymax double !', '5 zmin double', '6 zmax double', '7 mmin double', '8 mmax double'),
  KeyValue: struct('1 key str !', '2 value str'),
  PageEncodingStats: struct('1 page_type PageType !', '2 encoding Encoding !', '3 count i32 !'),
  SortingColumn: struct('1 column_idx i32 !', '2 descending bool !', '3 nulls_first bool !'),
  ColumnOrder: struct('1 TYPE_ORDER Empty', '2 IEEE_754_TOTAL_ORDER Empty', '3 INT96_TIMESTAMP_ORDER Empty'),
  LogicalType: struct('1 STRING Empty', '2 MAP Empty', '3 LIST Empty', '4 ENUM Empty', '5 DECIMAL DecimalType', '6 DATE Empty', '7 TIME TimeType', '8 TIMESTAMP TimeType', '10 INTEGER IntType', '11 UNKNOWN Empty', '12 JSON Empty', '13 BSON Empty', '14 UUID Empty', '15 FLOAT16 Empty', '16 VARIANT VariantType', '17 GEOMETRY GeometryType', '18 GEOGRAPHY GeographyType', '19 FILE Empty', '20 FINITE_VECTOR FiniteVectorType'),
  Empty: {},
  DecimalType: struct('1 scale i32 !', '2 precision i32 !'),
  TimeType: struct('1 isAdjustedToUTC bool !', '2 unit TimeUnit !'),
  TimeUnit: struct('1 MILLIS Empty', '2 MICROS Empty', '3 NANOS Empty'),
  IntType: struct('1 bitWidth i8 !', '2 isSigned bool !'),
  VariantType: struct('1 specification_version i8'),
  GeometryType: struct('1 crs str'),
  GeographyType: struct('1 crs str', '2 algorithm EdgeInterpolationAlgorithm'),
  FiniteVectorType: struct('1 num_elements i32 !'),
  ColumnCryptoMetaData: struct('1 ENCRYPTION_WITH_FOOTER_KEY Empty', '2 ENCRYPTION_WITH_COLUMN_KEY EncryptionWithColumnKey'),
  EncryptionWithColumnKey: struct('1 path_in_schema [str !', '2 key_metadata bin'),
  EncryptionAlgorithm: struct('1 AES_GCM_V1 Aad', '2 AES_GCM_CTR_V1 Aad'),
  Aad: struct(...AAD),
  FileCryptoMetaData: struct('1 encryption_algorithm EncryptionAlgorithm !', '2 key_metadata bin'),
  PageHeader: struct('1 type PageType !', '2 uncompressed_page_size i32 !', '3 compressed_page_size i32 !', '4 crc i32', '5 data_page_header DataPageHeader', '6 index_page_header Empty', '7 dictionary_page_header DictionaryPageHeader', '8 data_page_header_v2 DataPageHeaderV2'),
  DataPageHeader: struct('1 num_values i32 !', '2 encoding Encoding !', '3 definition_level_encoding Encoding !', '4 repetition_level_encoding Encoding !', '5 statistics Statistics'),
  DictionaryPageHeader: struct('1 num_values i32 !', '2 encoding Encoding !', '3 is_sorted bool'),
  DataPageHeaderV2: struct('1 num_values i32 !', '2 num_nulls i32 !', '3 num_rows i32 !', '4 encoding Encoding !', '5 definition_levels_byte_length i32 !', '6 repetition_levels_byte_length i32 !', '7 is_compressed bool', '8 statistics Statistics'),
  PageLocation: struct('1 offset i64 !', '2 compressed_page_size i32 !', '3 first_row_index i64 !'),
  OffsetIndex: struct('1 page_locations [PageLocation !', '2 unencoded_byte_array_data_bytes [i64'),
  ColumnIndex: struct('1 null_pages [bool !', '2 min_values [val !', '3 max_values [val !', '4 boundary_order BoundaryOrder !', '5 null_counts [i64', '6 repetition_level_histograms [i64', '7 definition_level_histograms [i64', '8 nan_counts [i64'),
  BloomFilterHeader: struct('1 numBytes i32 !', '2 algorithm BloomFilterAlgorithm !', '3 hash BloomFilterHash !', '4 compression BloomFilterCompression !'),
  BloomFilterAlgorithm: struct('1 BLOCK Empty'),
  BloomFilterHash: struct('1 XXHASH Empty'),
  BloomFilterCompression: struct('1 UNCOMPRESSED Empty'),
};
/** Small structures shown as one field, on one line. */
const INLINE = new Set(['LogicalType', 'ColumnOrder', 'ColumnCryptoMetaData', 'EncryptionAlgorithm', 'PageEncodingStats', 'SortingColumn', 'PageLocation', 'BoundingBox', 'Empty', 'BloomFilterAlgorithm', 'BloomFilterHash', 'BloomFilterCompression']);

/** Thrift compact protocol: the type number in a field or list header. A true field is 1, a false one 2. */
const WIRE: Record<string, number> = { bool: 1, i8: 3, i16: 4, i32: 5, i64: 6, double: 7, bin: 8, str: 8, val: 8 };
const wire = (type: string) => (type[0] === '[' ? 9 : ENUM[type] ? 5 : (WIRE[type] ?? 12));

/** Unsigned LEB128 at p, before z, and where it ends; null when it does not end in 10 bytes. */
function uvarint(b: Uint8Array, p: number, z: number): [Int, number] | null {
  let v = 0;
  for (let i = 0; i < 7 && p + i < z; i++) {
    v += (b[p + i]! & 0x7f) * 2 ** (7 * i);
    if (b[p + i]! < 0x80) return [v, p + i + 1];
  }
  let w = BigInt(v);
  for (let i = 7; i < 10 && p + i < z; i++) {
    w |= BigInt(b[p + i]! & 0x7f) << BigInt(7 * i);
    if (b[p + i]! < 0x80) return [BigInt.asUintN(64, w), p + i + 1];
  }
  return null;
}
/** Zigzag: 0, 1, 2, 3 stand for 0, -1, 1, -2. */
const signed = (v: Int): Int => {
  if (typeof v === 'number') return v % 2 ? -(v + 1) / 2 : v / 2;
  const x = v & 1n ? -(v >> 1n) - 1n : v >> 1n;
  return x >= -9007199254740991n && x <= 9007199254740991n ? Number(x) : x;
};

type Val = Int | boolean | Uint8Array | Rec | List;
interface List { count: number; items: Val[] }
interface Rec {
  v: Record<string, Val | undefined>;
  /** Where the structure ends, or where the part that cannot be read starts. */
  end: number;
  ok: boolean;
}
const num = (x: Val | undefined) => (typeof x === 'number' ? x : typeof x === 'bigint' ? Number(x) : undefined);
const rec = (x: Val | undefined) => (x && typeof x === 'object' && 'v' in x ? x : undefined);
const list = (x: Val | undefined) => (x && typeof x === 'object' && 'items' in x ? x : undefined);
const recs = (x: Val | undefined) => (list(x)?.items ?? []) as Rec[];
const text = (x: Val | undefined) => (x instanceof Uint8Array ? clean(new TextDecoder().decode(x.subarray(0, TEXT_MAX))) : '');
const clean = (s: string) => s.replace(/[\0-\x1f\x7f]/g, '·');
/** The name of the one field a union holds. */
const union = (x: Rec | undefined) => (x ? Object.keys(x.v)[0] : undefined);

/** The first required field that a structure lacks; also looked for in the small structures inside a small one. */
function lacks(type: string, x: Rec): string | undefined {
  for (const [name, ty, must] of Object.values(STRUCT[type]!) as [string, string, boolean][]) {
    const v = x.v[name];
    if (v === undefined && must) return name;
    const y = INLINE.has(type) && rec(v) ? lacks(ty, rec(v)!) : undefined;
    if (y) return y;
  }
  return undefined;
}

/** What is wrong with a value: how bad it is, words to add, or the whole text in place of the value. */
interface Fault { how?: boolean | 'warn' | 'error'; say?: string; val?: string }
/** Where fields go while a structure is read; without it the structure is only decoded. */
interface Out {
  leaf?: Leaf;
  /** Before element i of a list of structures, and after the list. */
  enter?(type: string, i: number, p: number): void;
  leave?(type: string, end: number): void;
  check?(type: string, name: string, v: Val): Fault | undefined;
}

interface Ctx { b: Uint8Array; r: Reader; B: Builder; t: T; about: Record<string, string>; left: Record<string, number>; kept: number }

function hex(x: Uint8Array, n = 24) {
  return Array.from(x.subarray(0, n), (v) => v.toString(16).padStart(2, '0')).join(' ').toUpperCase() + (x.length > n ? ' …' : '');
}
/** Bytes of unknown meaning: as text when they are text. */
function bytes(t: T, x: Uint8Array) {
  if (!x.length) return t('empty', 'boş');
  const part = x.subarray(0, TEXT_MAX);
  return part.every((v) => v >= 32 && v < 127) ? text(x) : hex(x);
}

function read(c: Ctx, type: string, p: number, z: number, out?: Out, prefix = '', depth = 0): Rec {
  const { b, B, t } = c;
  const v: Rec['v'] = {};
  const spec = STRUCT[type]!;
  let id = 0;
  const kind = (name: string, ty: string): Kind => (ty === 'str' || name === 'path_in_schema' ? 'str' : ty === 'val' || ty === '[val' ? 'dat' : name === 'crc' ? 'chk' : /offset|size|length|num_|bytes|count|Bytes/i.test(name) ? 'len' : 'hdr');
  const put = (o: number, n: number, name: string, ty: string, x: Val, val: string) => {
    if (!out) return;
    const k = kind(name, ty);
    const wrong = out.check?.(type, name, x) ?? faulty(t, ty, k, name, x, out.leaf);
    B.add(o, n, k, prefix + name, (wrong?.val ?? val) + (wrong?.say ? ' · ' + wrong.say : ''), c.about[`${type}.${name}`] ?? c.about[name.replace(/\[\d+\]$/, '')] ?? '');
    if (wrong?.how !== undefined) B.bad(wrong.how);
  };
  const fail = (): Rec => ({ v, end: p, ok: false });
  while (p < z && depth < MAX_DEPTH) {
    const h = b[p]!;
    if (!h) {
      const done = { v, end: p + 1, ok: true };
      if (out) {
        const gone = lacks(type, done);
        B.add(p, 1, 'hdr', prefix + t('stop', 'bitiş'), '0' + (gone ? without(t, gone) : ''), t(`A zero byte ends the ${type} structure.`, `Bir sıfır byte ${type} yapısını bitirir.`));
        if (gone) B.bad('error');
      }
      return done;
    }
    let q = p + 1;
    if (h >> 4) id += h >> 4;
    else {
      const x = uvarint(b, q, z);
      if (!x) return fail();
      [id, q] = [Number(signed(x[0])), x[1]];
    }
    const w = h & 15;
    const field = spec[id];
    if (!field) {
      const e = skip(b, w, q, z, depth);
      if (e < 0) return fail();
      if (out) B.add(p, e - p, 'dat', prefix + t('field ', 'alan ') + id, by(e - p), t('The specification has no field with this number; readers skip it.', 'Belirtimde bu numarada bir alan yok; okuyucular onu atlar.'));
      p = e;
      continue;
    }
    const [name, ty] = field;
    if (ty === 'bool' ? w !== 1 && w !== 2 : w !== wire(ty)) return fail();
    if (ty === 'bool') {
      v[name] = w === 1;
      put(p, q - p, name, ty, w === 1, String(w === 1));
      p = q;
    } else if (w === 12) {
      const flat = INLINE.has(ty);
      if (out && !flat) {
        B.add(p, q - p, 'hdr', prefix + name, t(`structure · ${ty}`, `yapı · ${ty}`), c.about[`${type}.${name}`] ?? t('One byte: the distance from the number of the last field and the type 12, a structure. Its fields follow.', 'Tek byte: önceki alan numarasına uzaklık ve 12 türü, yani yapı. Alanları ardından gelir.'));
      }
      const x = read(c, ty, q, z, flat ? undefined : out, name === 'meta_data' || /page_header/.test(name) ? '' : name + '.', depth + 1);
      v[name] = x;
      if (!x.ok) return flat ? fail() : { v, end: x.end, ok: false };
      if (flat) put(p, x.end - p, name, ty, x, inline(c, ty, x));
      p = x.end;
    } else if (w === 9) {
      let n: number = b[q]! >> 4;
      const et = b[q]! & 15;
      if (q >= z) return fail();
      q++;
      if (n === 15) {
        const x = uvarint(b, q, z);
        if (!x) return fail();
        [n, q] = [Number(x[0]), x[1]];
      }
      const of = ty.slice(1);
      // every element takes at least one byte
      if (n > z - q || (n && (of === 'bool' ? et !== 1 && et !== 2 : et !== wire(of)))) return fail();
      const items: Val[] = [];
      const l: List = { count: n, items };
      v[name] = l;
      if (!STRUCT[of]) {
        for (let i = 0; i < n; i++) {
          const x = scalar(b, of, q, z);
          if (!x) return fail();
          if (i < LIST_SHOWN) items.push(x[0]);
          q = x[1];
        }
        if (out) put(p, q - p, name, ty, l, n ? items.map((x) => say(c, of, x, out.leaf)).join(', ') + (n > LIST_SHOWN ? ` … (${n})` : '') : t('empty', 'boş'));
        p = q;
        continue;
      }
      put(p, q - p, name, 'count', l, `${n} × ${of}`);
      for (let i = 0; i < n; i++) {
        const room = c.left[of] ?? 1000;
        if (out) c.left[of] = room - 1;
        if (out && room <= 0) {
          const from = q;
          for (let k = i; k < n; k++) {
            const x = read(c, of, q, z, undefined, '', depth + 1);
            if (!x.ok) return { v, end: from, ok: false };
            q = x.end;
          }
          B.add(from, q - from, 'dat', t(`More ${of} structures`, `Diğer ${of} yapıları`), `${n - i} · ${by(q - from)}`, t('A file with very many of these shows only the first ones field by field. These were read to their end too.', 'Bunlardan çok fazla içeren bir dosyada yalnızca ilkleri alan alan gösterilir. Bunlar da sonuna kadar okundu.'));
          break;
        }
        out?.enter?.(of, i, q);
        const flat = INLINE.has(of);
        const x = read(c, of, q, z, flat ? undefined : out, '', depth + 1);
        if (c.kept < MAX_KEPT) items.push(x), c.kept++;
        if (!x.ok) return { v, end: flat ? q : x.end, ok: false };
        if (flat) put(q, x.end - q, `${name}[${i}]`, of, x, inline(c, of, x));
        q = x.end;
      }
      if (n) out?.leave?.(of, q);
      p = q;
    } else {
      const x = scalar(b, ty, q, z);
      if (!x) return fail();
      v[name] = x[0];
      if (out) put(p, x[1] - p, name, ty, x[0], say(c, ty, x[0], out.leaf) + (/_offset$/.test(name) && num(x[0])! > 9 ? ` · ${hx(x[0] as Int)}` : ''));
      p = x[1];
    }
  }
  return fail();
}

const without = (t: T, name: string) => t(` · the required field ${name} is missing`, ` · zorunlu ${name} alanı yok`);
const ENUM_ERR = (t: T) => t('not in the specification', 'belirtimde yok');
/** Bytes of a value of each physical type; undefined for the two byte array types. */
const WIDTH = [1, 4, 8, 12, 4, 8];

/** Faults a value shows on its own: an enum value that does not exist, a negative size, a limit of the wrong length. */
function faulty(t: T, ty: string, k: Kind, name: string, x: Val, leaf?: Leaf): Fault | undefined {
  if (ENUM[ty] && !ENUM[ty][x as number]) return { how: 'error' };
  const gone = INLINE.has(ty) && rec(x) ? lacks(ty, rec(x)!) : undefined;
  if (gone) return { how: 'error', say: without(t, gone).slice(3) };
  if (ty === '[Encoding' && (x as List).items.some((e) => !ENUM.Encoding![e as number])) return { how: 'error', say: ENUM_ERR(t) };
  if (k === 'len' && num(x)! < 0) return { how: name === 'file_offset' ? 'warn' : 'error', say: t('negative', 'negatif') };
  const w = WIDTH[leaf?.type ?? -1];
  if (ty === 'val' && w && (x as Uint8Array).length !== w) return { how: 'warn' };
  return undefined;
}

/** One value that is not a structure, and where it ends; null when it is cut or malformed. */
function scalar(b: Uint8Array, ty: string, p: number, z: number): [Val, number] | null {
  if (ty === 'bool' || ty === 'i8') return p < z ? [ty === 'bool' ? b[p] === 1 : (b[p]! << 24) >> 24, p + 1] : null;
  if (ty === 'double') return p + 8 <= z ? [b.subarray(p, p + 8), p + 8] : null;
  const x = uvarint(b, p, z);
  if (!x) return null;
  if (wire(ty) !== 8) return [signed(x[0]), x[1]];
  const n = Number(x[0]);
  return n <= z - x[1] ? [b.subarray(x[1], x[1] + n), x[1] + n] : null;
}

/** End of a value whose meaning is not known, or -1. */
function skip(b: Uint8Array, w: number, p: number, z: number, depth: number): number {
  if (depth > MAX_DEPTH) return -1;
  if (w === 1 || w === 2) return p;
  if (w === 3) return p < z ? p + 1 : -1;
  if (w === 7 || w === 13) return p + (w === 7 ? 8 : 16) <= z ? p + (w === 7 ? 8 : 16) : -1;
  if (w >= 4 && w <= 8) return scalar(b, w === 8 ? 'bin' : 'i64', p, z)?.[1] ?? -1;
  if (w === 12) {
    while (p < z) {
      const h = b[p++]!;
      if (!h) return p;
      if (!(h >> 4)) {
        const x = uvarint(b, p, z);
        if (!x) return -1;
        p = x[1];
      }
      if ((p = skip(b, h & 15, p, z, depth + 1)) < 0) return -1;
    }
    return -1;
  }
  if (w < 9 || w > 11 || p >= z) return -1;
  let n: number = b[p]! >> 4;
  if (w === 11 || n === 15) {
    const x = uvarint(b, w === 11 ? p : p + 1, z);
    if (!x) return -1;
    [n, p] = [Number(x[0]), w === 11 ? x[1] : x[1] - 1];
    if (w === 11 && !n) return p;
  }
  if (p >= z) return -1;
  const kinds = w === 11 ? [b[p]! >> 4, b[p]! & 15] : [b[p]! & 15];
  p++;
  if (n > z - p) return -1;
  // inside a list a boolean takes a byte
  for (let i = 0; i < n; i++) for (const k of kinds) if ((p = skip(b, k === 1 || k === 2 ? 3 : k, p, z, depth + 1)) < 0) return -1;
  return p;
}

const dbl = (t: T, x: Uint8Array) => typed(t, reader(x, true).len < 8 ? 0 : new DataView(x.buffer, x.byteOffset).getFloat64(0, true));

function say(c: Ctx, ty: string, x: Val, leaf?: Leaf): string {
  const { t } = c;
  if (ty === 'double') return dbl(t, x as Uint8Array);
  if (ty === 'str') return text(x) || t('empty', 'boş');
  if (ty === 'val') return leaf ? show(t, leaf, x as Uint8Array) : bytes(t, x as Uint8Array);
  if (ty === 'bin') return `${by((x as Uint8Array).length)} · ${bytes(t, x as Uint8Array)}`;
  if (ENUM[ty]) return `${x} · ${ENUM[ty][x as number] ?? t('unknown', 'bilinmiyor')}`;
  return String(x);
}

/** A small structure on one line: its name for an empty one, else its fields. */
function inline(c: Ctx, ty: string, x: Rec): string {
  return Object.entries(x.v).map(([name, v]) => {
    const f = Object.values(STRUCT[ty]!).find((s) => s![0] === name)![1];
    const r = rec(v);
    if (r) { const s = inline(c, f, r); return name === 'unit' ? `unit ${s}` : s ? `${name} (${s})` : name; }
    const l = list(v);
    return `${name} ${l ? l.items.map((i) => say(c, f.slice(1), i)).join('.') : ENUM[f] ? (ENUM[f][v as number] ?? v) : say(c, f, v!)}`;
  }).join(', ');
}

/** A column of the schema that holds values. */
interface Leaf {
  path: string;
  type?: number;
  /** Bytes of a FIXED_LEN_BYTE_ARRAY value. */
  width: number;
  /** Highest definition and repetition level. */
  def: number;
  rep: number;
  /** What the values stand for, by the names of LogicalType. */
  as?: string;
  unit: number;
  utc: boolean;
  scale: number;
  unsigned: boolean;
}

const FROM_CONVERTED: Record<number, [as: string, unit?: number]> = { 0: ['STRING'], 4: ['ENUM'], 5: ['DECIMAL'], 6: ['DATE'], 7: ['TIME', 3], 8: ['TIME', 6], 9: ['TIMESTAMP', 3], 10: ['TIMESTAMP', 6], 11: ['UINT'], 12: ['UINT'], 13: ['UINT'], 14: ['UINT'], 19: ['JSON'] };

/** The columns of the flattened tree, and whether the numbers of children add up. */
function leavesOf(schema: Rec[]): { leaves: Leaf[]; whole: boolean } {
  const leaves: Leaf[] = [];
  const stack: { path: string; def: number; rep: number; left: number }[] = [];
  let whole = schema.length > 0;
  schema.forEach(({ v }, i) => {
    while (stack.length && !stack.at(-1)!.left) stack.pop();
    const up = stack.at(-1);
    if (i && !up) return void (whole = false);
    if (up) up.left--;
    const rt = i ? num(v.repetition_type) : 0;
    const name = text(v.name);
    const path = !up || stack.length === 1 ? (i ? name : '') : (up.path.length > TEXT_MAX ? '…' : up.path) + '.' + name;
    const [def, rep] = [(up?.def ?? 0) + (rt ? 1 : 0), (up?.rep ?? 0) + (rt === 2 ? 1 : 0)];
    const kids = num(v.num_children) ?? 0;
    if (kids > 0 || !i) return void stack.push({ path, def, rep, left: kids });
    const lt = rec(v.logicalType);
    const args = rec(lt?.v[union(lt) ?? '']);
    const old = FROM_CONVERTED[num(v.converted_type) ?? -1];
    const as = union(lt) ?? old?.[0];
    leaves.push({
      path, def, rep, as,
      type: num(v.type),
      width: num(v.type_length) ?? 0,
      unit: { MILLIS: 3, MICROS: 6, NANOS: 9 }[union(rec(args?.v.unit)) ?? ''] ?? old?.[1] ?? 0,
      utc: args?.v.isAdjustedToUTC !== false,
      scale: num(args?.v.scale) ?? num(v.scale) ?? 0,
      unsigned: as === 'UINT' || args?.v.isSigned === false,
    });
  });
  return { leaves, whole: whole && stack.every((s) => !s.left) };
}

/** A count of units since 1970 as a date and time; the plain number when it is out of range. */
function instant(v: bigint, unit: number, utc: boolean) {
  const one = 10n ** BigInt(unit);
  const part = ((v % one) + one) % one;
  const ms = Number((v - part) / one) * 1000;
  if (Math.abs(ms) > 8.64e15) return String(v);
  const frac = part ? '.' + String(part).padStart(unit, '0') : '';
  return new Date(ms).toISOString().slice(0, -5) + frac + (utc ? 'Z' : '');
}

const decimal = (v: bigint, scale: number) => {
  if (scale <= 0 || scale > 100) return String(v);
  const s = String(v < 0n ? -v : v).padStart(scale + 1, '0');
  return (v < 0n ? '-' : '') + s.slice(0, -scale) + '.' + s.slice(-scale);
};

/** One value of a column in PLAIN encoding, without the length a byte array has in front. */
function show(t: T, l: Leaf, x: Uint8Array): string {
  const w = WIDTH[l.type ?? -1];
  if (!x.length) return t('empty', 'boş');
  if (w === undefined) {
    if (l.type === undefined) return bytes(t, x);
    if (l.as === 'UUID' && x.length === 16) return Array.from(x, (v) => v.toString(16).padStart(2, '0')).join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
    if (l.as === 'DECIMAL' && x.length <= 32) return decimal(BigInt.asIntN(x.length * 8, x.reduce((a, v) => (a << 8n) | BigInt(v), 0n)), l.scale);
    if (l.as === 'FLOAT16' && x.length === 2) {
      const [e, m, s] = [(x[1]! >> 2) & 31, ((x[1]! & 3) << 8) | x[0]!, x[1]! >> 7 ? -1 : 1];
      return typed(t, s * (e === 31 ? (m ? NaN : Infinity) : e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024)));
    }
    return (l.as === 'STRING' || l.as === 'ENUM' || l.as === 'JSON') ? text(x) : bytes(t, x);
  }
  if (x.length !== w) return t(`${by(x.length)}, not ${w}`, `${w} yerine ${by(x.length)}`);
  const d = new DataView(x.buffer, x.byteOffset, w);
  if (l.type === 0) return String(x[0] !== 0);
  if (l.type === 3) return instant((BigInt(d.getUint32(8, true)) - 2440588n) * 86_400_000_000_000n + d.getBigUint64(0, true), 9, false);
  if (l.type === 4) return typed(t, d.getFloat32(0, true), (v) => String(+v.toPrecision(8)));
  if (l.type === 5) return typed(t, d.getFloat64(0, true));
  const v = l.unsigned ? (w === 4 ? BigInt(d.getUint32(0, true)) : d.getBigUint64(0, true)) : w === 4 ? BigInt(d.getInt32(0, true)) : d.getBigInt64(0, true);
  if (l.as === 'DATE') return Math.abs(Number(v)) <= 1e8 ? new Date(Number(v) * 86_400_000).toISOString().slice(0, -14) : String(v);
  if (l.as === 'TIMESTAMP') return instant(v, l.unit, l.utc);
  if (l.as === 'TIME') {
    const one = 10n ** BigInt(l.unit);
    const s = Number(v / one);
    return v < 0n || s >= 86_400 ? String(v) : [s / 3600, (s / 60) % 60, s % 60].map((n) => pad(Math.floor(n))).join(':') + (v % one ? '.' + String(v % one).padStart(l.unit, '0') : '');
  }
  return l.as === 'DECIMAL' ? decimal(v, l.scale) : String(v);
}

/** A fault when a smallest value is above the largest one. Only for types whose order is plain: numbers and texts. */
function crossed(t: T, l: Leaf, min: (Val | undefined)[], max: (Val | undefined)[]): Fault | undefined {
  const key = (x: Val | undefined) => {
    if (!(x instanceof Uint8Array) || !x.length) return undefined;
    if (l.type === 6 && l.as === 'STRING') return hex(x, TEXT_MAX);
    if (l.unsigned || x.length !== WIDTH[l.type ?? -1] || l.type === 3) return undefined;
    const d = new DataView(x.buffer, x.byteOffset, x.length);
    return l.type === 1 ? d.getInt32(0, true) : l.type === 2 ? d.getBigInt64(0, true) : l.type === 4 ? d.getFloat32(0, true) : l.type === 5 ? d.getFloat64(0, true) : undefined;
  };
  return min.some((x, i) => { const [a, b] = [key(x), key(max[i])]; return a !== undefined && b !== undefined && a > b; }) ? { how: 'warn', say: t('the smallest value is above the largest', 'en küçük değer en büyükten büyük') } : undefined;
}

/** The first `want` values of a run-length and bit-packed stream; stops where it is damaged. */
function hybrid(b: Uint8Array, p: number, z: number, bits: number, want: number): number[] {
  const out: number[] = [];
  const w = Math.ceil(bits / 8);
  while (p < z && out.length < want) {
    const h = uvarint(b, p, z);
    if (!h) break;
    p = h[1];
    let n = Math.floor(Number(h[0]) / 2);
    if (!n) break;
    if (Number(h[0]) % 2) {
      const from = p;
      p += n * bits;
      for (let i = 0; i < n * 8 && out.length < want; i++) {
        let v = 0;
        for (let k = 0; k < bits; k++) {
          const bit = i * bits + k;
          if (from + (bit >> 3) >= z) return out;
          if ((b[from + (bit >> 3)]! >> (bit & 7)) & 1) v += 2 ** k;
        }
        out.push(v);
      }
    } else {
      if (p + w > z) break;
      let v = 0;
      for (let k = 0; k < w; k++) v += b[p + k]! * 2 ** (8 * k);
      for (p += w; n-- && out.length < want; ) out.push(v);
    }
  }
  return out;
}
const some = (x: (number | string)[], all: number) => x.slice(0, LIST_SHOWN).join(', ') + (all > Math.min(x.length, LIST_SHOWN) ? ', …' : '');

interface Column {
  leaf: Leaf;
  codec: number;
  /** The first entries of the dictionary page; missing when there was none. */
  dict?: string[];
  /** Entries it says it has. */
  entries?: number;
}
interface Page {
  /** Start of the header, of the data, and of what follows. */
  p: number;
  o: number;
  end: number;
  type: number;
  /** Values it holds, nulls included; 0 for a dictionary. */
  count: number;
}

/**
 * Reads the page at p, whose room ends at z; with `cut` the file itself ends there. Without a column the data stays one
 * field. Null when no page header stands there.
 */
function page(c: Ctx, p: number, z: number, cut: boolean, title: (kind: string) => string, col?: Column): Page | null {
  const { b, B, t } = c;
  const h = read(c, 'PageHeader', p, z);
  const type = num(h.v.type) ?? -1;
  const [raw, len] = [num(h.v.uncompressed_page_size) ?? -1, num(h.v.compressed_page_size) ?? -1];
  const sub = rec(h.v[['data_page_header', 'index_page_header', 'dictionary_page_header', 'data_page_header_v2'][type] ?? '']);
  if (!h.ok || !sub || raw < 0 || len < 0) return null;
  const o = h.end;
  const whole = o + len <= z;
  const end = whole ? o + len : z;
  const sum = num(h.v.crc);
  const real = sum !== undefined && whole ? crc32(b, o, end) : 0;
  // where nothing is packed and no value can be null, the values can be counted
  const plain = whole && col && !col.codec && num(sub.v.encoding) === 0 && (type === DICT || (type === DATA && !col.leaf.def && !col.leaf.rep));
  const held = plain ? holds(b, c.r, o, end, col.leaf) : undefined;
  B.group(title(type === DICT ? t('dictionary page', 'sözlük sayfası') : type === 1 ? t('index page', 'dizin sayfası') : t('data page', 'veri sayfası')));
  c.left.PageHeader!--;
  read(c, 'PageHeader', p, z, {
    leaf: col?.leaf,
    check(_, name, v) {
      if (name === 'crc') return !whole ? { val: hx(sum! >>> 0) } : sum! >>> 0 === real ? { val: `${hx(real)} · ${t('valid', 'doğru')}` } : { how: false, val: `${hx(sum! >>> 0)} · ${t('MISMATCH, the data gives', 'UYUŞMUYOR, veriden çıkan')} ${hx(real)}` };
      if (name === 'compressed_page_size' && !whole && !cut) return { how: 'error', say: t(`only ${by(z - o)} of room here`, `burada yalnızca ${by(z - o)} yer var`) };
      if (!col) return undefined;
      if (name === 'uncompressed_page_size' && !col.codec && raw !== len) return { how: 'error', say: t('the column is not compressed, so both sizes should be equal', 'sütun sıkıştırılmamış, iki boyut eşit olmalı') };
      if (name === 'num_values' && held !== undefined && held !== v) return { how: 'error', say: t(`the page holds ${held}`, `sayfada ${held} değer var`) };
      if (name === 'encoding' && type !== DICT && RLE_DICT.includes(v as number) && !col.dict) return { how: 'error', say: t('there is no dictionary page', 'sözlük sayfası yok') };
      if (name === 'definition_level_encoding' && col.leaf.def && v !== 3 && v !== 4) return { how: 'error', say: t('not an encoding for levels', 'düzeyler için bir kodlama değil') };
    },
  });
  const pg: Page = { p, o, end, type, count: type === DATA || type === V2 ? num(sub.v.num_values) ?? 0 : 0 };
  // a column of nulls has a dictionary page without entries, which takes no bytes
  if (type === DICT && col) [col.dict, col.entries] = [[], num(sub.v.num_values)];
  if (!len) return pg;
  if (!col) {
    B.add(o, cut ? len : end - o, 'dat', t('Page data', 'Sayfa verisi'), by(len), t('Without the footer it is not known which column this is or how it is compressed.', 'Alt bilgi olmadan bunun hangi sütun olduğu ve nasıl sıkıştırıldığı bilinmez.'));
    return pg;
  }
  const { leaf, codec } = col;
  const dict = col.dict ?? [];
  const enc = num(sub.v.encoding) ?? -1;
  let q = o;
  let there = pg.count;
  if (type === V2) {
    // version 2 leaves the levels uncompressed and gives their lengths in the header
    for (const [k, max] of [['repetition_levels_byte_length', leaf.rep], ['definition_levels_byte_length', leaf.def]] as const) {
      const n = Math.min(Math.max(num(sub.v[k]) ?? 0, 0), end - q);
      if (n) there = levels(c, q, q + n, k[0] === 'r', max, pg.count);
      q += n;
    }
  }
  const packed = codec !== 0 && (type !== V2 || sub.v.is_compressed !== false);
  const rest = (name: string, val: string, desc: string) => { if (end > q) B.add(q, end - q, 'dat', name, val, desc); };
  if (packed) {
    rest(t('Compressed data', 'Sıkıştırılmış veri'), `${ENUM.CompressionCodec![codec] ?? '?'} · ${by(end - q)} → ${by(raw - (q - o))}`, t('Levels and values of the page, compressed as one piece. Another page can be read without this one.', 'Sayfanın düzeyleri ve değerleri tek parça olarak sıkıştırılmış. Başka bir sayfa bu sayfa olmadan okunabilir.'));
    return pg;
  }
  if (type === DATA) {
    for (const [first, max, e] of [[true, leaf.rep, sub.v.repetition_level_encoding], [false, leaf.def, sub.v.definition_level_encoding]] as const) {
      if (!max || q >= end) continue;
      // the old BIT_PACKED levels have no length in front
      const old = num(e) === 4;
      const n = old ? Math.ceil((Math.max(pg.count, 0) * bitsOf(max)) / 8) : q + 4 <= end ? c.r.u32(q) : end;
      if (!old) {
        B.add(q, Math.min(4, end - q), 'len', first ? t('Length of the repetition levels', 'Tekrar düzeylerinin uzunluğu') : t('Length of the definition levels', 'Tanım düzeylerinin uzunluğu'), by(n));
        if (n > end - q - 4) B.bad('error');
        q = Math.min(q + 4, end);
      }
      const to = Math.min(q + n, end);
      if (to > q) there = levels(c, q, to, first, max, old ? 0 : pg.count) || (old ? pg.count : 0);
      q = to;
    }
  }
  if (type === DICT || type === DATA || type === V2) values(c, q, end, enc, leaf, type === DICT, dict, there, col.entries);
  else rest(t('Page data', 'Sayfa verisi'), by(end - q), '');
  return pg;
}

/** Values in PLAIN encoding that fill the bytes from p to z; undefined when their size is not known or they do not fit. */
function holds(b: Uint8Array, r: Reader, p: number, z: number, leaf: Leaf) {
  const w = leaf.type === 7 ? leaf.width : WIDTH[leaf.type ?? -1];
  if (!leaf.type || (leaf.type !== 6 && !((w ?? 0) > 0))) return undefined;
  if (leaf.type !== 6) return (z - p) % w! ? undefined : (z - p) / w!;
  let n = 0;
  for (; p + 4 <= z; n++) p += 4 + r.u32(p);
  return p === z ? n : undefined;
}

const bitsOf = (max: number) => 32 - Math.clz32(max);

/** Maps the levels and returns how many values are there at most; the tail of the last run is padding. */
function levels(c: Ctx, p: number, z: number, rep: boolean, max: number, count: number) {
  const { b, B, t } = c;
  const v = hybrid(b, p, z, bitsOf(max), Math.min(LIST_SHOWN + 1, Math.max(count, 0)));
  B.add(p, z - p, 'dat', rep ? t('Repetition levels', 'Tekrar düzeyleri') : t('Definition levels', 'Tanım düzeyleri'), v.length ? some(v, v.length) : by(z - p), rep
    ? t('One number per value: 0 starts a new row, a higher one continues a list. Stored as runs.', 'Her değer için bir sayı: 0 yeni bir satır başlatır, daha büyüğü bir listeyi sürdürür. Ardışık tekrarlar hâlinde saklanır.')
    : t(`One number per value: ${max} means the value is there, a lower one that it, or a level above it, is null or empty. Nulls take no other space.`, `Her değer için bir sayı: ${max} değerin var olduğunu, daha küçüğü kendisinin ya da bir üst düzeyinin null ya da boş olduğunu söyler. Null değerler başka yer kaplamaz.`));
  if (v.some((x) => x > max)) B.bad('error');
  return !rep && v.length === count ? v.filter((x) => x === max).length : count;
}

/** The values of a page that is not compressed: one field each for the first ones in PLAIN encoding, else what the encoding tells at once. */
function values(c: Ctx, p: number, z: number, enc: number, leaf: Leaf, isDict: boolean, dict: string[], count: number, entries = Infinity) {
  const { b, r, B, t } = c;
  if (p >= z) return;
  const name = (i: number) => (isDict ? t('Entry ', 'Kayıt ') : t('Value ', 'Değer ')) + i;
  const w = leaf.type === 7 ? leaf.width : WIDTH[leaf.type ?? -1];
  if ((enc === 0 || (isDict && enc === 2)) && leaf.type === 0) {
    const n = Math.min(Math.max(count, 0), (z - p) * 8);
    const v = Array.from({ length: Math.min(n, LIST_SHOWN) }, (_, i) => String(!!((b[p + (i >> 3)]! >> (i & 7)) & 1)));
    B.add(p, z - p, 'dat', t('Values', 'Değerler'), some(v, v.length < n ? n : v.length), t('One bit per value, the lowest bit of each byte first.', 'Her değer için bir bit; her byte’ın en düşük biti önce gelir.'));
    return;
  }
  if ((enc === 0 || (isDict && enc === 2)) && (leaf.type === 6 || (w ?? 0) > 0)) {
    let i = 0;
    for (; p < z && i < PAGE_VALUES && c.left.Value! > 0; i++) {
      const n = leaf.type === 6 ? (p + 4 <= z ? 4 + r.u32(p) : 4) : w!;
      const v = p + n <= z ? show(t, leaf, b.subarray(leaf.type === 6 ? p + 4 : p, p + n)) : '';
      c.left.Value!--;
      B.add(p, Math.min(n, z - p), 'dat', name(i), v || t(`${by(n)}, more than the page has left`, `${by(n)}, sayfada kalandan fazla`), i ? '' : leaf.type === 6 ? t('A 4-byte length, then the bytes of the value.', '4 byte’lık uzunluk, ardından değerin byte’ları.') : t(`A value of ${by(w!)}, little-endian for numbers.`, `${by(w!)} uzunluğunda bir değer; sayılar little-endian saklanır.`));
      if (!v) return B.bad('error');
      if (isDict) dict.push(v);
      p += n;
    }
    if (p < z) B.add(p, z - p, 'dat', isDict ? t('More entries', 'Diğer kayıtlar') : t('More values', 'Diğer değerler'), (leaf.type === 6 ? '' : `${Math.floor((z - p) / w!)} × ${by(w!)} · `) + by(z - p), t(`Only the first ${PAGE_VALUES} values of a page have fields of their own.`, `Bir sayfanın yalnızca ilk ${PAGE_VALUES} değeri ayrı alanlara bölünür.`));
    return;
  }
  if (RLE_DICT.includes(enc)) {
    const bits = b[p]!;
    B.add(p, 1, 'hdr', t('Bit width of the indexes', 'Dizin numaralarının bit genişliği'), bits, t('Bits each number into the dictionary takes; 32 at most.', 'Sözlüğe giden her numaranın kapladığı bit; en fazla 32.'));
    if (bits > 32) {
      B.bad('error');
      if (z > p + 1) B.add(p + 1, z - p - 1, 'dat', t('Dictionary indexes', 'Sözlük numaraları'), by(z - p - 1));
    } else if (z > p + 1) {
      const v = hybrid(b, p + 1, z, bits, Math.min(LIST_SHOWN, Math.max(count, 0)));
      const names = v.map((i) => dict[i]);
      B.add(p + 1, z - p - 1, 'dat', t('Dictionary indexes', 'Sözlük numaraları'), some(v, count) + (v.length && names.every((x) => x !== undefined) ? ' → ' + some(names as string[], count) : ''), t('Each value is the number of an entry of the dictionary page, stored as runs of equal numbers and packed bits.', 'Her değer, sözlük sayfasındaki bir kaydın numarasıdır; eşit numaraların tekrarları ve paketli bitler hâlinde saklanır.'));
      if (v.some((i) => i >= entries)) B.bad('error');
    }
    return;
  }
  // for whole numbers only; a damaged schema can give the column another type
  if (enc === 5 && (leaf.type === 1 || leaf.type === 2)) {
    const v: Int[] = [];
    let q = p;
    for (let i = 0; i < 4; i++) {
      const x = uvarint(b, q, z);
      if (!x) break;
      [v[i], q] = [x[0], x[1]];
    }
    if (v.length === 4) {
      const first = BigInt(signed(v[3]!));
      const x = new Uint8Array(w!);
      const d = new DataView(x.buffer);
      if (x.length === 4) d.setInt32(0, Number(BigInt.asIntN(32, first)), true); else d.setBigInt64(0, first, true);
      B.add(p, q - p, 'hdr', t('Delta header', 'Fark başlığı'), t(`blocks of ${v[0]}, ${v[1]} miniblocks each · ${v[2]} values · first ${show(t, leaf, x)}`, `${v[0]} değerlik bloklar, her birinde ${v[1]} küçük blok · ${v[2]} değer · ilki ${show(t, leaf, x)}`), t('Four variable-length numbers: values per block, miniblocks per block, number of values and the first value itself.', 'Değişken uzunluklu dört sayı: blok başına değer, blok başına küçük blok, değer sayısı ve ilk değerin kendisi.'));
      p = q;
    }
    if (p < z) B.add(p, z - p, 'dat', t('Packed differences', 'Paketli farklar'), by(z - p), t('Per block the smallest difference, the bit width of each miniblock, and the differences above the smallest one.', 'Her blok için en küçük fark, küçük blokların bit genişlikleri ve en küçüğün üstünde kalan farklar.'));
    return;
  }
  if (enc === 9 && w && (z - p) % w === 0) {
    const n = (z - p) / w;
    const v = Array.from({ length: Math.min(n, LIST_SHOWN) }, (_, i) => show(t, leaf, Uint8Array.from({ length: w }, (_, k) => b[p + i + k * n]!)));
    B.add(p, z - p, 'dat', t('Split values', 'Bölünmüş değerler'), some(v, n), t('All first bytes of the values, then all second bytes, and so on. Compression works better on such streams.', 'Değerlerin önce bütün ilk byte’ları, sonra bütün ikinci byte’ları… Sıkıştırma böyle akışlarda daha iyi çalışır.'));
    return;
  }
  if (enc === 3 && leaf.type === 0 && z - p >= 4) {
    const n = r.u32(p);
    B.add(p, 4, 'len', t('Length of the runs', 'Tekrarların uzunluğu'), by(n));
    if (n > z - p - 4) B.bad('error');
    const v = hybrid(b, p + 4, z, 1, Math.min(LIST_SHOWN, Math.max(count, 0)));
    if (z > p + 4) B.add(p + 4, z - p - 4, 'dat', t('Values', 'Değerler'), some(v.map((x) => String(!!x)), v.length), t('Booleans as runs of equal values and packed bits.', 'Eşit değerlerin tekrarları ve paketli bitler hâlinde mantıksal değerler.'));
    return;
  }
  B.add(p, z - p, 'dat', t('Encoded values', 'Kodlanmış değerler'), `${ENUM.Encoding![enc] ?? '?'} · ${by(z - p)}`, enc === 6 || enc === 7 ? t('Lengths as packed differences, then the text of all values. DELTA_BYTE_ARRAY also leaves out the start a value shares with the one before.', 'Paketli farklar hâlinde uzunluklar, ardından bütün değerlerin metni. DELTA_BYTE_ARRAY, bir değerin öncekiyle ortak olan başını da yazmaz.') : '');
}

/** An encrypted module: length, nonce, ciphertext and, except for pages in CTR mode, a tag. Its end, or 0 when none stands there. */
function sealed(c: Ctx, p: number, z: number, name: string, tag = 16) {
  const { r, B, t } = c;
  const n = p + 4 <= z ? r.u32(p) : 0;
  if (n < 12 + tag || n > z - p - 4) return 0;
  B.add(p, 4, 'len', name + t(' · length', ' · uzunluk'), by(n), t('Bytes that follow: nonce, ciphertext and tag.', 'Ardından gelen byte sayısı: nonce, şifreli metin ve etiket.'));
  B.add(p + 4, 12, 'hdr', name + ' · nonce', hex(c.b.subarray(p + 4, p + 16)), t('A number used once with this key. It is not secret.', 'Bu anahtarla bir kez kullanılan sayı. Gizli değildir.'));
  B.add(p + 16, n - 12 - tag, 'dat', name, `AES · ${by(n - 12 - tag)}`, t('Encrypted; it cannot be read without the key.', 'Şifreli; anahtar olmadan okunamaz.'));
  if (tag) B.add(p + 4 + n - tag, tag, 'chk', name + t(' · tag', ' · etiket'), hex(c.b.subarray(p + 4 + n - tag, p + 4 + n)), t('GCM authentication tag: with the key a reader can tell whether the module was changed. This site has no key, so it is not checked.', 'GCM doğrulama etiketi: anahtarı olan okuyucu modülün değiştirilip değiştirilmediğini anlar. Bu sitede anahtar olmadığından denetlenmez.'));
  return p + 4 + n;
}

export function parquet(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const L = b.length;
  const c: Ctx = { b, r, B, t, about: about(t), left: { ...SHOWN, PageHeader: MAX_PAGES, Value: MAX_VALUES, ColumnIndex: 1500, OffsetIndex: 1500 }, kept: 0 };
  const dark = at(b, 0, 'PARE');
  B.group(t('Start of the file', 'Dosyanın başı'));
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), r.str(0, 4).replace(/[^ -~]/g, '·'), dark ? t('The file has an encrypted footer; one with a readable footer starts with PAR1.', 'Dosyanın alt bilgisi şifreli; okunabilir olsaydı PAR1 ile başlardı.') : t('Every Parquet file starts and ends with these 4 bytes.', 'Her Parquet dosyası bu 4 byte ile başlar ve biter.'));
  if (!dark && !at(b, 0, 'PAR1')) B.bad('error');
  B.step(0, 4, dark ? t('Check the first 4 bytes: PARE, a Parquet file whose footer is encrypted.', 'İlk 4 byte’a bak: PARE, yani alt bilgisi şifreli bir Parquet dosyası.') : t('Check the first 4 bytes: PAR1. They hold nothing else, so go to the end of the file.', 'İlk 4 byte’a bak: PAR1. Başka bir şey söylemezler; dosyanın sonuna git.'));

  const tail = findTail(b, r);
  if (tail < 0) {
    B.step(Math.max(0, L - 8), 8, t('Read the last 8 bytes: they do not end with PAR1, so the footer is missing. Readers give up here. The pages can still be walked from the start, but nothing names their columns.', 'Son 8 byte’ı oku: PAR1 ile bitmiyorlar, yani alt bilgi eksik. Okuyucular burada vazgeçer. Sayfalar baştan başlayarak yine de gezilebilir, ama sütunlarının adını hiçbir şey söylemez.'));
    B.short(L);
    recover(c, 4, L, dark, true);
    return;
  }
  const len = r.u32(tail - 4);
  const room = tail - 8;
  B.group(t('End of the file', 'Dosyanın sonu'));
  B.add(tail - 4, 4, 'len', t('Footer length', 'Alt bilgi uzunluğu'), by(len), t('Bytes of metadata in front of this number. A reader looks here first.', 'Bu sayının önündeki üst veri byte’ları. Okuyucu önce buraya bakar.'));
  if (len > room || !len) B.bad('error');
  B.add(tail, 4, 'sig', t('Closing magic', 'Kapanış imzası'), r.str(tail, 4), t('Same 4 bytes as at the start. A file without them was not written to its end.', 'Baştakiyle aynı 4 byte. Bunlar yoksa dosya sonuna kadar yazılmamıştır.'));
  if (!at(b, tail, dark ? 'PARE' : 'PAR1')) B.bad('error');
  if (tail + 4 < L) {
    B.group(t('After the file', 'Dosyadan sonra'));
    B.add(tail + 4, L - tail - 4, 'dat', t('Trailing data', 'Sondaki veri'), by(L - tail - 4), t('Bytes after the closing magic. Readers look for it in the last 4 bytes, so they refuse this file.', 'Kapanış imzasından sonraki byte’lar. Okuyucular imzayı son 4 byte’ta aradığı için bu dosyayı reddeder.'));
    B.bad('error');
    B.trailing();
  }
  if (len > room || !len) {
    B.step(tail - 4, 8, t(`Read the last 8 bytes: a footer of ${size(t, len)}, but only ${size(t, room)} are in front of it. Without the footer nothing says where a column is.`, `Son 8 byte’ı oku: alt bilgi ${size(t, len)}, ama önünde yalnızca ${size(t, room)} var. Alt bilgi olmadan sütunların yerini hiçbir şey söylemez.`));
    recover(c, 4, tail - 4, dark, false);
    return;
  }
  const F = tail - 4 - len;
  B.step(tail - 4, 8, t(`Read the last 8 bytes: the footer has ${size(t, len)} and starts at ${hx(F)}.`, `Son 8 byte’ı oku: alt bilgi ${size(t, len)} ve ${hx(F)} konumunda başlıyor.`));
  if (at(b, tail, 'PARE')) return secret(c, F, tail - 4);
  open(c, F, tail - 4);
}

/** Offset of the closing magic: the last 4 bytes, else the last place in front of other bytes that has a readable footer; -1 when there is none. */
function findTail(b: Uint8Array, r: Reader) {
  const L = b.length;
  if (L >= 12 && (at(b, L - 4, 'PAR1') || at(b, L - 4, 'PARE'))) return L - 4;
  const c = { b, r, left: {}, kept: 0 } as unknown as Ctx;
  for (let o = L - 5, tries = 0; o >= 12 && tries < 8; o--) {
    if (b[o] !== 0x50 || !(at(b, o, 'PAR1') || at(b, o, 'PARE'))) continue;
    tries++;
    const n = r.u32(o - 4);
    if (n && n <= o - 8 && read(c, at(b, o, 'PAR1') ? 'FileMetaData' : 'FileCryptoMetaData', o - 4 - n, o - 4).ok) return o;
  }
  return -1;
}

/** Pages one after another from p, for a file without a usable footer. */
function recover(c: Ctx, p: number, z: number, dark: boolean, cut: boolean) {
  const { B, t } = c;
  if (!dark) {
    for (let i = 1; p < z && c.left.PageHeader! > 0; i++) {
      const pg = page(c, p, z, cut, (kind) => t(`Page ${i} · ${kind}`, `Sayfa ${i} · ${kind}`));
      if (!pg) break;
      if (i === 1) B.step(p, pg.o - p, t('Without a footer, try a page header right after the first 4 bytes: it gives the size of the page, and the next header follows.', 'Alt bilgi yoksa ilk 4 byte’ın hemen ardında bir sayfa başlığı dene: sayfanın boyutunu verir, sonraki başlık da onun ardından gelir.'));
      p = pg.end;
    }
  }
  if (p >= z) return;
  B.group(t('Data without a footer', 'Alt bilgisi olmayan veri'));
  B.add(p, z - p, 'dat', dark ? t('Encrypted data', 'Şifreli veri') : t('Data that cannot be placed', 'Yeri belirlenemeyen veri'), by(z - p), t('Pages, indexes or a part of the footer. Only a whole footer tells which.', 'Sayfalar, dizinler ya da alt bilginin bir parçası. Hangisi olduğunu yalnızca eksiksiz bir alt bilgi söyler.'));
  if (!cut) B.bad('warn');
}

/** A footer that is encrypted: only how it was encrypted can be read. */
function secret(c: Ctx, F: number, z: number) {
  const { b, B, t } = c;
  B.group(t('Encryption metadata', 'Şifreleme üst verisi'));
  const m = read(c, 'FileCryptoMetaData', F, z, {});
  B.step(F, m.end - F, t('Decode the one readable part of the footer: the cipher and a hint that says which key to use. The schema is encrypted.', 'Alt bilginin okunabilen tek kısmını çöz: şifreleme yöntemi ve hangi anahtarın kullanılacağını söyleyen ipucu. Şema şifrelidir.'));
  B.group(t('Encrypted footer', 'Şifreli alt bilgi'));
  const e = m.ok ? sealed(c, m.end, z, t('Footer', 'Alt bilgi')) : 0;
  if ((e || m.end) < z) {
    B.add(e || m.end, z - (e || m.end), 'dat', t('Unreadable part of the footer', 'Alt bilginin okunamayan kısmı'), by(z - (e || m.end)));
    B.bad('error');
  }
  // when every column is encrypted, the file is a chain of modules up to the footer
  const ctr = union(rec(m.v.encryption_algorithm)) === 'AES_GCM_CTR_V1';
  const ends: number[] = [4];
  while (ends.at(-1)! < F && ends.length < 200_000) {
    const p = ends.at(-1)!;
    const n = p + 4 <= F ? c.r.u32(p) : 0;
    if (n < 12 || n > F - p - 4) break;
    ends.push(p + 4 + n);
  }
  const chain = ends.at(-1) === F;
  let p = 4;
  for (let i = 1; chain && i < ends.length && i <= MAX_PAGES; i++) {
    B.group(t(`Encrypted module ${i}`, `Şifreli modül ${i}`));
    p = sealed(c, p, F, t('Module', 'Modül'), ctr ? 0 : 16);
    if (!p) { p = ends[i - 1]!; break; }
  }
  if (p < F) {
    B.group(t('Column data', 'Sütun verisi'));
    B.add(p, F - p, 'dat', t('Column data', 'Sütun verisi'), by(F - p), t('Where each column starts is written in the encrypted footer.', 'Her sütunun nerede başladığı şifreli alt bilgide yazılıdır.'));
  }
  if (b.length > 8) B.step(4, Math.max(1, F - 4), t('Without the key, go no further: the pages in front of the footer are encrypted, or cannot be told apart.', 'Anahtar yoksa burada dur: alt bilginin önündeki sayfalar şifrelidir ya da birbirinden ayrılamaz.'));
}

interface Chunk { i: number; rg: number; leaf?: Leaf; v: Rec['v']; m?: Rec['v'] }
interface Region { o: number; n: number; kind: 'pages' | 'copy' | 'bloom' | 'ColumnIndex' | 'OffsetIndex'; ch: Chunk }

/** A footer in clear text at F: the body is read from what it says, then the footer itself. */
function open(c: Ctx, F: number, z: number) {
  const { b, B, t } = c;
  const meta = read(c, 'FileMetaData', F, z);
  const schema = recs(meta.v.schema);
  const { leaves, whole } = leavesOf(schema);
  const groups = recs(meta.v.row_groups);
  const chunks: Chunk[] = [];
  const starts: number[] = [];
  groups.forEach((g, rg) => (starts.push(chunks.length), recs(g.v.columns).forEach((x, k) => chunks.push({ i: chunks.length, rg, leaf: leaves[k], v: x.v, m: rec(x.v.meta_data)?.v }))));
  const faults = new Map<string, Fault>();
  const lost = (list(meta.v.row_groups)?.count ?? 0) > groups.length || groups.some((g) => (list(g.v.columns)?.count ?? 0) > recs(g.v.columns).length);

  // where the footer says there is something
  const regions: Region[] = [];
  let hidden = false;
  let outside = false;
  for (const ch of chunks) {
    if (ch.v.file_path) { outside = true; continue; }
    const want = (name: string, o: number | undefined, n: number, kind: Region['kind']) => {
      if (o === undefined) return;
      if (o >= 4 && o < F) regions.push({ o, n, kind, ch });
      else faults.set(`${ch.i}.${name}`, { how: o >= b.length ? true : 'error', say: t('not in front of the footer', 'alt bilginin önünde değil') });
    };
    if (!ch.m) hidden = true;
    else {
      const dict = num(ch.m.dictionary_page_offset);
      const data = num(ch.m.data_page_offset);
      const n = Math.max(0, num(ch.m.total_compressed_size) ?? 0);
      // some writers store 0 for "no dictionary", and Arrow stores 0 for "no data page" in a file without rows
      const useDict = !!dict && data !== undefined && (dict < data || (!data && !num(ch.m.num_values)));
      const o = useDict ? dict : data;
      if (n || num(ch.m.num_values)) want(useDict ? 'dictionary_page_offset' : 'data_page_offset', o, n, 'pages');
      // old writers repeat the column metadata right behind the pages
      const copy = num(ch.v.file_offset);
      if (copy && o && copy >= o + n && copy < F) regions.push({ o: copy, n: 0, kind: 'copy', ch });
      want('bloom_filter_offset', num(ch.m.bloom_filter_offset), num(ch.m.bloom_filter_length) ?? 0, 'bloom');
    }
    want('column_index_offset', num(ch.v.column_index_offset), num(ch.v.column_index_length) ?? 0, 'ColumnIndex');
    want('offset_index_offset', num(ch.v.offset_index_offset), num(ch.v.offset_index_length) ?? 0, 'OffsetIndex');
  }
  regions.sort((x, y) => x.o - y.o || +(x.kind === 'copy') - +(y.kind === 'copy'));

  let p = 4;
  const hole = (to: number) => {
    if (to <= p) return;
    const blank = b.subarray(p, to).every((x) => !x);
    B.group(t('Between the structures', 'Yapıların arası'));
    B.add(p, to - p, 'dat', blank ? t('Padding', 'Dolgu') : hidden ? t('Encrypted column', 'Şifreli sütun') : t('Bytes nothing points to', 'Hiçbir şeyin göstermediği byte’lar'), by(to - p), blank ? t('Zero bytes that align the next part.', 'Sonraki kısmı hizalayan sıfır byte’lar.') : hidden ? t('The metadata of a column with its own key is encrypted too, so only its place is known.', 'Kendi anahtarı olan bir sütunun üst verisi de şifrelidir; bu yüzden yalnızca yeri bilinir.') : t('No column, index or filter of the footer covers these bytes.', 'Alt bilgideki hiçbir sütun, dizin ya da filtre bu byte’ları kapsamıyor.'));
    if (!blank && !hidden && !lost && !outside && meta.ok) B.bad('warn');
  };
  const names: Record<Region['kind'], string> = { pages: '', copy: 'file_offset', bloom: 'bloom_filter_offset', ColumnIndex: 'column_index_offset', OffsetIndex: 'offset_index_offset' };
  const ctr = union(rec(meta.v.encryption_algorithm)) === 'AES_GCM_CTR_V1';
  const first: [number, number, string][] = [];
  /** Length of each page shown, by its offset. */
  const sizes = new Map<number, number>();
  // where the next part starts, for each region: nothing is read past it, so that no byte is read by many regions
  const nexts: number[] = [];
  for (let k = regions.length - 1; k >= 0; k--) nexts[k] = k + 1 < regions.length ? (regions[k + 1]!.o > regions[k]!.o ? regions[k + 1]!.o : nexts[k + 1]!) : F;
  let last = -1;
  regions.forEach((x, k) => {
    const { ch } = x;
    const col = ch.leaf?.path || t('unnamed column', 'adsız sütun');
    const key = `${ch.i}.${names[x.kind] || 'data_page_offset'}`;
    if (x.o < p || x.o === last) {
      if (x.kind !== 'copy') faults.set(key, { how: 'error', say: t('inside another part of the file', 'dosyanın başka bir kısmının içinde') });
      return;
    }
    last = x.o;
    const next = nexts[k]!;
    if (x.kind === 'copy') {
      // Arrow wrote the whole column chunk there, others only its metadata
      const as = ['ColumnChunk', 'ColumnMetaData'].find((s) => read(c, s, x.o, next).ok);
      if (!as || c.left.ColumnIndex! <= 0) return;
      hole(x.o);
      c.left.ColumnIndex!--;
      B.group(t(`Copy of the column metadata · ${col}`, `Sütun üst verisinin kopyası · ${col}`));
      p = read(c, as, x.o, next, { leaf: ch.leaf }).end;
      return;
    }
    hole(x.o);
    p = x.o;
    const where = t(`Row group ${ch.rg + 1} · ${col}`, `Satır grubu ${ch.rg + 1} · ${col}`);
    const to = Math.min(x.o + x.n, next);
    const broken = (what: string) => {
      if (to <= p) return;
      B.group(where);
      B.add(p, to - p, 'dat', what, by(to - p), t('The bytes do not follow the Thrift structure that should stand here.', 'Byte’lar burada bulunması gereken Thrift yapısına uymuyor.'));
      B.bad('error');
      p = to;
    };
    if (ch.v.crypto_metadata) {
      const label = x.kind === 'pages' ? [t('Page header', 'Sayfa başlığı'), t('Page', 'Sayfa')] : [x.kind === 'bloom' ? t('Bloom filter', 'Bloom filtresi') : x.kind];
      B.group(where + t(' · encrypted', ' · şifreli'));
      for (let i = 0; p < to && c.left.PageHeader! > 0; i++) {
        c.left.PageHeader!--;
        const e = sealed(c, p, to, label[i % label.length]!, ctr && x.kind === 'pages' && i % 2 ? 0 : 16);
        if (!e) return broken(t('Unreadable encrypted data', 'Okunamayan şifreli veri'));
        p = e;
      }
      if (p < to) B.add(p, to - p, 'dat', t('More encrypted pages', 'Diğer şifreli sayfalar'), by(to - p));
      p = Math.max(p, to);
      return;
    }
    if (x.kind === 'bloom') {
      const m = read(c, 'BloomFilterHeader', p, next);
      const bits = num(m.v.numBytes) ?? -1;
      if (!m.ok || bits < 0) return x.n ? broken(t('Unreadable Bloom filter', 'Okunamayan Bloom filtresi')) : void faults.set(key, { how: 'error', say: t('no Bloom filter there', 'orada Bloom filtresi yok') });
      B.group(where + t(' · Bloom filter', ' · Bloom filtresi'));
      const end = Math.min(m.end + bits, next);
      read(c, 'BloomFilterHeader', p, next, { check: (_, name) => (name === 'numBytes' && m.end + bits > next ? { how: 'error', say: t('more than there is room for', 'yere sığmıyor') } : undefined) });
      if (end > m.end) B.add(m.end, end - m.end, 'dat', t('Bitset', 'Bit kümesi'), by(end - m.end), t('Blocks of 32 bytes. A value whose bits are not all set is certainly not in this column chunk; one whose bits are set may be.', '32 byte’lık bloklar. Bitlerinin hepsi 1 olmayan bir değer bu sütun parçasında kesinlikle yoktur; hepsi 1 ise olabilir.'));
      p = end;
      return;
    }
    if (x.kind !== 'pages') {
      const m = read(c, x.kind, p, next);
      if (!m.ok) return x.n ? broken(t(`Unreadable ${x.kind}`, `Okunamayan ${x.kind}`)) : void faults.set(key, { how: 'error', say: ENUM_ERR(t) });
      B.group(where + (x.kind === 'ColumnIndex' ? t(' · column index', ' · sütun dizini') : t(' · offset index', ' · ofset dizini')));
      if (c.left[x.kind]!-- > 0) {
        read(c, x.kind, p, next, { leaf: ch.leaf, check: (type, name, v) => {
          if (name === 'max_values' && ch.leaf) return crossed(t, ch.leaf, list(m.v.min_values)!.items, list(v)!.items);
          const at = rec(v)?.v;
          if (!at || type !== 'OffsetIndex') return undefined;
          const n = sizes.get(num(at.offset) ?? -1);
          return n === undefined ? (c.left.PageHeader! > 0 && !ch.v.crypto_metadata ? { how: 'error', say: t('no page starts there', 'orada bir sayfa başlamıyor') } : undefined) : n !== at.compressed_page_size ? { how: 'error', say: t(`the page has ${by(n)}`, `sayfa ${by(n)}`) } : undefined;
        } });
      } else B.add(p, m.end - p, 'dat', x.kind, by(m.end - p), t('Only the first indexes of a file are shown field by field.', 'Bir dosyanın yalnızca ilk dizinleri alan alan gösterilir.'));
      if (x.n && m.end !== x.o + x.n) faults.set(`${ch.i}.${x.kind === 'ColumnIndex' ? 'column_index_length' : 'offset_index_length'}`, { how: 'warn', say: t(`the index has ${by(m.end - x.o)}`, `dizin ${by(m.end - x.o)}`) });
      p = m.end;
      return;
    }
    // the pages of a column chunk
    const total = num(ch.m!.num_values) ?? 0;
    const column: Column | undefined = ch.leaf && { leaf: ch.leaf, codec: num(ch.m!.codec) ?? -1 };
    let seen = 0;
    let done = true;
    for (let i = 1; p < next && (p < to || seen < total); ) {
      if (c.left.PageHeader! <= 0) {
        done = false;
        if (to > p) {
          B.group(where);
          B.add(p, to - p, 'dat', i > 1 ? t('More pages', 'Diğer sayfalar') : t('Pages', 'Sayfalar'), by(to - p), t(`Only the first ${MAX_PAGES} pages of a file are shown one by one; these were not checked.`, `Bir dosyanın yalnızca ilk ${MAX_PAGES} sayfası tek tek gösterilir; bunlar denetlenmedi.`));
          p = to;
        }
        break;
      }
      const pg = page(c, p, next, false, (kind) => `${where} · ${kind}` + (kind === t('data page', 'veri sayfası') ? ' ' + i : ''), column);
      if (!pg) {
        done = false;
        if (to <= p) faults.set(`${ch.i}.num_values`, { how: 'error', say: t(`the pages hold ${seen}`, `sayfalarda ${seen} değer var`) });
        broken(t('Unreadable pages', 'Okunamayan sayfalar'));
        break;
      }
      if (!first.length) {
        first.push([pg.p, pg.o - pg.p, t(`Jump to ${hx(x.o)}, the first page of ${col}, and decode its header: what kind of page it is, how many values it has and how long it is.`, `${col} sütununun ilk sayfasına, ${hx(x.o)} konumuna git ve başlığını çöz: sayfanın türü, kaç değer taşıdığı ve uzunluğu.`)], [pg.o, Math.max(1, pg.end - pg.o), t('Check the page against its CRC-32 if it has one, decompress it, and read the values.', 'Varsa CRC-32 değerini denetle, sayfayı aç ve değerleri oku.')]);
      }
      sizes.set(pg.p, pg.end - pg.p);
      if (i === 1 && (pg.type === DATA || pg.type === V2) && pg.p !== num(ch.m!.data_page_offset)) faults.set(`${ch.i}.data_page_offset`, { how: 'warn', say: t(`the first data page is at ${pg.p}`, `ilk veri sayfası ${pg.p} konumunda`) });
      if (pg.type === DATA || pg.type === V2) { seen += Math.max(0, pg.count); i++; }
      p = pg.end;
    }
    if (done && seen !== total) faults.set(`${ch.i}.num_values`, { how: 'error', say: t(`the pages hold ${seen}`, `sayfalarda ${seen} değer var`) });
    if (done && p !== x.o + x.n) faults.set(`${ch.i}.total_compressed_size`, { how: 'warn', say: t(`the pages take ${by(p - x.o)}`, `sayfalar ${by(p - x.o)} tutuyor`) });
  });
  hole(F);

  // the footer, field by field
  const main = t('File metadata', 'Dosya üst verisi');
  const rows = groups.reduce((n, g) => n + (num(g.v.num_rows) ?? 0), 0);
  let ci = -1;
  let ri = -1;
  const spot: Record<string, [number, number]> = {};
  const out: Out = {
    enter(type, i, o) {
      if (!i) spot[type] ??= [o, o];
      if (type === 'SchemaElement') B.group(t('Schema · ', 'Şema · ') + (text(schema[i]?.v.name) || i));
      else if (type === 'RowGroup') {
        B.group(t('Row group ', 'Satır grubu ') + (++ri + 1));
        // not a running count: chunks past the cap are one field and never come by here
        ci = (starts[ri] ?? chunks.length) - 1;
      } else if (type === 'ColumnChunk') {
        ci++;
        const ch = chunks[ci];
        out.leaf = ch?.leaf;
        B.group(t(`Column chunk · row group ${ri + 1} · `, `Sütun parçası · satır grubu ${ri + 1} · `) + (ch?.leaf?.path || i + 1));
      } else if (type === 'KeyValue' && !out.leaf) B.group(t('Key-value metadata', 'Anahtar-değer üst verisi'));
    },
    leave(type, o) {
      if (spot[type] && spot[type][1] === spot[type][0]) spot[type][1] = o;
      if (type === 'ColumnChunk') { out.leaf = undefined; B.group(t('Row group ', 'Satır grubu ') + (ri + 1)); }
      else if (type === 'SchemaElement' || type === 'RowGroup' || (type === 'KeyValue' && !out.leaf)) B.group(main);
    },
    check(type, name, v) {
      if (type === 'FileMetaData') {
        if (name === 'version' && v !== 1 && v !== 2) return { how: 'warn', say: ENUM_ERR(t) };
        if (name === 'num_rows' && !lost && meta.v.row_groups && num(v) !== rows) return { how: 'error', say: t(`the row groups hold ${rows}`, `satır gruplarında ${rows} satır var`) };
        if (name === 'schema' && !whole) return { how: 'error', say: t('the numbers of children do not add up', 'alt öğe sayıları tutmuyor') };
      }
      if (type === 'RowGroup' && name === 'columns' && list(v)!.count !== leaves.length) return { how: 'error', say: t(`the schema has ${leaves.length} columns`, `şemada ${leaves.length} sütun var`) };
      if (type === 'ColumnMetaData' && name === 'type' && out.leaf && v !== out.leaf.type) return { how: 'error', say: t('not the type in the schema', 'şemadaki tür değil') };
      if (name === 'path_in_schema' && out.leaf && (v as List).items.length < 9 && (v as List).items.map(text).join('.') !== out.leaf.path) return { how: 'warn', say: t('not the name in the schema', 'şemadaki ad değil') };
      if (type === 'Statistics' && /^min/.test(name) && out.leaf) {
        const x = rec(chunks[ci]?.m?.statistics)?.v;
        return x && crossed(t, out.leaf, [v], [x[name.replace('min', 'max')]]);
      }
      return /^Column(Chunk|MetaData)$/.test(type) ? faults.get(`${ci}.${name}`) : undefined;
    },
  };
  B.group(main);
  const m = read(c, 'FileMetaData', F, z, out);
  if (!m.ok) {
    B.group(main);
    // when the metadata runs to the end of the footer without a stop, the fault stays on its last field
    if (m.end < z) B.add(m.end, z - m.end, 'dat', t('Unreadable part of the footer', 'Alt bilginin okunamayan kısmı'), by(z - m.end), t('From here on the bytes do not follow the Thrift structure. Readers refuse such a file.', 'Byte’lar buradan sonra Thrift yapısına uymuyor. Okuyucular böyle bir dosyayı reddeder.'));
    B.bad('error');
  } else if (m.v.encryption_algorithm && z - m.end === 28) {
    B.group(t('Footer signature', 'Alt bilgi imzası'));
    B.add(m.end, 12, 'hdr', 'Nonce', hex(b.subarray(m.end, m.end + 12)), t('A number used once with the signing key.', 'İmza anahtarıyla bir kez kullanılan sayı.'));
    B.add(m.end + 12, 16, 'chk', t('Tag', 'Etiket'), hex(b.subarray(m.end + 12, z)), t('AES-GCM tag over the footer: shows with the key whether the footer was changed. This site has no key, so it is not checked.', 'Alt bilginin AES-GCM etiketi: anahtarla, alt bilginin değiştirilip değiştirilmediğini gösterir. Bu sitede anahtar olmadığından denetlenmez.'));
  } else if (m.end < z) {
    B.add(m.end, z - m.end, 'dat', t('Rest of the footer', 'Alt bilginin kalanı'), by(z - m.end), t('The metadata ends before the footer length says.', 'Üst veri, alt bilgi uzunluğunun söylediğinden önce bitiyor.'));
    B.bad('warn');
  }
  if (lost && meta.ok) B.partial(t(`Only the first ${chunks.length.toLocaleString('en')} column chunks were looked up.`, `Yalnızca ilk ${chunks.length.toLocaleString('tr')} sütun parçasının yerine bakıldı.`));
  tour(c, F, z, meta, leaves, chunks, spot);
  for (const x of first) B.step(...x);
}

function tour(c: Ctx, F: number, z: number, meta: Rec, leaves: Leaf[], chunks: Chunk[], spot: Record<string, [number, number]>) {
  const { B, t } = c;
  const n = { rows: num(meta.v.num_rows) ?? 0, groups: list(meta.v.row_groups)?.count ?? 0 };
  B.step(F, z - F, t(`Decode the footer with the Thrift compact protocol: ${n.rows} row${n.rows === 1 ? '' : 's'}, ${leaves.length} column${leaves.length === 1 ? '' : 's'}, ${n.groups} row group${n.groups === 1 ? '' : 's'}.`, `Alt bilgiyi Thrift compact protokolüyle çöz: ${n.rows} satır, ${leaves.length} sütun, ${n.groups} satır grubu.`));
  const s = spot.SchemaElement;
  if (s) B.step(s[0], s[1] - s[0], t(`Build the columns from the schema: ${leaves.slice(0, 6).map((l) => l.path).join(', ')}${leaves.length > 6 ? ', …' : ''}.`, `Şemadan sütunları kur: ${leaves.slice(0, 6).map((l) => l.path).join(', ')}${leaves.length > 6 ? ', …' : ''}.`));
  const ch = chunks[0];
  const k = spot.ColumnChunk;
  if (!k || !ch?.m || !ch.leaf) return;
  const [o, len, codec] = [num(ch.m.data_page_offset) ?? 0, num(ch.m.total_compressed_size) ?? 0, ENUM.CompressionCodec![num(ch.m.codec) ?? -1] ?? '?'];
  B.step(k[0], k[1] - k[0], t(`Take from the column chunks of the first row group what the query needs. ${ch.leaf.path} has its data page at ${hx(o)}, ${size(t, len)} in all, codec ${codec}. The smallest and largest value tell whether to read it at all.`, `İlk satır grubunun sütun parçalarından sorgunun ihtiyaç duyduklarını al. ${ch.leaf.path} sütununun veri sayfası ${hx(o)} konumunda, toplamı ${size(t, len)}, sıkıştırması ${codec}. En küçük ve en büyük değer, okumaya gerek olup olmadığını söyler.`));
}

/** What the fields mean, by `Structure.field` or by field alone. */
const about = (t: T): Record<string, string> => ({
  'FileMetaData.version': t('1 or 2. Which one says little about the features used, and readers accept both.', '1 ya da 2. Hangisi olduğu, kullanılan özellikler hakkında pek bir şey söylemez; okuyucular ikisini de kabul eder.'),
  'FileMetaData.schema': t('The columns as a tree, flattened: each group is followed by its children. The first element is the root.', 'Ağaç hâlindeki sütunlar, düz bir liste olarak: her grubun ardından alt öğeleri gelir. İlk öğe köktür.'),
  'FileMetaData.num_rows': t('Rows in the whole file.', 'Dosyanın tamamındaki satır sayısı.'),
  'FileMetaData.row_groups': t('Horizontal slices of the table. Each one has one chunk per column.', 'Tablonun yatay dilimleri. Her birinde sütun başına bir parça bulunur.'),
  'FileMetaData.key_value_metadata': t('Free notes of the writer, such as the Arrow or pandas schema.', 'Yazan programın serbest notları; örneğin Arrow ya da pandas şeması.'),
  'FileMetaData.created_by': t('Program and version that wrote the file.', 'Dosyayı yazan program ve sürümü.'),
  'FileMetaData.column_orders': t('For each column, how its smallest and largest values were compared. Without this list the limits have no defined meaning.', 'Her sütunun en küçük ve en büyük değerlerinin nasıl karşılaştırıldığı. Bu liste olmadan sınırların belirli bir anlamı yoktur.'),
  encryption_algorithm: t('Cipher of the file and the part of the authenticated data that is stored with it.', 'Dosyanın şifreleme yöntemi ve onunla birlikte saklanan doğrulama verisi.'),
  key_metadata: t('A hint for finding the key, not the key itself.', 'Anahtarı bulmaya yarayan ipucu; anahtarın kendisi değildir.'),
  footer_signing_key_metadata: t('A hint for finding the key the footer was signed with.', 'Alt bilginin imzalandığı anahtarı bulmaya yarayan ipucu.'),
  'SchemaElement.type': t('How the values are stored. A group has no type.', 'Değerlerin nasıl saklandığı. Grubun türü yoktur.'),
  'SchemaElement.type_length': t('Bytes per value of a FIXED_LEN_BYTE_ARRAY.', 'FIXED_LEN_BYTE_ARRAY türünde değer başına byte.'),
  'SchemaElement.repetition_type': t('REQUIRED: always there. OPTIONAL: may be null. REPEATED: any number of times, as in a list.', 'REQUIRED: hep var. OPTIONAL: null olabilir. REPEATED: listedeki gibi, istenen sayıda.'),
  'SchemaElement.name': t('Name of the column or group.', 'Sütunun ya da grubun adı.'),
  'SchemaElement.num_children': t('Elements right below this group.', 'Bu grubun hemen altındaki öğe sayısı.'),
  'SchemaElement.converted_type': t('The older way to say what the values mean, kept for old readers.', 'Değerlerin anlamını söylemenin eski yolu; eski okuyucular için tutulur.'),
  'SchemaElement.scale': t('Digits after the decimal point.', 'Virgülden sonraki basamak sayısı.'),
  'SchemaElement.precision': t('Digits in all.', 'Toplam basamak sayısı.'),
  'SchemaElement.field_id': t('Number of the column in the original schema, as table formats such as Iceberg use it.', 'Sütunun özgün şemadaki numarası; Iceberg gibi tablo biçimleri kullanır.'),
  'SchemaElement.logicalType': t('What the stored values mean: text, date, time, decimal number and so on.', 'Saklanan değerlerin anlamı: metin, tarih, saat, ondalık sayı ve benzeri.'),
  'RowGroup.columns': t('One column chunk per column, in the order of the schema.', 'Şemadaki sırayla sütun başına bir sütun parçası.'),
  'RowGroup.total_byte_size': t('Bytes of all columns before compression.', 'Bütün sütunların sıkıştırılmadan önceki boyutu.'),
  'RowGroup.num_rows': t('Rows in this row group.', 'Bu satır grubundaki satır sayısı.'),
  'RowGroup.total_compressed_size': t('Bytes of all columns as stored.', 'Bütün sütunların dosyadaki boyutu.'),
  'RowGroup.file_offset': t('Where the first page of the row group starts.', 'Satır grubunun ilk sayfasının başladığı yer.'),
  'RowGroup.ordinal': t('Number of the row group in the file, from 0.', 'Satır grubunun dosyadaki sırası; 0’dan başlar.'),
  'RowGroup.sorting_columns': t('Columns the rows are sorted by.', 'Satırların sıralandığı sütunlar.'),
  'ColumnChunk.file_path': t('The data is in another file. Used in _metadata files that collect the footers of many files.', 'Veri başka bir dosyadadır. Birçok dosyanın alt bilgisini toplayan _metadata dosyalarında kullanılır.'),
  'ColumnChunk.file_offset': t('No longer used; new files store 0. Writers disagreed on what it points to.', 'Artık kullanılmaz; yeni dosyalar 0 yazar. Yazan programlar neyi göstereceği konusunda anlaşamamıştı.'),
  'ColumnChunk.crypto_metadata': t('The column is encrypted, with the key of the footer or with one of its own.', 'Sütun şifrelidir; alt bilginin anahtarıyla ya da kendi anahtarıyla.'),
  'ColumnChunk.encrypted_column_metadata': t('The metadata of this column, encrypted with the key of the column.', 'Bu sütunun üst verisi; sütunun anahtarıyla şifrelenmiştir.'),
  offset_index_offset: t('Where the offset index of the column is: the place of every data page.', 'Sütunun ofset dizininin yeri: her veri sayfasının konumunu tutar.'),
  offset_index_length: t('Bytes of the offset index.', 'Ofset dizininin boyutu.'),
  column_index_offset: t('Where the column index is: the smallest and largest value of every data page.', 'Sütun dizininin yeri: her veri sayfasının en küçük ve en büyük değerini tutar.'),
  column_index_length: t('Bytes of the column index.', 'Sütun dizininin boyutu.'),
  'ColumnMetaData.type': t('Physical type, as in the schema.', 'Fiziksel tür; şemadakiyle aynı.'),
  encodings: t('Every encoding used in the chunk, for levels and for values.', 'Parçada düzeyler ve değerler için kullanılan bütün kodlamalar.'),
  path_in_schema: t('Names from the root of the schema down to this column.', 'Şemanın kökünden bu sütuna kadar inen adlar.'),
  codec: t('How the pages are compressed. Each column can have its own codec.', 'Sayfaların nasıl sıkıştırıldığı. Her sütunun kendi yöntemi olabilir.'),
  'ColumnMetaData.num_values': t('Values in the chunk, nulls included.', 'Parçadaki değer sayısı; null değerler dahil.'),
  total_uncompressed_size: t('Bytes of all pages with their headers, before compression.', 'Bütün sayfaların başlıklarıyla birlikte, sıkıştırılmadan önceki boyutu.'),
  'ColumnMetaData.total_compressed_size': t('Bytes of all pages with their headers, as stored.', 'Bütün sayfaların başlıklarıyla birlikte dosyadaki boyutu.'),
  data_page_offset: t('Where the first data page starts.', 'İlk veri sayfasının başladığı yer.'),
  dictionary_page_offset: t('Where the dictionary page starts; the chunk begins there.', 'Sözlük sayfasının başladığı yer; parça oradan başlar.'),
  encoding_stats: t('How many pages of each kind use which encoding.', 'Her türden kaç sayfanın hangi kodlamayı kullandığı.'),
  bloom_filter_offset: t('Where the Bloom filter is, which can rule out a value without reading the column.', 'Bir değerin olmadığını sütunu okumadan söyleyebilen Bloom filtresinin yeri.'),
  bloom_filter_length: t('Bytes of the Bloom filter with its header.', 'Bloom filtresinin başlığıyla birlikte boyutu.'),
  max: t('The old field for the largest value, compared as signed bytes or numbers.', 'En büyük değer için eski alan; işaretli karşılaştırmayla bulunur.'),
  min: t('The old field for the smallest value.', 'En küçük değer için eski alan.'),
  max_value: t('No value is larger than this. A reader skips the data when the query asks for more.', 'Hiçbir değer bundan büyük değildir. Sorgu daha büyüğünü istiyorsa okuyucu veriyi atlar.'),
  min_value: t('No value is smaller than this.', 'Hiçbir değer bundan küçük değildir.'),
  null_count: t('Values that are null.', 'Null olan değerlerin sayısı.'),
  distinct_count: t('Different values in the data.', 'Verideki farklı değerlerin sayısı.'),
  nan_count: t('Values that are NaN.', 'NaN olan değerlerin sayısı.'),
  is_max_value_exact: t('True when the largest value really occurs and was not shortened.', 'En büyük değer veride gerçekten varsa ve kısaltılmadıysa true.'),
  is_min_value_exact: t('True when the smallest value really occurs and was not shortened.', 'En küçük değer veride gerçekten varsa ve kısaltılmadıysa true.'),
  unencoded_byte_array_data_bytes: t('Bytes of the texts themselves, without lengths or encoding.', 'Metinlerin uzunluk ve kodlama hariç kendi boyutu.'),
  definition_level_histogram: t('How often each definition level occurs, from 0 up.', 'Her tanım düzeyinin kaç kez geçtiği, 0’dan başlayarak.'),
  repetition_level_histogram: t('How often each repetition level occurs, from 0 up.', 'Her tekrar düzeyinin kaç kez geçtiği, 0’dan başlayarak.'),
  'PageHeader.type': t('Data page (version 1 or 2) or dictionary page.', 'Veri sayfası (sürüm 1 ya da 2) ya da sözlük sayfası.'),
  uncompressed_page_size: t('Bytes of the page after decompression, without this header.', 'Sayfanın açıldıktan sonraki boyutu; bu başlık hariç.'),
  compressed_page_size: t('Bytes of the page in the file, without this header. The next page header follows them.', 'Sayfanın dosyadaki boyutu; bu başlık hariç. Sonraki sayfa başlığı bunların ardından gelir.'),
  crc: t('CRC-32 of the page as stored, without this header. This site computes it again and compares.', 'Sayfanın dosyadaki hâlinin CRC-32 değeri; bu başlık hariç. Bu site yeniden hesaplayıp karşılaştırır.'),
  'DataPageHeader.num_values': t('Values in the page, nulls included.', 'Sayfadaki değer sayısı; null değerler dahil.'),
  'DataPageHeaderV2.num_values': t('Values in the page, nulls included.', 'Sayfadaki değer sayısı; null değerler dahil.'),
  num_nulls: t('Values of the page that are null.', 'Sayfanın null olan değerleri.'),
  'DataPageHeaderV2.num_rows': t('Rows in the page. A row never continues in the next page.', 'Sayfadaki satır sayısı. Bir satır sonraki sayfada devam etmez.'),
  'DictionaryPageHeader.num_values': t('Entries in the dictionary.', 'Sözlükteki kayıt sayısı.'),
  encoding: t('How the values are written.', 'Değerlerin nasıl yazıldığı.'),
  definition_level_encoding: t('How the levels that mark nulls are written.', 'Null değerleri belirten düzeylerin nasıl yazıldığı.'),
  repetition_level_encoding: t('How the levels that mark the start of a row are written.', 'Satır başlarını belirten düzeylerin nasıl yazıldığı.'),
  is_sorted: t('True when the entries are in ascending order.', 'Kayıtlar artan sıradaysa true.'),
  is_compressed: t('False when the values were left uncompressed although the chunk has a codec.', 'Parçanın bir sıkıştırma yöntemi olduğu hâlde değerler sıkıştırılmadıysa false.'),
  page_locations: t('One entry per data page: offset, size with the header, and number of its first row.', 'Veri sayfası başına bir kayıt: ofset, başlıkla birlikte boyut ve ilk satırının numarası.'),
  null_pages: t('For each page, true when it has only nulls.', 'Her sayfa için, yalnızca null içeriyorsa true.'),
  min_values: t('Smallest value of each page.', 'Her sayfanın en küçük değeri.'),
  max_values: t('Largest value of each page.', 'Her sayfanın en büyük değeri.'),
  boundary_order: t('Whether the limits rise or fall from page to page, so that a reader can search them by halves.', 'Sınırların sayfadan sayfaya artıp azaldığı; sıralıysa okuyucu ikiye bölerek arayabilir.'),
  null_counts: t('Nulls in each page.', 'Her sayfadaki null sayısı.'),
  numBytes: t('Bytes of the bitset that follows the header.', 'Başlığın ardından gelen bit kümesinin boyutu.'),
});
