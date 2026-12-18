import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const HDR = 16;
const ENTRY = 16;
/** Most directories the matcher walks; real archives hold a few hundred at most. */
const MAX_DIRS = 1024;

const printable = (b: Uint8Array, o: number, n: number) => {
  for (let i = o; i < o + n; i++) if (b[i]! < 0x21 || b[i]! > 0x7e) return false;
  return true;
};
/** Storage mode in bits 4-7; a zero word means 0x10 (one LZSS stream). */
const mode = (a: number) => (a & 0xf0) || 0x10;
const modeName = (t: T, a: number) =>
  ({ 0x10: t('LZSS stream', 'LZSS akışı'), 0x20: t('plain', 'düz'), 0x40: t('LZSS compressed', 'LZSS sıkıştırılmış') })[mode(a)] ?? t('unknown', 'bilinmiyor');
const stamp = (x: number) => (x ? new Date(x * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC' : '0');

/**
 * Fallout 1 DAT has no magic, so the start must hold together: 1-1024 directories, an allocation hint
 * not below that count, printable directory names, a first directory block whose entry size field is 16,
 * and, when it lists files, a printable first name with a known storage mode.
 */
export function fallout1datMatch(b: Uint8Array) {
  if (b.length < HDR) return false;
  const r = reader(b, false);
  const dirs = r.u32(0);
  if (!dirs || dirs > MAX_DIRS || r.u32(4) < dirs) return false;
  let p = HDR;
  for (let i = 0; i < dirs; i++) {
    const n = b[p] ?? 0;
    if (!n || !printable(b, p + 1, n) || p + 1 + n > b.length) return false;
    p += 1 + n;
  }
  if (p + 16 > b.length || r.u32(p + 8) !== ENTRY || r.u32(p) > 0xffff) return false;
  if (!r.u32(p)) return true;
  const n = b[p + 16] ?? 0;
  const q = p + 17 + n;
  return n > 0 && q + 16 <= b.length && printable(b, p + 17, n) && [0x10, 0x20, 0x40].includes(mode(r.u32(q))) && !(r.u32(q) & ~0xf0);
}

interface Entry {
  path: string;
  o: number;
  n: number;
  lz: boolean;
  size: number;
}

export function fallout1dat(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  tour(b, B);
  if (b.length < HDR) {
    B.short(b.length);
    if (b.length) B.add(0, b.length, 'hdr', t('Header (cut)', 'Başlık (kesik)'), by(b.length));
    return;
  }
  const tsDesc = t('Community notes read this as a Unix time of when the archive was built; the game does not check it.', 'Topluluk notları bunu arşivin oluşturulduğu Unix zamanı olarak okur; oyun bunu denetlemez.');
  B.group(t('Header', 'Başlık'));
  const dirs = r.u32(0);
  B.add(0, 4, 'len', t('Directory count', 'Dizin sayısı'), t(`${dirs} directories`, `${dirs} dizin`), t('Number of directory names that follow the header, and of directory blocks after them. All values are big-endian.', 'Başlıktan sonra gelen dizin adlarının ve onlardan sonraki dizin bloklarının sayısı. Tüm değerler big-endian’dır.'));
  B.add(4, 4, 'hdr', t('Unknown 1', 'Bilinmeyen 1'), hx(r.u32(4)), t('Not documented; usually 0x0A. Community notes take it for an allocation hint that must not be below the directory count.', 'Belgelenmemiş; genellikle 0x0A. Topluluk notları bunu dizin sayısından küçük olmaması gereken bir ayırma ipucu sayar.'));
  B.add(8, 4, 'hdr', t('Unknown 2', 'Bilinmeyen 2'), hx(r.u32(8)), t('Not documented; 0 in known archives.', 'Belgelenmemiş; bilinen arşivlerde 0.'));
  B.add(12, 4, 'hdr', t('Timestamp', 'Zaman damgası'), stamp(r.u32(12)), tsDesc);

  B.group(t('Directory names', 'Dizin adları'));
  let p = HDR;
  const names: string[] = [];
  for (let i = 0; i < dirs && p < b.length; i++) {
    const n = b[p]!;
    B.add(p, 1, 'len', t('Name length', 'Ad uzunluğu'), by(n));
    B.add(p + 1, n, 'str', t('Directory name', 'Dizin adı'), r.str(p + 1, n), t('Path with backslashes; "." is the archive root.', 'Ters eğik çizgili yol; "." arşivin köküdür.'));
    names.push(r.str(p + 1, n));
    p += 1 + n;
  }

  const files: Entry[] = [];
  for (const dir of names) {
    if (p >= b.length) break;
    B.group(`${t('Directory', 'Dizin')} ${dir}`);
    const count = p + 4 <= b.length ? r.u32(p) : 0;
    B.add(p, 4, 'len', t('File count', 'Dosya sayısı'), t(`${count} files`, `${count} dosya`));
    B.add(p + 4, 4, 'hdr', t('Unknown 1', 'Bilinmeyen 1'), p + 8 <= b.length ? hx(r.u32(p + 4)) : '', t('Not documented; usually 0x0A. Community notes take it for an allocation hint of at least the file count.', 'Belgelenmemiş; genellikle 0x0A. Topluluk notları bunu en az dosya sayısı kadar bir ayırma ipucu sayar.'));
    B.add(p + 8, 4, 'hdr', t('Unknown 2', 'Bilinmeyen 2'), p + 12 <= b.length ? hx(r.u32(p + 8)) : '', t('Not documented; always 0x10 in known archives, the size of the four 32-bit values in each file entry.', 'Belgelenmemiş; bilinen arşivlerde hep 0x10, her dosya girdisindeki dört 32 bitlik değerin boyutu.'));
    B.add(p + 12, 4, 'hdr', t('Timestamp', 'Zaman damgası'), p + 16 <= b.length ? stamp(r.u32(p + 12)) : '', tsDesc);
    p += 16;
    for (let i = 0; i < count && p < b.length; i++) {
      const n = b[p]!;
      const name = r.str(p + 1, n);
      B.add(p, 1, 'len', t('Name length', 'Ad uzunluğu'), by(n));
      B.add(p + 1, n, 'str', t('File name', 'Dosya adı'), name);
      p += 1 + n;
      if (p + ENTRY > b.length) {
        B.add(p, ENTRY, 'hdr', t('File entry (cut)', 'Dosya girdisi (kesik)'), by(b.length - p));
        p = b.length;
        break;
      }
      const [attr, off, size, packed] = [0, 4, 8, 12].map((k) => r.u32(p + k)) as [number, number, number, number];
      const lz = mode(attr) !== 0x20;
      const len = lz ? packed : size;
      B.add(p, 4, 'hdr', t('Attributes', 'Öznitelikler'), `${hx(attr)} (${modeName(t, attr)})`, t('Storage mode in bits 4-7: 0x20 plain bytes, 0x40 LZSS blocks, 0x10 (or a zero word) one LZSS stream.', 'Bit 4-7’de saklama kipi: 0x20 düz byte’lar, 0x40 LZSS blokları, 0x10 (ya da sıfır sözcük) tek LZSS akışı.'));
      B.bits(
        [
          { at: 4, name: t('LZSS stream (0x10)', 'LZSS akışı (0x10)'), desc: t('One LZSS stream of packed-size bytes.', 'Paketli boyut kadar byte’lık tek LZSS akışı.') },
          { at: 5, name: t('Plain (0x20)', 'Düz (0x20)'), desc: t('Stored as is: original-size bytes.', 'Olduğu gibi saklanır: özgün boyut kadar byte.') },
          { at: 6, name: t('LZSS compressed (0x40)', 'LZSS sıkıştırılmış (0x40)'), desc: t('Blocks led by a big-endian 16-bit word: bit 15 set means raw bytes, clear means an LZSS stream.', 'Big-endian 16 bitlik bir sözcükle başlayan bloklar: bit 15 açıksa ham byte’lar, kapalıysa LZSS akışı.') },
        ],
        false,
      );
      B.add(p + 4, 4, 'len', t('Offset', 'Ofset'), hx(off), t('Where the file’s bytes start, from the beginning of the archive.', 'Dosyanın byte’larının arşivin başından itibaren başladığı yer.'));
      if (off + len > b.length) B.bad(true);
      B.add(p + 8, 4, 'len', t('Original size', 'Özgün boyut'), by(size), t('Size of the file once unpacked.', 'Dosyanın açıldıktan sonraki boyutu.'));
      B.add(p + 12, 4, 'len', t('Packed size', 'Paketli boyut'), by(packed), t('Bytes stored in the archive for a compressed file; 0 for a plain one.', 'Sıkıştırılmış dosya için arşivde saklanan byte sayısı; düz dosyada 0.'));
      files.push({ path: dir === '.' ? name : `${dir}\\${name}`, o: off, n: len, lz, size });
      p += ENTRY;
    }
  }
  if (p > b.length) B.short(b.length);

  // file data in offset order; bytes no entry claims are named, not left as gaps
  const data = files.filter((f) => f.n && f.o >= p && f.o < b.length).sort((x, y) => x.o - y.o);
  let end = Math.min(p, b.length);
  if (data.length) B.group(t('File data', 'Dosya verisi'));
  for (const f of data) {
    if (f.o > end) B.add(end, f.o - end, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(f.o - end), t('No directory entry points here.', 'Hiçbir dizin girdisi buraya işaret etmiyor.'));
    const o = Math.max(f.o, end);
    const z = Math.min(f.o + f.n, b.length);
    if (z <= o) continue;
    const text = r.str(o, z - o);
    const val = f.lz ? t(`LZSS, ${f.n} → ${f.size} byte`, `LZSS, ${f.n} → ${f.size} byte`) : /^[\x20-\x7e\t\r\n]*$/.test(text) ? text.trim() : by(z - o);
    B.add(o, z - o, 'dat', f.path, val, f.lz ? t('LZSS-compressed bytes, kept as one field: a 4096-byte ring filled with spaces, writing from 0xFEE; flag bits read low first, set for a literal, clear for a 2-byte back-reference (12-bit offset, length 3-18).', 'Tek alan olarak bırakılan LZSS sıkıştırılmış byte’lar: boşlukla dolu 4096 byte’lık halka, yazma 0xFEE’den başlar; bayrak bitleri alttan okunur, açıksa düz byte, kapalıysa 2 byte’lık geri başvuru (12 bit ofset, uzunluk 3-18).') : t('The file’s bytes, stored as is.', 'Dosyanın olduğu gibi saklanan byte’ları.'));
    if (f.o + f.n > b.length) B.short(b.length);
    end = z;
  }
  if (end < b.length) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(end, b.length - end, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - end), t('Bytes after the last file that no entry points to.', 'Son dosyadan sonra hiçbir girdinin işaret etmediği byte’lar.'));
    B.trailing();
  }
}

