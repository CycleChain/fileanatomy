import { by, hx, H2, reader } from '../core/bytes';
import { inside } from '../core/listing';
import type { ArchiveEntry, Coder, EntryData } from '../core/listing';
import { uncode } from '../core/lzma';
import type { Unpacked } from '../core/lzma';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Properties, dictionary size and unpacked size. The range coder's five first bytes follow. */
const HEAD = 13;

/** lc, lp and pb of a properties byte, or null: xz reads no file with lc + lp above 4. */
function lcLpPb(x: number) {
  const [lc, lp, pb] = [x % 9, Math.floor(x / 9) % 5, Math.floor(x / 45)];
  return x < 225 && lc + lp <= 4 ? { lc, lp, pb } : null;
}
/** The sizes xz accepts in an .lzma file are 2^n and 2^n + 2^(n-1), and the largest number for 4 GiB; no encoder goes below 4 KiB. */
function dictOk(d: number) {
  const low = d & -d;
  return d === 0xffffffff || (d >= 4096 && (d / (low >>> 0) === 1 || d / (low >>> 0) === 3));
}
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
/** The unpacked size, -1 when the header leaves it out, as a program that packs a stream does. */
const sizeOf = (b: Uint8Array) => (u32(b, 5) === 0xffffffff && u32(b, 9) === 0xffffffff ? -1 : u32(b, 5) + u32(b, 9) * 2 ** 32);
/** xz takes a larger size for a sign that the file is no .lzma file. */
const SIZE_MAX = 2 ** 38;

/**
 * No signature: the header must hold what xz accepts, and the range-coded data must start as an encoder starts it. Its first byte is zero, and the first
 * symbol is a single byte, as there is nothing to copy yet, so the next byte is below 80; only an empty file starts with the end marker instead.
 */
export function lzmaMatch(b: Uint8Array) {
  if (b.length < HEAD + 5 || !lcLpPb(b[0]!) || !dictOk(u32(b, 1)) || b[HEAD]) return false;
  const n = sizeOf(b);
  if (n >= SIZE_MAX) return false;
  // short tables of small numbers look like a tiny file, but then more follows than it can need
  if (n >= 0 && n < 32) return b.length <= HEAD + 16 + n * 1.25;
  const code = u32(b, HEAD + 1);
  // a MATLAB 4 file starts with 32-bit numbers, and the length of a name and the end of another number are here
  if (n >= 0 && !(code & 0xff00ffff) && !b[HEAD + 5]) return false;
  return (n < 0 && (code & 0xffffff) === 0xfbff83) || (code !== 0 && b[HEAD + 1]! < 0x80);
}

const coders = (b: Uint8Array): Coder[] => [['030101', [...b.subarray(0, 5)]]];

/** The map and the listing unpack the same file, so the result is kept as long as its bytes are. */
const results = new WeakMap<Uint8Array, Unpacked>();
function unpacked(b: Uint8Array): Unpacked {
  const kept = results.get(b);
  if (kept) return kept;
  const r = uncode([b.subarray(HEAD)], coders(b), sizeOf(b))!;
  results.set(b, r);
  return r;
}

/** The files of an .lzma-compressed tar, or the one file any other .lzma holds; null when nothing comes out. */
export function lzmaEntries(b: Uint8Array): ArchiveEntry[] | null {
  if (b.length < HEAD || !lcLpPb(b[0]!)) return null;
  const r = unpacked(b);
  if (!r.out.length && !r.end) return null;
  const n = sizeOf(b);
  return inside(b, 'lzma', { out: r.out, starts: [0, HEAD], bad: !r.end && !r.over, over: r.over }).map((e) => (e.data ? {
    ...e,
    // no checksum tells which of the files in a damaged or cut stream are whole, and most damage near the end looks like a cut
    data: { ...e.data, runs: [[HEAD, r.end ? r.used : b.length - HEAD]], coders: coders(b), full: r.end && n >= 0 ? n : -1, ...(!r.end && !r.over ? { torn: true as const } : {}) },
  } : e));
}

