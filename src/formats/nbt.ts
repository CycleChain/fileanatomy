import { by } from '../core/bytes';
import type { Builder, Kind } from '../core/model';

const TYPES = ['TAG_End', 'TAG_Byte', 'TAG_Short', 'TAG_Int', 'TAG_Long', 'TAG_Float', 'TAG_Double', 'TAG_Byte_Array', 'TAG_String', 'TAG_List', 'TAG_Compound', 'TAG_Int_Array', 'TAG_Long_Array'];
/** Payload width of the fixed-size types, by type id. */
const WIDTH = [0, 1, 2, 4, 8, 4, 8];
/** Element width of the three array types. */
const ARRAY: Record<number, number> = { 7: 1, 11: 4, 12: 8 };
/** Nesting limit; Java's reader stops at 512 levels too. */
const MAX_DEPTH = 512;
/** Values shown inline for an array; scalar list elements mapped one by one. */
const SHOW = 16;
const ROWS = 256;

/** A root TAG_Compound: type 10, a big-endian name length whose printable name fits, then a valid first child type; an empty root must end the file. */
export function nbtMatch(b: Uint8Array) {
  if (b.length < 4 || b[0] !== 10) return false;
  const n = (b[1]! << 8) | b[2]!;
  if (3 + n >= b.length) return false;
  for (let i = 3; i < 3 + n; i++) if (b[i]! < 0x20 || b[i] === 0x7f) return false;
  const c = b[3 + n]!;
  if (c > 12) return false;
  return c !== 0 || b.length === 4 + n;
}

const typeName = (x: number) => `${x} · ${TYPES[x] ?? '?'}`;

/** Thrown inside the walk to stop it; the parser catches it. */
const STOP = Symbol('stop');

