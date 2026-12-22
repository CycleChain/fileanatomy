import { by, hx, typed } from '../core/bytes';
import { size } from '../core/model';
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
/** Tour steps spent on single tags; the rest of the 40 go to the skip summary, the root’s TAG_End and trailing data. */
const DETAIL = 36;

/** Entries of a Bedrock tree the matcher reads before it trusts it. */
const PROBE = 32;

export const nbtMatch = (b: Uint8Array) => javaMatch(b) || bedrock(b) >= 0;

/** A root TAG_Compound: type 10, a big-endian name length whose printable name fits, then a valid first child type; an empty root must end the file. Bedrock's little-endian trees are told by the first child name. */
function javaMatch(b: Uint8Array) {
  if (b.length < 4 || b[0] !== 10) return false;
  const n = (b[1]! << 8) | b[2]!;
  if (3 + n >= b.length) return false;
  for (let i = 3; i < 3 + n; i++) if (b[i]! < 0x20 || b[i] === 0x7f) return false;
  const c = b[3 + n]!;
  if (c > 12) return false;
  return c ? !littleEndian(b, 3 + n) : b.length === 4 + n;
}

/** Whether the first named tag at or below o reads only as little-endian (Bedrock) NBT; a tag cut before its name ends is decided by the shorter length. */
function littleEndian(b: Uint8Array, o: number) {
  // an empty name looks the same in both orders: look at the first child of such a compound
  while (b[o] === 10 && b[o + 1] === 0 && b[o + 2] === 0 && b[o + 3]) o += 3;
  if (o + 3 > b.length) return false;
  const be = (b[o + 1]! << 8) | b[o + 2]!;
  const le = (b[o + 2]! << 8) | b[o + 1]!;
  const fits = (n: number) => o + 3 + n <= b.length && !b.subarray(o + 3, o + 3 + n).some((x) => x < 0x20 || x === 0x7f);
  return !fits(be) && (fits(le) || le < be);
}

/** Where Bedrock's little-endian tree starts: 8 after level.dat's version and length, 0 without them, -1 for anything else. The varint form of the network has no mark that tells it from chance bytes, so it is left out. */
function bedrock(b: Uint8Array) {
  if (b.length > 8 && b[0] && !b[1] && !b[2] && !b[3] && leEnd(b, 8, PROBE) >= 0) return 8;
  return leEnd(b, 0, PROBE) >= 0 ? 0 : -1;
}

/**
 * Follows the little-endian root compound at `o` for at most `max` tags and list elements: where it ends, the file's
 * length when the bytes or `max` run out first, -1 when a type, a name or a count is wrong or no named tag is whole.
 */
function leEnd(b: Uint8Array, o: number, max: number) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let p = o;
  let named = 0;
  const need = (n: number) => {
    if (p + n > b.length || max-- <= 0) throw STOP;
    return (p += n) - n;
  };
  const skip = (x: number, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    if (x <= 6) need(WIDTH[x]!);
    else if (x === 8) need(v.getUint16(need(2), true));
    else if (x === 10) {
      for (;;) {
        const y = b[need(1)]!;
        if (y === 0) return true;
        if (y > 12) return false;
        const n = v.getUint16(need(2), true);
        const q = need(n);
        for (let i = q; i < p; i++) if (b[i]! < 0x20 || b[i] === 0x7f) return false;
        if (!skip(y, depth + 1)) return false;
        if (n) named++;
      }
    } else {
      const e = x === 9 ? b[need(1)]! : 0;
      const n = v.getInt32(need(4), true);
      if (e > 12 || n < 0) return false;
      if (ARRAY[x]) need(n * ARRAY[x]!);
      else if (e >= 1 && e <= 6) need(n * WIDTH[e]!);
      else if (e) for (let i = 0; i < n; i++) if (!skip(e, depth + 1)) return false;
    }
    return true;
  };
  try {
    if (b[need(1)] !== 10) return -1;
    const n = v.getUint16(need(2), true);
    const q = need(n);
    for (let i = q; i < p; i++) if (b[i]! < 0x20 || b[i] === 0x7f) return -1;
    if (!skip(10, 0)) return -1;
  } catch (e) {
    if (e !== STOP) throw e;
    p = b.length;
  }
  return named ? p : -1;
}

const plain = new TextDecoder('utf-8', { ignoreBOM: true });
const tail = (x: number | undefined) => x !== undefined && x >> 6 === 2;