export function lzma(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  let p = 0;
  /** Adds a field, which may be cut; false when the file ends in or before it. */
  const put = (n: number, k: Parameters<Builder['add']>[2], name: string, val: () => string, desc: string) => {
    if (p >= len) return B.short(len), false;
    const whole = p + n <= len;
    p = B.add(p, n, k, name, whole ? val() : '', desc);
    return whole;
  };
  const props = len ? lcLpPb(b[0]!) : null;
  const cut = () => B.step(0, len, t(`The file ends at ${hx(len)}, inside its first ${HEAD + 5} bytes: xz stops with “Unexpected end of input”.`, `Dosya ${hx(len)} konumunda, ilk ${HEAD + 5} byte’ının içinde bitiyor: xz “Unexpected end of input” hatasıyla durur.`));

  B.group(t('Header', 'Başlık'));
  if (!put(1, 'hdr', t('LZMA properties', 'LZMA özellikleri'), () => hx(b[0]!) + ' · ' + (props ? `lc ${props.lc}, lp ${props.lp}, pb ${props.pb}` : t('not a value xz accepts', 'xz’nin kabul ettiği bir değer değil')), t('lc, lp and pb in one byte, (pb × 5 + lp) × 9 + lc: how much of the previous byte and of the position the coder looks at.', 'lc, lp ve pb tek byte’ta, (pb × 5 + lp) × 9 + lc: kodlayıcının önceki byte’a ve konuma ne kadar baktığı.'))) return;
  if (!props) B.bad('error');
  const dict = len >= 5 ? r.u32(1) : 0;
  if (!put(4, 'len', t('Dictionary size', 'Sözlük boyutu'), () => by(dict) + (dictOk(dict) ? '' : t(' · not a size xz accepts', ' · xz’nin kabul ettiği bir boyut değil')), t('How far back a copy may reach, and so the memory a reader needs. xz accepts 2^n and 2^n + 2^(n-1) here.', 'Bir kopyanın ne kadar geriye uzanabildiği; yani okuyucunun gerek duyduğu bellek. xz burada 2^n ve 2^n + 2^(n-1) boyutlarını kabul eder.'))) return cut();
  if (!dictOk(dict)) B.bad('error');
  const n = len >= HEAD ? sizeOf(b) : 0;
  const large = n >= SIZE_MAX;
  if (!put(8, 'len', t('Unpacked size', 'Açık boyut'), () => (n < 0 ? t('not known, an end marker closes the data', 'bilinmiyor, veriyi bir bitiş işareti kapatır') : by(r.big(5)) + (large ? t(' · more than the 256 GiB xz accepts', ' · xz’nin kabul ettiği 256 GiB’tan büyük') : '')), t('Eight FF bytes stand for a size that was not known when the header was written; the data then ends with a marker.', 'Sekiz FF byte’ı, başlık yazılırken boyutun bilinmediğini anlatır; veri o zaman bir işaretle biter.'))) return cut();
  if (large) B.bad('error');
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  B.step(0, HEAD, t(
    `There is no signature to check. Read the ${HEAD}-byte header: ${H2[b[0]!]} ${props ? `gives lc ${props.lc}, lp ${props.lp} and pb ${props.pb}` : 'is not a valid properties byte, so xz does not take this for an .lzma file'}, the dictionary takes ${size(t, dict)}, and the unpacked size is ${n < 0 ? 'left open: eight FF bytes' : size(t, n)}.`,
    `Denetlenecek bir imza yok. ${HEAD} byte’lık başlığı oku: ${H2[b[0]!]} ${props ? `lc ${props.lc}, lp ${props.lp} ve pb ${props.pb} demek` : 'geçerli bir özellik byte’ı değil; xz bu dosyayı .lzma saymaz'}, sözlük ${size(t, dict)}, açık boyut ise ${n < 0 ? 'boş bırakılmış: sekiz FF byte’ı' : size(t, n)}.`,
  ));

  B.group(t('Compressed data', 'Sıkıştırılmış veri'));
  if (!put(1, 'hdr', t('First byte of the range coder', 'Aralık kodlayıcısının ilk byte’ı'), () => H2[b[HEAD]!] + (b[HEAD] ? t(' · not zero', ' · sıfır değil') : ''), t('Always zero: the encoder’s first byte never carries data.', 'Her zaman sıfır: kodlayıcının ilk byte’ı hiç veri taşımaz.'))) return cut();
  if (b[HEAD]) B.bad('error');
  if (p >= len) return B.short(len), cut();
  const fine = !!props && dictOk(dict) && !large && !b[HEAD];
  const x = fine ? unpacked(b) : null;
  const z = x?.end ? HEAD + x.used : len;
  const out = x?.out.length ?? 0;
  const said = !x ? t('not unpacked, as the header is not valid', 'başlık geçerli olmadığı için açılmadı')
    : x.over ? t('unpacks to more than 64 MB, and only that much was checked', 'açılınca 64 MB’ı aşıyor, yalnızca o kadarı denetlendi')
    : x.end ? t(`unpacks to ${by(out)}, no checksum to compare`, `açılınca ${by(out)}, karşılaştırılacak sağlama yok`)
    : x.err ? t(`DAMAGED, ${by(out)} came out${n < 0 ? '' : ` of ${n}`}`, `BOZUK, ${n < 0 ? '' : `${n} byte’tan `}${by(out)} çıktı`)
    : t(`cut, ${by(out)} came out${n < 0 ? '' : ` of ${n}`}`, `kesik, ${n < 0 ? '' : `${n} byte’tan `}${by(out)} çıktı`);
  B.add(p, z - p, 'dat', t('LZMA data', 'LZMA verisi'), `${by(z - p)} · ${said}`, t('Range-coded LZMA: single bytes and copies of what the dictionary holds. The format has no checksum, so a changed byte is noticed only when the data stops making sense; what comes out before that may be wrong.', 'Aralık kodlamalı LZMA: tek byte’lar ve sözlükte duranların kopyaları. Formatta sağlama yoktur; değişen bir byte ancak veri anlamsızlaşınca fark edilir, ondan önce çıkan da yanlış olabilir.'));
  if (x?.err) B.bad('error');
  if (x && !x.end && !x.err && !x.over) B.short(len);
  if (len < HEAD + 5) return cut();
  B.step(HEAD, 5, t(
    `The range coder starts with five bytes at ${hx(HEAD)}: ${b[HEAD] ? `${H2[b[HEAD]!]}, which must be zero, so xz stops here` : 'a zero'}, and the first four bytes of one long number, ${hx(((b[14]! << 24) | (b[15]! << 16) | (b[16]! << 8) | b[17]!) >>> 0)}. Every bit is decoded by comparing that number with a probability, so no later byte has a field of its own.`,
    `Aralık kodlayıcısı ${hx(HEAD)} konumunda beş byte’la başlıyor: ${b[HEAD] ? `sıfır olması gereken ${H2[b[HEAD]!]}; xz burada durur` : 'bir sıfır'} ve uzun tek bir sayının ilk dört byte’ı, ${hx(((b[14]! << 24) | (b[15]! << 16) | (b[16]! << 8) | b[17]!) >>> 0)}. Her bit bu sayı bir olasılıkla karşılaştırılarak çözülür; bu yüzden sonraki byte’ların kendi alanı yoktur.`,
  ));
  if (!x) return;
  B.step(p, z - p, x.over ? t(
    `Decode the data. This page stops after ${size(t, out)}, the most it unpacks; xz goes on to the end.`,
    `Veriyi çöz. Bu sayfa en çok açtığı ${size(t, out)} sonunda durur; xz sonuna kadar gider.`,
  ) : x.end ? t(
    `Decode the ${size(t, z - HEAD)} into ${size(t, out)}, ${n < 0 ? 'until the end marker, a copy with the largest distance there is' : 'as many as the header says'}. There is no checksum, so xz can say that the data ended as it should, not that it is unchanged.`,
    `${num(z - HEAD)} byte’ı ${n < 0 ? 'bitiş işaretine, yani uzaklığı olabilecek en büyük sayı olan kopyaya kadar çöz' : 'başlığın söylediği boyuta kadar çöz'}: ${size(t, out)} çıkar. Sağlama olmadığı için xz verinin gerektiği gibi bittiğini söyleyebilir, değişmediğini söyleyemez.`,
  ) : x.err ? t(
    `Decode the data: after ${size(t, out)} it no longer makes sense, or it does not end where it should. xz stops with “Compressed data is corrupt”. The damage may lie before that point, as there is no checksum.`,
    `Veriyi çöz: ${size(t, out)} çıktıktan sonra anlamını yitiriyor ya da bitmesi gereken yerde bitmiyor. xz “Compressed data is corrupt” hatasıyla durur. Sağlama olmadığından hasar daha önce de olabilir.`,
  ) : t(
    `Decode the data: the file ends at ${hx(len)}, after ${size(t, out)} came out and before the data is complete. xz stops with “Unexpected end of input”.`,
    `Veriyi çöz: dosya ${hx(len)} konumunda, ${size(t, out)} çıktıktan sonra ve veri tamamlanmadan bitiyor. xz “Unexpected end of input” hatasıyla durur.`,
  ));
  if (z >= len) return;
  B.group(t('Trailing data', 'Sondaki veri'));
  B.add(z, len - z, 'dat', t('Trailing data', 'Sondaki veri'), by(len - z), t('Bytes after the end of the data. An .lzma file holds one stream: xz unpacks it, then reports an error for what follows.', 'Verinin bitişinden sonra gelen byte’lar. .lzma dosyası tek bir akış tutar: xz onu açar, ardından gelenler için hata verir.'));
  B.bad('warn');
  B.trailing();
  B.step(z, len - z, t(`${size(t, len - z)} follow the end of the data: xz reports an error after unpacking what comes before them.`, `Verinin bitişinden sonra ${size(t, len - z)} daha var: xz öncesini açtıktan sonra hata verir.`));
}