/** Directory blocks walked one by one; the rest of the index is one step. */
const TOUR_DIRS = 6;
/** Directory names read one by one; the rest are one step. */
const TOUR_NAMES = 4;

/** The reader's walk: header, every directory name, every directory block with its entries, then the first file's data. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const L = b.length;
  const S: { o: number; n: number; say: string }[] = [];
  /** A step inside the file, or, at or past its end, a sentence added to the step before. */
  const step = (o: number, n: number, say: string) => (o < L ? S.push({ o, n, say }) : S.length && (S.at(-1)!.say += ' ' + say));
  const emit = () => S.forEach((s) => B.step(s.o, s.n, s.say));
  const quote = (s: string) => `“${s}”`;
  const cut = (o: number, need: string, needTr: string) => step(o, L - o, t(
    `The ${need} at ${hx(o)} does not fit: the file ends at ${hx(L)}, so the archive is cut here.`,
    `${hx(o)} konumundaki ${needTr} sığmıyor: dosya ${hx(L)} konumunda bitiyor, arşiv burada kesik.`,
  ));

  if (L < 4) return L && step(0, L, t(`The file is only ${size(t, L)} long: the directory count needs 4.`, `Dosya yalnızca ${size(t, L)} uzunluğunda: dizin sayısı 4 byte ister.`)), emit();
  const dirs = r.u32(0);
  step(0, 4, dirs
    ? t(`Read the directory count at 0, a big-endian u32: ${dirs}. So ${dirs === 1 ? '1 directory name follows' : `${dirs} directory names follow`} the 16-byte header, then ${dirs === 1 ? '1 directory block' : `${dirs} directory blocks`} in the same order.`, `0 konumundaki dizin sayısını oku, big-endian u32: ${dirs}. 16 byte’lık başlıktan sonra ${dirs} dizin adı, ardından aynı sırada ${dirs} dizin bloğu gelir.`)
    : t('Read the directory count at 0, a big-endian u32: 0. The archive lists no directories, so it holds no files.', '0 konumundaki dizin sayısını oku, big-endian u32: 0. Arşivde dizin yok, bu yüzden dosya da yok.'));
  if (L < HDR) return cut(4, 'rest of the 16-byte header', '16 byte’lık başlığın geri kalanı'), emit();
  step(4, 12, t(
    `Pass over Unknown 1 (${hx(r.u32(4))}), Unknown 2 (${hx(r.u32(8))}) and the timestamp (${stamp(r.u32(12))}). The names start right after them at 0x10, whatever they hold.`,
    `Bilinmeyen 1 (${hx(r.u32(4))}), Bilinmeyen 2 (${hx(r.u32(8))}) ve zaman damgasını (${stamp(r.u32(12))}) geç. Adlar, bunlar ne tutarsa tutsun hemen ardından 0x10’da başlar.`,
  ));
  if (!dirs) return emit();

  // directory names, length-prefixed
  let p = HDR;
  const names: string[] = [];
  const one = dirs <= TOUR_NAMES + 1 ? dirs : TOUR_NAMES;
  let rest = 0;
  for (let i = 0; i < dirs; i++) {
    if (i === one) rest = p;
    if (p >= L) return cut(p, `name of directory ${i + 1}`, `${i + 1}. dizinin adı`), emit();
    const n = b[p]!;
    if (p + 1 + n > L) return step(p, L - p, t(`Read the length byte at ${hx(p)}, ${n}: the name needs ${size(t, n)}, but the file ends at ${hx(L)}, inside it.`, `${hx(p)} konumundaki uzunluk byte’ını oku (${n}): ad ${size(t, n)} ister, ama dosya ${hx(L)} konumunda, adın içinde bitiyor.`)), emit();
    const name = r.str(p + 1, n);
    if (i < one) step(p, 1 + n, t(`Read the length byte at ${hx(p)}, ${n}, and the name after it: ${quote(name)}${name === '.' ? ', the archive root' : ''}.`, `${hx(p)} konumundaki uzunluk byte’ını (${n}) ve ardındaki adı oku: ${quote(name)}${name === '.' ? ', arşivin kökü' : ''}.`));
    names.push(name);
    p += 1 + n;
  }
  if (one < dirs) step(rest, p - rest, t(`Read the other ${dirs - one} names the same way, up to ${hx(p)}; the last is ${quote(names.at(-1)!)}.`, `Kalan ${dirs - one} adı aynı şekilde ${hx(p)} konumuna kadar oku; sonuncusu ${quote(names.at(-1)!)}.`));

  // directory blocks: a 16-byte head, then per file a length-prefixed name and four u32
  interface F { name: string; at: number; attr: number; off: number; size: number; packed: number }
  let first: F | undefined;
  let known = false;
  const files: F[] = [];
  let restAt = -1;
  /** Directory whose block the rest-of-index step starts inside, once the first file moved it. */
  let restFrom = -1;
  let restMore = false;
  for (let i = 0; i < names.length; i++) {
    const dir = names[i]!;
    const show = i < TOUR_DIRS;
    if (!show && restAt < 0) restAt = p;
    if (p + 16 > L) {
      if (restAt >= 0) step(restAt, L - restAt, t(`Read the other directory blocks from ${hx(restAt)}: the file ends at ${hx(L)}, inside the block of ${quote(dir)}, so the archive is cut.`, `Kalan dizin bloklarını ${hx(restAt)} konumundan oku: dosya ${hx(L)} konumunda, ${quote(dir)} bloğunun içinde bitiyor, arşiv kesik.`));
      else cut(p, `16-byte block of ${quote(dir)}`, `${quote(dir)} dizininin 16 byte’lık bloğu`);
      return emit();
    }
    const count = r.u32(p);
    if (show) step(p, 16, (i
      ? t(`Read the block of ${quote(dir)} at ${hx(p)}: ${count} ${count === 1 ? 'file' : 'files'}.`, `${hx(p)} konumundaki ${quote(dir)} bloğunu oku: ${count} dosya.`)
      : t(`Read the block of the first directory, ${quote(dir)}, at ${hx(p)}: a file count of ${count}, then ${hx(r.u32(p + 4))}, ${hx(r.u32(p + 8))} and a timestamp.`, `İlk dizin ${quote(dir)} için ${hx(p)} konumundaki bloğu oku: dosya sayısı ${count}, ardından ${hx(r.u32(p + 4))}, ${hx(r.u32(p + 8))} ve bir zaman damgası.`)
        + (r.u32(p + 8) === ENTRY ? t(' 0x10 is the 16 bytes of the four values that end each file entry.', ' 0x10, her dosya girdisini bitiren dört değerin 16 byte’ıdır.') : t(' Known archives hold 0x10 in the third word, the size of the four values that end each file entry.', ' Bilinen arşivler üçüncü sözcükte 0x10 tutar: her dosya girdisini bitiren dört değerin boyutu.')))
      + (count ? '' : t(' This directory is empty.', ' Bu dizin boş.')));
    p += 16;
    const start = p;
    const here: F[] = [];
    for (let k = 0; k < count; k++) {
      const n = p < L ? b[p]! : 0;
      if (p + 1 + n + ENTRY > L) {
        if (show || restAt < 0) step(p, L - p, t(`Read entry ${k + 1} of ${count} in ${quote(dir)} at ${hx(p)}: it needs ${size(t, 1 + n + ENTRY)}, but the file ends at ${hx(L)}, so the archive is cut.`, `${quote(dir)} içindeki ${count} girdiden ${k + 1}. girdiyi ${hx(p)} konumunda oku: ${size(t, 1 + n + ENTRY)} ister, ama dosya ${hx(L)} konumunda bitiyor, arşiv kesik.`));
        else step(restAt, L - restAt, t(`Read the other directory blocks from ${hx(restAt)}: the file ends at ${hx(L)}, inside an entry of ${quote(dir)}, so the archive is cut.`, `Kalan dizin bloklarını ${hx(restAt)} konumundan oku: dosya ${hx(L)} konumunda, ${quote(dir)} dizininin bir girdisinin içinde bitiyor, arşiv kesik.`));
        return emit();
      }
      const q = p + 1 + n;
      const f: F = { name: dir === '.' ? r.str(p + 1, n) : `${dir}\\${r.str(p + 1, n)}`, at: p, attr: r.u32(q), off: r.u32(q + 4), size: r.u32(q + 8), packed: r.u32(q + 12) };
      if (!first) {
        first = f;
        if (restAt >= 0) {
          step(restAt, p - restAt, t(`Read the ${i - TOUR_DIRS ? `next ${i - TOUR_DIRS === 1 ? 'directory block the same way, an empty one' : `${i - TOUR_DIRS} directory blocks the same way, all empty`}, then the ` : ''}block of ${quote(dir)} at ${hx(p - 16)}: ${count} ${count === 1 ? 'file' : 'files'}.`, `${i - TOUR_DIRS ? `Sonraki ${i - TOUR_DIRS === 1 ? 'boş dizin bloğunu' : `${i - TOUR_DIRS} boş dizin bloğunu`} aynı şekilde oku; ardından ` : ''}${hx(p - 16)} konumundaki ${quote(dir)} bloğunu oku: ${count} dosya.`));
          restAt = q + ENTRY;
          restFrom = i;
          restMore = count > 1;
        }
        const m = mode(f.attr);
        known = f.attr === 0 || [0x10, 0x20, 0x40].includes(f.attr & 0xf0);
        step(p, 1 + n, t(`Read the first file entry at ${hx(p)}: the length byte, ${n}, and the name ${quote(r.str(p + 1, n))}.`, `${hx(p)} konumundaki ilk dosya girdisini oku: uzunluk byte’ı (${n}) ve ${quote(r.str(p + 1, n))} adı.`));
        step(q, 4, t(`Read its attributes at ${hx(q)}: ${hx(f.attr)}. `, `${hx(q)} konumundaki özniteliklerini oku: ${hx(f.attr)}. `) + (
          !known ? t(`Bits 4-7 hold ${hx(f.attr & 0xf0)}, which names no storage mode the format defines.`, `Bit 4-7 ${hx(f.attr & 0xf0)} tutuyor; bu, biçimin tanımladığı bir saklama kipi değil.`)
          : m === 0x20 ? t('0x20: plain, the bytes are stored as is.', '0x20: düz, byte’lar olduğu gibi saklanır.')
          : m === 0x40 ? t('0x40: LZSS blocks, each led by a big-endian 16-bit word.', '0x40: her biri big-endian 16 bitlik bir sözcükle başlayan LZSS blokları.')
          : t(`${f.attr ? '0x10' : 'A zero word means 0x10'}: one LZSS stream.`, `${f.attr ? '0x10' : 'Sıfır sözcük 0x10 demektir'}: tek bir LZSS akışı.`))
          + (known && f.attr & ~0xf0 ? t(` Bits outside 4-7 are also set (${hx(f.attr & ~0xf0)}); the format does not define them.`, ` Bit 4-7 dışında da bitler açık (${hx(f.attr & ~0xf0)}); biçim bunları tanımlamaz.`) : ''));
        step(q + 4, 4, t(`Read the offset at ${hx(q + 4)}: ${hx(f.off)}, from the start of the archive.`, `${hx(q + 4)} konumundaki ofseti oku: arşivin başından ${hx(f.off)}.`) + (f.off >= L ? t(` That is at or past the end of the file at ${hx(L)}.`, ` Bu, dosyanın ${hx(L)} konumundaki sonunda ya da ötesinde.`) : ''));
        step(q + 8, 8, m === 0x20
          ? t(`Read the original size, ${size(t, f.size)}, and the packed size, ${f.packed}: a plain file stores its ${size(t, f.size)} as is, ${hx(f.off)} to ${hx(f.off + f.size)}.`, `Özgün boyutu (${size(t, f.size)}) ve paketli boyutu (${f.packed}) oku: düz dosya ${size(t, f.size)}’ını olduğu gibi saklar, ${hx(f.off)} ile ${hx(f.off + f.size)} arası.`)
          : t(`Read the original size, ${size(t, f.size)}, and the packed size, ${size(t, f.packed)}: the archive stores ${size(t, f.packed)}, ${hx(f.off)} to ${hx(f.off + f.packed)}, that unpack to ${size(t, f.size)}.`, `Özgün boyutu (${size(t, f.size)}) ve paketli boyutu (${size(t, f.packed)}) oku: arşiv ${hx(f.off)} ile ${hx(f.off + f.packed)} arasında ${size(t, f.packed)} saklar, açılınca ${size(t, f.size)} olur.`));
      } else here.push(f);
      files.push(f);
      p = q + ENTRY;
    }
    if (show && here.length) {
      const o = here[0]!.at;
      const plain = here.filter((f) => mode(f.attr) === 0x20).length;
      const list = here.slice(0, 3).map((f) => f.name.slice(f.name.lastIndexOf('\\') + 1)).join(', ') + (here.length > 3 ? t(` and ${here.length - 3} more`, ` ve ${here.length - 3} tane daha`) : '');
      step(o, p - o, t(`Read the ${o === start ? '' : 'other '}${here.length === 1 ? 'entry' : `${here.length} entries`} of ${quote(dir)} the same way, up to ${hx(p)}: ${list}; ${plain} plain, ${here.length - plain} packed.`, `${quote(dir)} dizininin ${o === start ? '' : 'kalan '}${here.length} girdisini aynı şekilde ${hx(p)} konumuna kadar oku: ${list}; ${plain} düz, ${here.length - plain} paketli.`));
    }
  }
  if (restAt >= 0 && p > restAt) step(restAt, p - restAt, restFrom < 0
    ? t(`Read the other ${names.length - TOUR_DIRS} directory blocks the same way, up to ${hx(p)}.`, `Kalan ${names.length - TOUR_DIRS} dizin bloğunu aynı şekilde ${hx(p)} konumuna kadar oku.`)
    : t(`Read the rest of the index the same way, up to ${hx(p)}: ${restMore ? `the other entries of ${quote(names[restFrom]!)} and ` : ''}${names.length - restFrom - 1} more directory ${names.length - restFrom - 1 === 1 ? 'block' : 'blocks'}.`, `Dizin bilgisinin kalanını aynı şekilde ${hx(p)} konumuna kadar oku: ${restMore ? `${quote(names[restFrom]!)} dizininin kalan girdileri ve ` : ''}${names.length - restFrom - 1} dizin bloğu daha.`));
  S.at(-1)!.say += t(` The index ends at ${hx(p)}: ${files.length} ${files.length === 1 ? 'file' : 'files'} in ${names.length} ${names.length === 1 ? 'directory' : 'directories'}.`, ` Dizin bilgisi ${hx(p)} konumunda biter: ${names.length} dizinde ${files.length} dosya.`);
  if (!first) return emit();

  // the first file's data
  const f = first;
  const m = mode(f.attr);
  const len = m === 0x20 ? f.size : f.packed;
  const end = f.off + len;
  const tail = end > L ? t(` The file ends at ${hx(L)}: only ${size(t, L - f.off)} of them are here.`, ` Dosya ${hx(L)} konumunda bitiyor: yalnızca ${size(t, L - f.off)} burada.`) : '';
  if (f.off >= L || !len) step(L, 0, len
    ? t(`${f.name} would start at ${hx(f.off)}, at or past the end of the file at ${hx(L)}: its data is missing.`, `${f.name} ${hx(f.off)} konumunda başlamalı, ama bu dosyanın ${hx(L)} konumundaki sonunda ya da ötesinde: verisi yok.`)
    : t(`${f.name} stores no bytes: there is no data to read.`, `${f.name} hiç byte saklamıyor: okunacak veri yok.`));
  else if (m === 0x20) {
    const text = r.str(f.off, Math.min(len, L - f.off, 64));
    const show = /^[\x20-\x7e\t\r\n]*$/.test(text) && text.trim() ? `: “${text.trim()}${Math.min(len, L - f.off) > 64 ? '…' : ''}”` : '';
    step(f.off, len, t(`Jump to ${hx(f.off)}, the offset of ${f.name}, and read its ${size(t, f.size)} as stored${show}.`, `${f.name} dosyasının ofsetindeki ${hx(f.off)} konumuna atla ve ${size(t, f.size)}’ını olduğu gibi oku${show}.`) + tail);
  } else if (m === 0x40 && known) {
    const w = f.off + 2 <= L && len >= 2 ? r.u16(f.off) : -1;
    if (w < 0) step(f.off, len, t(`Jump to ${hx(f.off)}, the offset of ${f.name}: its ${size(t, len)} are too few for a 2-byte block word.`, `${f.name} dosyasının ofsetindeki ${hx(f.off)} konumuna atla: ${size(t, len)} 2 byte’lık blok sözcüğü için çok az.`) + tail);
    else {
      const k = w & 0x7fff;
      step(f.off, 2, t(`Jump to ${hx(f.off)}, the offset of ${f.name}, and read the first block word: ${hx(w)}. Bit 15 is ${w & 0x8000 ? 'set' : 'clear'}, and the low 15 bits give ${size(t, k)} of input after the word, ${w & 0x8000 ? 'stored as is' : 'one LZSS stream'}.`, `${f.name} dosyasının ofsetindeki ${hx(f.off)} konumuna atla ve ilk blok sözcüğünü oku: ${hx(w)}. Bit 15 ${w & 0x8000 ? 'açık' : 'kapalı'}; alttaki 15 bit, sözcükten sonra gelen ${k.toLocaleString('tr')} byte’lık girdiyi verir: ${w & 0x8000 ? 'olduğu gibi saklanmış' : 'tek bir LZSS akışı'}.`));
      // the other blocks, walked by their words only; each step moves at least 2 bytes
      let q = f.off + 2 + k, stored = 0, lz = 0;
      const z = Math.min(end, L);
      if (k) step(f.off + 2, k, w & 0x8000
        ? t(`Copy those ${size(t, k)} from ${hx(f.off + 2)} to ${hx(f.off + 2 + k)} as they are.`, `Bu ${size(t, k)}’ı ${hx(f.off + 2)} ile ${hx(f.off + 2 + k)} arasından olduğu gibi kopyala.`)
        : t(`Decode those ${size(t, k)}, ${hx(f.off + 2)} to ${hx(f.off + 2 + k)}, as LZSS; this page does not unpack them.`, `Bu ${size(t, k)}, ${hx(f.off + 2)} ile ${hx(f.off + 2 + k)} arası, LZSS olarak çözülür; bu sayfa onları açmaz.`));
      const o = q;
      while (q + 2 <= z) {
        const v = r.u16(q);
        v & 0x8000 ? stored++ : lz++;
        q += 2 + (v & 0x7fff);
      }
      const where = q === end ? t(`, ending exactly at the packed end, ${hx(end)}`, `; paketli sonda, ${hx(end)} konumunda tam olarak biter`)
        : q > end ? t(`; the last one runs past the packed end at ${hx(end)} to ${hx(q)}`, `; sonuncusu ${hx(end)} konumundaki paketli sonu aşıp ${hx(q)} konumuna gider`)
        : q + 2 > end ? t(`; ${size(t, end - q)} before the packed end at ${hx(end)} are too few for another word`, `; ${hx(end)} konumundaki paketli sondan önce kalan ${size(t, end - q)} bir sözcük daha için yetmez`)
        : '';
      if (stored + lz) step(o, Math.min(q, z) - o, t(`Read the other ${stored + lz === 1 ? 'block' : `${stored + lz} blocks`} the same way: ${stored} stored, ${lz} LZSS${where}.`, `Kalan ${stored + lz} bloğu aynı şekilde oku: ${stored} saklanmış, ${lz} LZSS${where}.`) + tail);
      else {
        const note = q > end ? t(`The first block runs past the packed end at ${hx(end)} to ${hx(q)}.`, `İlk blok ${hx(end)} konumundaki paketli sonu aşıp ${hx(q)} konumuna gider.`)
          : q < end && q + 2 > end ? t(`The ${size(t, end - q)} left before the packed end at ${hx(end)} are too few for another word.`, `${hx(end)} konumundaki paketli sondan önce kalan ${size(t, end - q)} bir sözcük daha için yetmez.`)
          : '';
        if (note || tail) step(L, 0, (note + tail).trim());
      }
    }
  } else step(f.off, len, t(`Jump to ${hx(f.off)}, the offset of ${f.name}: its ${size(t, len)} are ${m === 0x10 && known ? `one LZSS stream that unpacks to ${size(t, f.size)}; this page does not unpack it` : 'in a storage mode the format does not define'}.`, `${f.name} dosyasının ofsetindeki ${hx(f.off)} konumuna atla: ${size(t, len)} ${m === 0x10 && known ? `açılınca ${size(t, f.size)} olan tek bir LZSS akışı; bu sayfa onu açmaz` : 'biçimin tanımlamadığı bir saklama kipinde'}.`) + tail);

  // where the data area ends: the stored bytes that reach furthest
  let last: F | undefined, lastEnd = 0;
  for (const x of files) {
    const e = x.off + (mode(x.attr) === 0x20 ? x.size : x.packed);
    if (e > x.off && x.off < L && e > lastEnd) (last = x, lastEnd = e);
  }
  if (!last) return emit();
  const from = Math.max(lastEnd, p);
  const after = lastEnd === L ? t(', the end of the file.', ', dosyanın sonu.')
    : lastEnd > L ? t(`; the file ends at ${hx(L)}, inside it.`, `; dosya ${hx(L)} konumunda, onun içinde bitiyor.`)
    : (from > lastEnd ? t(`, before the index ends at ${hx(p)}`, `; bu, dizin bilgisinin bittiği ${hx(p)} konumundan önce`) : '')
      + (from === L ? t(', the end of the file.', ', dosyanın sonu.') : t(`; the ${size(t, L - from)} after ${from > lastEnd ? 'the index' : 'it'}, up to ${hx(L)}, belong to no entry.`, `; ${from > lastEnd ? 'dizin bilgisinden' : 'ondan'} sonraki ${size(t, L - from)}, ${hx(L)} konumuna kadar, hiçbir girdiye ait değil.`));
  if (last === f) step(L, 0, t(`No other entry’s data reaches further: it ends at ${hx(lastEnd)}`, `Hiçbir girdinin verisi daha ileri gitmez: ${hx(lastEnd)} konumunda biter`) + after);
  else step(last.off, lastEnd - last.off, t(`The data that reaches furthest is ${last.name}, at ${hx(last.off)}, ending at ${hx(lastEnd)}`, `En ileri giden veri ${last.name}: ${hx(last.off)} konumunda başlar, ${hx(lastEnd)} konumunda biter`) + after);
  emit();
}
