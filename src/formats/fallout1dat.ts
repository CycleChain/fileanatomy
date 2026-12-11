import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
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