export function nbt(b: Uint8Array, B: Builder) {
  const { t } = B;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const dec = new TextDecoder();
  let p = 0;

  if (b.length >= 2 && b[0] === 0x1f && b[1] === 0x8b) {
    B.group(t('gzip', 'gzip'));
    B.add(0, b.length, 'dat', t('gzip-compressed NBT', 'gzip ile sıkıştırılmış NBT'), by(b.length), t('This file starts 1F 8B: a gzip stream. Java edition writes level.dat, player data and structure .nbt files gzip-compressed; open the file as gzip, or decompress it, to see the NBT tags inside.', 'Bu dosya 1F 8B ile başlıyor: bir gzip akışı. Java sürümü level.dat, oyuncu verisi ve yapı .nbt dosyalarını gzip ile sıkıştırarak yazar; içindeki NBT etiketlerini görmek için dosyayı gzip olarak açın ya da açın ve sıkıştırmasını çözün.'));
    return;
  }

  /** Maps n bytes at p and moves past them; when the file ends inside, maps what is left, marks it and stops. */
  const take = (n: number, k: Kind, name: string, val: (o: number) => string, desc = '') => {
    if (p + n > b.length) {
      if (p < b.length) B.add(p, n, k, name, t('cut', 'kesik'), desc);
      B.short(b.length);
      throw STOP;
    }
    const o = p;
    p += n;
    B.add(o, n, k, name, val(o), desc);
    return o;
  };
  /** Maps the rest of the file after a value that cannot be read past, and stops. */
  const rest = (why: string) => {
    if (p < b.length) B.add(p, b.length - p, 'dat', t('Unparsed data', 'Ayrıştırılmamış veri'), by(b.length - p), why);
    throw STOP;
  };

  const scalar = (x: number, o: number): string => {
    switch (x) {
      case 1: return String(v.getInt8(o));
      case 2: return String(v.getInt16(o));
      case 3: return String(v.getInt32(o));
      case 4: return String(v.getBigInt64(o));
      case 5: return String(v.getFloat32(o));
      default: return String(v.getFloat64(o));
    }
  };
  const SCALAR_DESC = [
    '',
    t('Signed 8-bit integer; booleans are stored as a byte, 0 or 1.', 'İşaretli 8 bit tamsayı; mantıksal değerler 0 ya da 1 olarak byte ile saklanır.'),
    t('Signed 16-bit integer, big-endian.', 'İşaretli 16 bit tamsayı, big-endian.'),
    t('Signed 32-bit integer, big-endian.', 'İşaretli 32 bit tamsayı, big-endian.'),
    t('Signed 64-bit integer, big-endian; Java edition stores game time and seeds here.', 'İşaretli 64 bit tamsayı, big-endian; Java sürümü oyun zamanını ve tohumları burada saklar.'),
    t('32-bit IEEE 754 float, big-endian.', '32 bit IEEE 754 kayan noktalı sayı, big-endian.'),
    t('64-bit IEEE 754 double, big-endian; positions are stored as doubles.', '64 bit IEEE 754 çift duyarlıklı sayı, big-endian; konumlar double olarak saklanır.'),
  ];
  /** A string payload: u16 length, then that many bytes of modified UTF-8. */
  const str = (lenName: string, name: string) => {
    const n = p + 2 <= b.length ? v.getUint16(p) : 0;
    take(2, 'len', lenName, () => by(n), t('Byte length of the string that follows, unsigned 16-bit big-endian; the text is modified UTF-8 with no terminator.', 'Ardından gelen dizginin byte uzunluğu, işaretsiz 16 bit big-endian; metin sonlandırıcısız değiştirilmiş UTF-8’dir.'));
    if (n) take(n, 'str', name, (q) => JSON.stringify(dec.decode(b.subarray(q, q + n))));
  };

  /** The payload of a tag of type x, its fields in the current group; compounds and lists open groups for their children. */
  const payload = (x: number, path: string, depth: number): void => {
    if (depth > MAX_DEPTH) {
      B.bad();
      rest(t(`Nesting goes deeper than ${MAX_DEPTH} levels, the limit Java’s reader enforces.`, `İç içe yapı Java okuyucusunun uyguladığı ${MAX_DEPTH} seviye sınırını aşıyor.`));
    }
    if (x >= 1 && x <= 6) {
      take(WIDTH[x]!, 'dat', t('Value', 'Değer'), (o) => scalar(x, o), SCALAR_DESC[x]);
    } else if (x === 8) {
      str(t('Length', 'Uzunluk'), t('Value', 'Değer'));
    } else if (ARRAY[x]) {
      const w = ARRAY[x]!;
      const n = p + 4 <= b.length ? v.getInt32(p) : 0;
      take(4, 'len', t('Count', 'Sayı'), () => String(n), t('Number of elements, signed 32-bit big-endian.', 'Öğe sayısı, işaretli 32 bit big-endian.'));
      if (n < 0) B.bad();
      if (n > 0) {
        const all = n * w;
        take(all, 'dat', t('Values', 'Değerler'), (o) => {
          const s: string[] = [];
          for (let i = 0; i < Math.min(n, SHOW); i++) s.push(w === 1 ? String(v.getInt8(o + i)) : w === 4 ? String(v.getInt32(o + i * 4)) : String(v.getBigInt64(o + i * 8)));
          return s.join(', ') + (n > SHOW ? ', …' : '');
        }, t(`${n} signed ${w * 8}-bit big-endian values (${all} bytes).`, `${n} adet işaretli ${w * 8} bit big-endian değer (${all} byte).`));
      }
    } else if (x === 9) {
      const e = b[p] ?? 0;
      take(1, 'hdr', t('Element type', 'Öğe türü'), () => typeName(e), t('Type of every element; elements carry no type byte or name of their own.', 'Her öğenin türü; öğelerin kendi tür byte’ı ya da adı yoktur.'));
      if (e > 12) B.bad();
      const n = p + 4 <= b.length ? v.getInt32(p) : 0;
      take(4, 'len', t('Count', 'Sayı'), () => String(n), t('Number of elements, signed 32-bit big-endian; an empty list may say TAG_End as its type.', 'Öğe sayısı, işaretli 32 bit big-endian; boş bir liste türü olarak TAG_End yazabilir.'));
      if (n < 0) B.bad();
      if (n <= 0) return;
      if (e > 12) rest(t('Unknown element type; the elements cannot be sized.', 'Bilinmeyen öğe türü; öğelerin boyutu bulunamaz.'));
      if (e === 0) {
        B.bad();
        return;
      }
      if (e <= 6) {
        const w = WIDTH[e]!;
        const rows = Math.min(n, ROWS);
        for (let i = 0; i < rows; i++) take(w, 'dat', `[${i}]`, (o) => scalar(e, o), SCALAR_DESC[e]);
        if (n > rows) take((n - rows) * w, 'dat', t('More elements', 'Diğer öğeler'), () => t(`${n - rows} elements`, `${n - rows} öğe`), t(`Only the first ${ROWS} elements are mapped one by one.`, `Yalnızca ilk ${ROWS} öğe tek tek gösterilir.`));
        return;
      }
      // each element takes at least one byte, so the file end bounds the loop
      for (let i = 0; i < n; i++) {
        if (p >= b.length) {
          B.short(b.length);
          throw STOP;
        }
        const ep = `${path}[${i}]`;
        if (e === 8) {
          str(`[${i}] ${t('length', 'uzunluğu')}`, `[${i}]`);
          continue;
        }
        B.group(ep);
        payload(e, ep, depth + 1);
      }
    } else if (x === 10) {
      // the closing TAG_End lands in the compound's own group
      do B.group(path || t('Root', 'Kök'));
      while (named(path, depth + 1));
    }
  };

  /** One named tag: type byte, name length, name and payload. Returns false after TAG_End. */
  const named = (parent: string | null, depth: number): boolean => {
    const x = b[p] ?? 0;
    if (x === 0) {
      take(1, 'hdr', t('End tag', 'Bitiş etiketi'), () => typeName(0), t('TAG_End: a single zero byte that closes the compound.', 'TAG_End: compound’u kapatan tek bir sıfır byte.'));
      return false;
    }
    const nl = b.length - p >= 3 ? v.getUint16(p + 1) : 0;
    const name = dec.decode(b.subarray(p + 3, Math.min(p + 3 + nl, b.length)));
    const path = parent === null ? name || t('Root', 'Kök') : parent ? `${parent}.${name}` : name;
    B.group(path);
    take(1, parent === null ? 'sig' : 'hdr', t('Tag type', 'Etiket türü'), () => typeName(x), parent === null ? t('The root tag; Java edition files always start with TAG_Compound (10).', 'Kök etiket; Java sürümü dosyaları her zaman TAG_Compound (10) ile başlar.') : t('One byte naming the payload type, 1 to 12.', 'Yükün türünü bildiren tek byte, 1 ile 12 arası.'));
    if (x > 12) {
      B.bad();
      rest(t('Unknown tag type; the rest of the file cannot be sized.', 'Bilinmeyen etiket türü; dosyanın geri kalanının boyutu bulunamaz.'));
    }
    take(2, 'len', t('Name length', 'Ad uzunluğu'), () => by(nl), t('Byte length of the name, unsigned 16-bit big-endian.', 'Adın byte uzunluğu, işaretsiz 16 bit big-endian.'));
    if (nl) take(nl, 'str', t('Name', 'Ad'), () => name, t('The tag’s name in modified UTF-8; names are unique within a compound.', 'Etiketin değiştirilmiş UTF-8 adı; adlar bir compound içinde benzersizdir.'));
    payload(x, parent === null ? name : path, depth);
    return true;
  };

  try {
    if (b.length) named(null, 0);
  } catch (e) {
    if (e !== STOP) throw e;
    return;
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the root tag; an NBT file holds a single root.', 'Kök etiketten sonraki byte’lar; bir NBT dosyası tek bir kök tutar.'));
    B.trailing();
  }
}