/** Java's modified UTF-8: NUL is C0 80, and a character past U+FFFF is a pair of 3-byte surrogates; a lone surrogate becomes U+FFFD. */
function mutf8(s: Uint8Array) {
  let out = '';
  let from = 0;
  for (let i = 0; i + 1 < s.length; i++) {
    let c = '';
    let n = 0;
    if (s[i] === 0xc0 && s[i + 1] === 0x80) [c, n] = ['\0', 2];
    else if (s[i] === 0xed && s[i + 1]! >= 0xa0 && tail(s[i + 1]) && tail(s[i + 2])) {
      const pair = s[i + 1]! < 0xb0 && s[i + 3] === 0xed && s[i + 4]! >= 0xb0 && tail(s[i + 4]) && tail(s[i + 5]);
      [c, n] = pair ? [String.fromCharCode(0xd000 | ((s[i + 1]! & 63) << 6) | (s[i + 2]! & 63), 0xd000 | ((s[i + 4]! & 63) << 6) | (s[i + 5]! & 63)), 6] : ['\ufffd', 3];
    } else continue;
    out += plain.decode(s.subarray(from, i)) + c;
    from = i + n;
    i = from - 1;
  }
  return out + plain.decode(s.subarray(from));
}

const typeName = (x: number) => `${x} · ${TYPES[x] ?? '?'}`;

/** Thrown inside a walk to stop it; the parser and leEnd catch it. */
const STOP = Symbol('stop');

export function nbt(b: Uint8Array, B: Builder) {
  const { t } = B;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const start = javaMatch(b) ? -1 : bedrock(b);
  /** Bedrock edition's byte order. */
  const le = start >= 0;
  let p = Math.max(0, start);
  const len = b.length;
  // tour state: steps shown, list elements past [0] muted, where the budget ran out, the innermost part being read, compounds open, totals, lists explained
  let shown = 0;
  let mute = 0;
  let quiet = -1;
  let cur = 0;
  let curEl = '';
  let open = 0;
  let tags = 0;
  let elems = 0;
  let told = 0;
  const order = le ? 'little-endian' : 'big-endian';
  const utf8 = le ? 'UTF-8' : t('modified UTF-8', 'değiştirilmiş UTF-8');
  const pl = (x: number, w: string) => `${x} ${w}${x === 1 ? '' : 's'}`;
  const clip = (x: string) => (x.length > 40 ? x.slice(0, 40) + '…' : x);
  /** A detail step, unless muted or over budget; `say` is only built when the step is kept. */
  const say = (o: number, n: number, s: () => string) => {
    if (mute) return;
    if (shown >= DETAIL) {
      if (quiet < 0) quiet = o;
      return;
    }
    shown++;
    B.step(o, n, s());
  };
  /** A step that is always kept, after a summary of what the budget skipped before it. */
  const last = (o: number, n: number, s: string) => {
    if (quiet >= 0 && quiet < o) B.step(quiet, o - quiet, t(`From ${hx(quiet)} to ${hx(o)} the walk reads the remaining tags the same way; the tour does not stop on each.`, `${hx(quiet)} ile ${hx(o)} arasındaki etiketler de aynı şekilde okunur; tur her birinde durmaz.`));
    quiet = -1;
    B.step(o, n, s);
  };
  /** The last step of a cut file: where it ends and which compounds lose their TAG_End. */
  const cut = () => {
    const miss = open ? t(` ${open === 1 ? '1 TAG_End byte is missing for the compound still open' : `${open} TAG_End bytes are missing for the compounds still open`}.`, ` Açık kalan ${open === 1 ? 'compound' : 'compound’lar'} için ${open} TAG_End byte’ı eksik.`) : '';
    if (cur < len) last(cur, len - cur, t(`The file ends at ${hx(len)}, inside ${curEl ? `element ${curEl}` : 'the tag'} that starts at ${hx(cur)}: it is cut short.`, `Dosya ${hx(len)} konumunda, ${hx(cur)} konumunda başlayan ${curEl ? `${curEl} öğesinin` : 'etiketin'} içinde bitiyor: kesik kalmış.`) + miss);
    else if (curEl) last(len - 1, 1, t(`The file ends at ${hx(len)}, where element ${curEl} should start.`, `Dosya, ${curEl} öğesinin başlaması gereken ${hx(len)} konumunda bitiyor.`) + miss);
    else last(len - 1, 1, t(`The file ends at ${hx(len)}, where the next tag or a TAG_End should start.`, `Dosya, sıradaki etiketin ya da bir TAG_End’in başlaması gereken ${hx(len)} konumunda bitiyor.`) + miss);
  };
  const text = (q: number, n: number) => (n ? t(`length ${n}, then the text: “${clip(mutf8(b.subarray(q, q + n)))}”`, `uzunluk ${n}, ardından metin: “${clip(mutf8(b.subarray(q, q + n)))}”`) : t('length 0, an empty string', 'uzunluk 0, boş dizgi'));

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
      cut();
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
      case 2: return String(v.getInt16(o, le));
      case 3: return String(v.getInt32(o, le));
      case 4: return String(v.getBigInt64(o, le));
      case 5: return typed(t, v.getFloat32(o, le));
      default: return typed(t, v.getFloat64(o, le));
    }
  };
  const SCALAR_DESC = [
    '',
    t('Signed 8-bit integer; booleans are stored as a byte, 0 or 1.', 'İşaretli 8 bit tamsayı; mantıksal değerler 0 ya da 1 olarak byte ile saklanır.'),
    t(`Signed 16-bit integer, ${order}.`, `İşaretli 16 bit tamsayı, ${order}.`),
    t(`Signed 32-bit integer, ${order}.`, `İşaretli 32 bit tamsayı, ${order}.`),
    t(`Signed 64-bit integer, ${order}${le ? '' : '; Java edition stores game time and seeds here'}.`, `İşaretli 64 bit tamsayı, ${order}${le ? '' : '; Java sürümü oyun zamanını ve tohumları burada saklar'}.`),
    t(`32-bit IEEE 754 float, ${order}.`, `32 bit IEEE 754 kayan noktalı sayı, ${order}.`),
    t(`64-bit IEEE 754 double, ${order}${le ? '' : '; positions are stored as doubles'}.`, `64 bit IEEE 754 çift duyarlıklı sayı, ${order}${le ? '' : '; konumlar double olarak saklanır'}.`),
  ];
  /** A string payload: u16 length, then that many bytes of modified UTF-8. */
  const str = (lenName: string, name: string) => {
    const n = p + 2 <= b.length ? v.getUint16(p, le) : 0;
    take(2, 'len', lenName, () => by(n), t(`Byte length of the string that follows, unsigned 16-bit ${order}; the text is ${utf8} with no terminator.`, `Ardından gelen dizginin byte uzunluğu, işaretsiz 16 bit ${order}; metin sonlandırıcısız ${utf8}’dir.`));
    if (n) take(n, 'str', name, (q) => JSON.stringify(mutf8(b.subarray(q, q + n))));
    return n;
  };

  /** The payload of a tag of type x, its fields in the current group; compounds and lists open groups for their children. */
  const payload = (x: number, path: string, depth: number, s: number, lead: () => string): void => {
    if (depth > MAX_DEPTH) {
      last(Math.min(p, len - 1), 1, t(`Nesting passes ${MAX_DEPTH} levels at ${hx(p)}, the limit Java’s reader enforces; the walk stops here.`, `İç içe yapı ${hx(p)} konumunda Java okuyucusunun uyguladığı ${MAX_DEPTH} seviye sınırını aşıyor; okuma burada durur.`));
      B.bad();
      rest(t(`Nesting goes deeper than ${MAX_DEPTH} levels, the limit Java’s reader enforces.`, `İç içe yapı Java okuyucusunun uyguladığı ${MAX_DEPTH} seviye sınırını aşıyor.`));
    }
    if (x >= 1 && x <= 6) {
      const o = take(WIDTH[x]!, 'dat', t('Value', 'Değer'), (o) => scalar(x, o), SCALAR_DESC[x]);
      say(s, p - s, () => lead() + t(`; value (${size(t, WIDTH[x]!)}): ${scalar(x, o)}.`, `; değer (${size(t, WIDTH[x]!)}): ${scalar(x, o)}.`));
    } else if (x === 8) {
      const n = str(t('Length', 'Uzunluk'), t('Value', 'Değer'));
      say(s, p - s, () => `${lead()}; ${text(p - n, n)}.`);
    } else if (ARRAY[x]) {
      const w = ARRAY[x]!;
      const n = p + 4 <= b.length ? v.getInt32(p, le) : 0;
      take(4, 'len', t('Count', 'Sayı'), () => String(n), t(`Number of elements, signed 32-bit ${order}.`, `Öğe sayısı, işaretli 32 bit ${order}.`));
      if (n < 0) B.bad();
      if (n > 0) {
        const all = n * w;
        take(all, 'dat', t('Values', 'Değerler'), (o) => {
          const s: string[] = [];
          for (let i = 0; i < Math.min(n, SHOW); i++) s.push(w === 1 ? String(v.getInt8(o + i)) : w === 4 ? String(v.getInt32(o + i * 4, le)) : String(v.getBigInt64(o + i * 8, le)));
          return s.join(', ') + (n > SHOW ? ', …' : '');
        }, t(`${n} signed ${w * 8}-bit ${order} values (${all} bytes).`, `${n} adet işaretli ${w * 8} bit ${order} değer (${all} byte).`));
      }
      say(s, p - s, () => {
        const q = p - n * w;
        const first = n > 0 ? (w === 1 ? String(v.getInt8(q)) : w === 4 ? String(v.getInt32(q, le)) : String(v.getBigInt64(q, le))) : '';
        return lead() + (n < 0
          ? t(`; count ${n} is negative, so there are no values to read.`, `; sayı ${n} negatif, bu yüzden okunacak değer yok.`)
          : n === 0
            ? t('; count 0, no values.', '; sayı 0, değer yok.')
            : t(`; count ${n}: ${n} × ${w} = ${n * w} bytes of values, up to ${hx(p)}. The first is ${first}.`, `; sayı ${n}: ${n} × ${w} = ${n * w} byte değer, ${hx(p)} konumuna kadar. İlki ${first}.`));
      });
    } else if (x === 9) {
      const e = b[p] ?? 0;
      take(1, 'hdr', t('Element type', 'Öğe türü'), () => typeName(e), t('Type of every element; elements carry no type byte or name of their own.', 'Her öğenin türü; öğelerin kendi tür byte’ı ya da adı yoktur.'));
      if (e > 12) B.bad();
      const n = p + 4 <= b.length ? v.getInt32(p, le) : 0;
      take(4, 'len', t('Count', 'Sayı'), () => String(n), t(`Number of elements, signed 32-bit ${order}; an empty list may say TAG_End as its type.`, `Öğe sayısı, işaretli 32 bit ${order}; boş bir liste türü olarak TAG_End yazabilir.`));
      if (n < 0) B.bad();
      const head = () => lead() + t(`; element type ${e}${TYPES[e] ? `, ${TYPES[e]}` : ''}, and count ${n}`, `; öğe türü ${e}${TYPES[e] ? `, ${TYPES[e]}` : ''}, sayı ${n}`);
      if (n <= 0) {
        say(s, p - s, () => head() + (n < 0 ? t('. A negative count names no elements, so the list is read as empty.', '. Negatif sayı hiç öğe belirtmez; liste boş sayılır.') : t(': the list is empty.', ': liste boş.')));
        return;
      }
      if (e > 12) {
        last(s, p - s, head() + t('. That is not a tag type, so the elements cannot be sized; the walk stops here.', '. Bu bir etiket türü değil; öğelerin boyutu bulunamaz, okuma burada durur.'));
        rest(t('Unknown element type; the elements cannot be sized.', 'Bilinmeyen öğe türü; öğelerin boyutu bulunamaz.'));
      }
      if (e === 0) {
        say(s, p - s, () => head() + t(`. A list of TAG_End can hold no elements, so the walk reads none and goes on at ${hx(p)}.`, `. TAG_End listesi öğe tutamaz; okuma hiç öğe okumadan ${hx(p)} konumundan sürer.`));
        B.bad();
        return;
      }
      if (e <= 6) {
        const w = WIDTH[e]!;
        say(s, p - s, () => head() + (told++ ? t(`: ${n} × ${w} = ${n * w} bytes of values follow.`, `: ardından ${n} × ${w} = ${n * w} byte değer gelir.`) : t(`. Elements carry no type byte or name: ${n} × ${w} = ${n * w} bytes of bare values follow.`, `. Öğelerin tür byte’ı ya da adı yoktur: ardından ${n} × ${w} = ${n * w} byte yalın değer gelir.`)));
        const q = p;
        const rows = Math.min(n, ROWS);
        for (let i = 0; i < rows; i++) take(w, 'dat', `[${i}]`, (o) => scalar(e, o), SCALAR_DESC[e]);
        if (n > rows) take((n - rows) * w, 'dat', t('More elements', 'Diğer öğeler'), () => t(`${n - rows} elements`, `${n - rows} öğe`), t(`Only the first ${ROWS} elements are mapped one by one.`, `Yalnızca ilk ${ROWS} öğe tek tek gösterilir.`));
        elems += n;
        say(q, w, () => t(`Read element ${path}[0] at ${hx(q)}: ${scalar(e, q)}.`, `${hx(q)} konumundaki ${path}[0] öğesini oku: ${scalar(e, q)}.`));
        const z = q + (n - 1) * w;
        if (n > 1) say(z, w, () => t(`The last element, ${path}[${n - 1}], is at ${hx(q)} + ${n - 1} × ${w} = ${hx(z)}: ${scalar(e, z)}.`, `Son öğe ${path}[${n - 1}], ${hx(q)} + ${n - 1} × ${w} = ${hx(z)} konumunda: ${scalar(e, z)}.`));
        return;
      }
      say(s, p - s, () => head() + (told++ ? '.' : t('. Elements carry no type byte or name.', '. Öğelerin tür byte’ı ya da adı yoktur.')));
      let first = 0;
      // each element takes at least one byte, so the file end bounds the loop
      for (let i = 0; i < n; i++) {
        const ep = `${path}[${i}]`;
        if (i === 1) {
          mute++;
          first = p;
        }
        cur = p;
        curEl = ep;
        if (p >= b.length) {
          B.short(b.length);
          cut();
          throw STOP;
        }
        elems++;
        const q = p;
        if (e === 8) {
          const k = str(`[${i}] ${t('length', 'uzunluğu')}`, `[${i}]`);
          say(q, p - q, () => t(`Read element ${ep} at ${hx(q)}: ${text(p - k, k)}.`, `${hx(q)} konumundaki ${ep} öğesini oku: ${text(p - k, k)}.`));
          continue;
        }
        B.group(ep);
        payload(e, ep, depth + 1, q, () => t(`Read element ${ep} at ${hx(q)}, a ${TYPES[e]}`, `${hx(q)} konumundaki ${ep} öğesini oku, bir ${TYPES[e]}`));
      }
      if (n > 1) {
        mute--;
        say(first, p - first, () => t(`${n === 2 ? `Element ${path}[1] is` : `The other ${n - 1} elements of ${path} are`} read the same way, from ${hx(first)} up to ${hx(p)}.`, `${path} listesinin ${n === 2 ? '[1] öğesi' : `diğer ${n - 1} öğesi`} de aynı şekilde okunur: ${hx(first)} konumundan ${hx(p)} konumuna kadar.`));
      }
    } else if (x === 10) {
      // a compound list element has no header bytes of its own to show
      if (p > s) say(s, p - s, () => lead() + t(`; its tags follow at ${hx(p)}, up to a TAG_End byte.`, `; içindeki etiketler ${hx(p)} konumundan bir TAG_End byte’ına kadar sürer.`));
      open++;
      let k = 0;
      // the closing TAG_End lands in the compound's own group
      for (;;) {
        B.group(path || t('Root', 'Kök'));
        if (!named(path, depth + 1)) break;
        k++;
      }
      open--;
      const e = p - 1;
      if (depth) say(e, 1, () => t(`Read the TAG_End at ${hx(e)}: it closes ${path || 'the compound'} after ${pl(k, 'tag')}.`, `${hx(e)} konumundaki TAG_End’i oku: ${path ? `${path} compound’unu` : 'compound’u'} ${k} etiketten sonra kapatır.`));
      else last(e, 1, t(`Read the TAG_End at ${hx(e)}: it closes the root compound, ${k ? `which holds ${pl(k, 'tag')} directly; ${pl(tags, 'named tag')} and ${pl(elems, 'list element')} in all` : 'which is empty'}${p === len ? ', and the file ends here' : ''}.`, `${hx(e)} konumundaki TAG_End’i oku: kök compound’u kapatır; ${k ? `kökün doğrudan ${k} etiketi var, toplamda ${tags} adlı etiket ve ${elems} liste öğesi` : 'kök boş'}${p === len ? '; dosya burada biter' : ''}.`));
    }
  };

  /** One named tag: type byte, name length, name and payload. Returns false after TAG_End. */
  const named = (parent: string | null, depth: number): boolean => {
    const x = b[p] ?? 0;
    const s = p;
    cur = p;
    curEl = '';
    if (x === 0) {
      take(1, 'hdr', t('End tag', 'Bitiş etiketi'), () => typeName(0), t('TAG_End: a single zero byte that closes the compound.', 'TAG_End: compound’u kapatan tek bir sıfır byte.'));
      return false;
    }
    const nl = b.length - p >= 3 ? v.getUint16(p + 1, le) : 0;
    const name = mutf8(b.subarray(p + 3, Math.min(p + 3 + nl, b.length)));
    const path = parent === null ? name || t('Root', 'Kök') : parent ? `${parent}.${name}` : name;
    B.group(path);
    take(1, parent === null ? 'sig' : 'hdr', t('Tag type', 'Etiket türü'), () => typeName(x), parent === null ? le ? t('The root tag, a TAG_Compound (10) that holds every other tag; Bedrock edition files are little-endian.', 'Kök etiket: öbür bütün etiketleri tutan bir TAG_Compound (10); Bedrock sürümü dosyaları little-endian’dır.') : t('The root tag; Java edition files always start with TAG_Compound (10).', 'Kök etiket; Java sürümü dosyaları her zaman TAG_Compound (10) ile başlar.') : t('One byte naming the payload type, 1 to 12.', 'Yükün türünü bildiren tek byte, 1 ile 12 arası.'));
    if (x > 12) {
      last(s, 1, t(`Read the tag at ${hx(s)}: type ${x} is not a tag type (0 to 12), so the tag cannot be sized; the walk stops here.`, `${hx(s)} konumundaki etiketi oku: tür ${x} bir etiket türü değil (0 ile 12 arası); etiketin boyutu bulunamaz, okuma burada durur.`));
      B.bad();
      rest(t('Unknown tag type; the rest of the file cannot be sized.', 'Bilinmeyen etiket türü; dosyanın geri kalanının boyutu bulunamaz.'));
    }
    take(2, 'len', t('Name length', 'Ad uzunluğu'), () => by(nl), t(`Byte length of the name, unsigned 16-bit ${order}.`, `Adın byte uzunluğu, işaretsiz 16 bit ${order}.`));
    if (nl) take(nl, 'str', t('Name', 'Ad'), () => name, t(`The tag’s name in ${utf8}; names are unique within a compound.`, `Etiketin ${utf8} adı; adlar bir compound içinde benzersizdir.`));
    if (parent !== null) tags++;
    const root = parent === null;
    payload(x, root ? name : path, depth, s, () => t(
      `Read the ${root ? 'root tag' : 'tag'} at ${hx(s)}: type ${x}, ${TYPES[x]}, ${nl ? `name “${clip(name)}”` : 'name length 0, no name'}`,
      `${hx(s)} konumundaki ${root ? 'kök etiketi' : 'etiketi'} oku: tür ${x}, ${TYPES[x]}, ${nl ? `ad “${clip(name)}”` : 'ad uzunluğu 0, adı yok'}`,
    ));
    return true;
  };

  if (start === 8) {
    const n = v.getUint32(4, true);
    const end = leEnd(b, 8, Infinity);
    B.group(t('level.dat header', 'level.dat başlığı'));
    B.add(0, 4, 'hdr', t('Version', 'Sürüm'), v.getUint32(0, true), t('File format version of a Bedrock edition level.dat, unsigned 32-bit little-endian.', 'Bedrock sürümü level.dat dosyasının format sürümü, işaretsiz 32 bit little-endian.'));
    B.add(4, 4, 'len', t('Length', 'Uzunluk'), by(n), t('Size of the NBT data after this 8-byte header, unsigned 32-bit little-endian.', 'Bu 8 byte’lık başlıktan sonra gelen NBT verisinin boyutu, işaretsiz 32 bit little-endian.'));
    if (8 + n > len) B.bad(true);
    else if (end >= 0 && end !== 8 + n) B.bad('warn');
    say(0, 8, () => t(`Read the 8-byte header of a Bedrock edition level.dat: version ${v.getUint32(0, true)}, then the size of the NBT data, ${size(t, n)}, so it runs from 0x8 to 0x8 + ${n} = ${hx(8 + n)}. Both numbers are little-endian, like the rest of the file.`, `Bedrock sürümü level.dat dosyasının 8 byte’lık başlığını oku: sürüm ${v.getUint32(0, true)}, ardından NBT verisinin boyutu, ${size(t, n)}; veri 0x8 ile 0x8 + ${n} = ${hx(8 + n)} arasındadır. İki sayı da dosyanın geri kalanı gibi little-endian’dır.`));
  }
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
    last(p, len - p, t(`Read the ${size(t, len - p)} from ${hx(p)} to the end: they come after the root tag, and an NBT file holds a single root, so they belong to no tag.`, `${hx(p)} konumundan sona kadarki ${size(t, len - p)} oku: kök etiketten sonra geliyor; bir NBT dosyası tek bir kök tutar, bu yüzden hiçbir etikete ait değil.`));
  }
}
