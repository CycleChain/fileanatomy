import { H2, at, by, crc32, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/listing';
import { ENTRIES_MAX, held } from '../core/listing';
import type { T } from '../core/i18n';
import type { Bit, Builder } from '../core/model';
import { size } from '../core/model';

const SIG5 = 'Rar!\x1a\x07\x01\x00';
const SIG4 = 'Rar!\x1a\x07\x00';
const MAX_BLOCKS = 20_000;

export const rarMatch = (b: Uint8Array) => at(b, 0, SIG5) || at(b, 0, SIG4);

const TYPES5 = (t: T): Record<number, string> => ({
  1: t('Main archive header', 'Ana arşiv başlığı'), 2: t('File header', 'Dosya başlığı'), 3: t('Service header', 'Hizmet başlığı'),
  4: t('Encryption header', 'Şifreleme başlığı'), 5: t('End of archive', 'Arşiv sonu'),
});
const TYPES4: Record<number, string> = { 0x72: 'Marker', 0x73: 'Main header', 0x74: 'File header', 0x75: 'Comment', 0x76: 'Old authenticity', 0x77: 'Subblock', 0x78: 'Recovery record', 0x79: 'Authenticity', 0x7a: 'Service header', 0x7b: 'End of archive' };
const METHODS = ['store', 'fastest', 'fast', 'normal', 'good', 'best'];
const OS5 = ['Windows', 'Unix'];

/** Dictionary size in KB from a RAR 5 compression info: bits 10-14 give 128 KB × 2^N; algorithm version 1 adds bits 15-19 thirty-seconds of that (rarlab technote). */
const dictKB = (comp: number) => 128 * 2 ** ((comp >> 10) & 31) * ((comp & 63) === 1 ? 1 + ((comp >> 15) & 31) / 32 : 1);

/** The Unicode form of a RAR 4 name: a high byte, then groups of four 2-bit codes, each followed by the bytes of its characters. */
function unicode4(oem: Uint8Array, enc: Uint8Array) {
  const high = (enc[0] ?? 0) << 8;
  const out: number[] = [];
  let p = 1;
  for (let codes = 0, left = 0; p < enc.length; codes <<= 2, left--) {
    if (!left) {
      codes = enc[p++]!;
      left = 4;
      if (p >= enc.length) break;
    }
    const c = (codes >> 6) & 3;
    const x = enc[p++]!;
    if (c === 0) out.push(x);
    else if (c === 1) out.push(high | x);
    else if (c === 2) {
      if (p < enc.length) out.push(x | (enc[p++]! << 8));
    } else {
      // a run taken from the same place of the plain name; the correction moves it into the high byte's page
      const fix = x & 0x80 ? enc[p++] ?? 0 : -1;
      for (let n = (x & 0x7f) + 2; n > 0 && out.length < oem.length; n--) {
        const o = oem[out.length]!;
        out.push(fix < 0 ? o : high | ((o + fix) & 255));
      }
    }
  }
  let s = '';
  for (let i = 0; i < out.length; i += 4096) s += String.fromCharCode(...out.slice(i, i + 4096));
  return s;
}

/** RAR5 common header flags (rarlab technote, “General archive block format”). */
const HEAD5 = (t: T): Bit[] => [
  { at: 0, name: t('Extra area', 'Ek alan'), desc: t('An extra area size follows and the header ends with an extra area.', 'Ardından ek alan boyutu gelir ve başlık bir ek alanla biter.') },
  { at: 1, name: t('Data area', 'Veri alanı'), desc: t('A data size follows and data comes after the header.', 'Ardından veri boyutu gelir ve başlıktan sonra veri bulunur.') },
  { at: 2, name: t('Skip if unknown', 'Bilinmiyorsa atla'), desc: t('Blocks of an unknown type with this flag are skipped when updating.', 'Bu bayraklı bilinmeyen türde bloklar güncellemede atlanır.') },
  { at: 3, name: t('Continued from previous volume', 'Önceki ciltten devam'), desc: t('The data area starts in the previous volume.', 'Veri alanı önceki ciltte başlar.') },
  { at: 4, name: t('Continues in next volume', 'Sonraki ciltte devam'), desc: t('The data area continues in the next volume.', 'Veri alanı sonraki ciltte sürer.') },
  { at: 5, name: t('Depends on preceding file', 'Önceki dosyaya bağlı'), desc: t('The block depends on the preceding file block.', 'Blok önceki dosya bloğuna bağlı.') },
  { at: 6, name: t('Preserve child block', 'Alt bloğu koru'), desc: t('Keep this block if its host block is modified.', 'Ana blok değişirse bu blok korunur.') },
];

/** RAR 1.5–4 HEAD_FLAGS by block type (technote.txt of RAR 3.x/4.x). */
const FLAGS4 = (t: T, type: number): Bit[] => {
  const long = { at: 15, name: t('Long block', 'Uzun blok'), desc: t('ADD_SIZE follows the header: the block carries data.', 'Başlıktan sonra ADD_SIZE gelir: blok veri taşır.') };
  const skip = { at: 14, name: t('Skip if unknown', 'Bilinmiyorsa atla'), desc: t('Old RAR versions may skip this block without an error.', 'Eski RAR sürümleri bu bloğu hatasız atlayabilir.') };
  if (type === 0x73) return [
    { at: 0, name: t('Volume', 'Cilt'), desc: t('Part of a multi-volume archive.', 'Çok ciltli bir arşivin parçası.') },
    { at: 1, name: t('Archive comment', 'Arşiv yorumu'), desc: t('A comment is present.', 'Yorum var.') },
    { at: 2, name: t('Locked', 'Kilitli'), desc: t('The archive must not be modified.', 'Arşiv değiştirilmemeli.') },
    { at: 3, name: t('Solid', 'Katı'), desc: t('Files share one compression stream.', 'Dosyalar tek sıkıştırma akışını paylaşır.') },
    { at: 4, name: t('New volume naming', 'Yeni cilt adlandırma'), desc: t('Volumes are named name.partN.rar.', 'Ciltler ad.partN.rar diye adlandırılır.') },
    { at: 5, name: t('Authenticity information', 'Özgünlük bilgisi'), desc: t('An authenticity verification is present.', 'Özgünlük doğrulaması var.') },
    { at: 6, name: t('Recovery record', 'Kurtarma kaydı'), desc: t('A recovery record is present.', 'Kurtarma kaydı var.') },
    { at: 7, name: t('Encrypted headers', 'Şifreli başlıklar'), desc: t('Block headers are encrypted.', 'Blok başlıkları şifreli.') },
    { at: 8, name: t('First volume', 'İlk cilt'), desc: t('The first volume of a set (RAR 3.0 and later).', 'Bir kümenin ilk cildi (RAR 3.0 ve sonrası).') },
    skip, long,
  ];
  if (type === 0x74) return [
    { at: 0, name: t('Continued from previous volume', 'Önceki ciltten devam'), desc: t('The file starts in the previous volume.', 'Dosya önceki ciltte başlar.') },
    { at: 1, name: t('Continues in next volume', 'Sonraki ciltte devam'), desc: t('The file continues in the next volume.', 'Dosya sonraki ciltte sürer.') },
    { at: 2, name: t('Encrypted', 'Şifreli'), desc: t('The file data is encrypted with a password.', 'Dosya verisi parolayla şifreli.') },
    { at: 3, name: t('File comment', 'Dosya yorumu'), desc: t('A file comment is present.', 'Dosya yorumu var.') },
    { at: 4, name: t('Solid', 'Katı'), desc: t('Uses the dictionary of the previous files.', 'Önceki dosyaların sözlüğünü kullanır.') },
    { at: 5, w: 3, name: t('Dictionary', 'Sözlük'), desc: t('Dictionary size; 7 marks a directory.', 'Sözlük boyutu; 7 dizini gösterir.'), vals: { 0: '64 KB', 1: '128 KB', 2: '256 KB', 3: '512 KB', 4: '1 MB', 5: '2 MB', 6: '4 MB', 7: t('directory', 'dizin') } },
    { at: 8, name: t('Large file', 'Büyük dosya'), desc: t('High 32 bits of both sizes follow.', 'İki boyutun üst 32 biti gelir.') },
    { at: 9, name: t('Unicode name', 'Unicode ad'), desc: t('The name holds an encoded Unicode form after a zero byte.', 'Ad, sıfır byte’tan sonra kodlanmış bir Unicode biçimi taşır.') },
    { at: 10, name: t('Salt', 'Tuz'), desc: t('An 8-byte encryption salt follows the name.', 'Addan sonra 8 byte’lık şifreleme tuzu gelir.') },
    { at: 11, name: t('Version', 'Sürüm'), desc: t('The name carries a file version number.', 'Ad bir dosya sürüm numarası taşır.') },
    { at: 12, name: t('Extended time', 'Genişletilmiş zaman'), desc: t('An extended time field follows.', 'Genişletilmiş zaman alanı gelir.') },
    skip, long,
  ];
  if (type === 0x7b) return [
    { at: 0, name: t('Next volume', 'Sonraki cilt'), desc: t('The archive continues in another volume.', 'Arşiv başka bir ciltte devam eder.') },
    { at: 1, name: t('Data CRC', 'Veri CRC’si'), desc: t('A CRC-32 of the archive data follows.', 'Arşiv verisinin CRC-32’si gelir.') },
    { at: 2, name: t('Reserved space', 'Ayrılmış alan'), desc: t('7 bytes are reserved for the record at the end of a recovery volume (REV file).', 'Kurtarma cildinin (REV dosyası) sonundaki kayıt için 7 byte ayrılmış.') },
    { at: 3, name: t('Volume number', 'Cilt numarası'), desc: t('A volume number follows.', 'Cilt numarası gelir.') },
    skip, long,
  ];
  return [skip, long];
};

/** RAR5 main archive flags. */
const MAIN5 = (t: T): Bit[] => [
  { at: 0, name: t('Volume', 'Cilt'), desc: t('The archive is one volume of a multi-volume set.', 'Arşiv çok ciltli bir kümenin bir cildi.') },
  { at: 1, name: t('Volume number field', 'Cilt numarası alanı'), desc: t('A volume number follows; absent in the first volume.', 'Ardından cilt numarası gelir; ilk ciltte yoktur.') },
  { at: 2, name: t('Solid', 'Katı'), desc: t('Files are compressed as one stream, each using the dictionary of the ones before.', 'Dosyalar tek akış olarak sıkıştırılır; her biri öncekilerin sözlüğünü kullanır.') },
  { at: 3, name: t('Recovery record', 'Kurtarma kaydı'), desc: t('A recovery record is present.', 'Kurtarma kaydı var.') },
  { at: 4, name: t('Locked', 'Kilitli'), desc: t('The archive must not be modified.', 'Arşiv değiştirilmemeli.') },
];

/** RAR5 file and service header flags. */
const FILE5 = (t: T): Bit[] => [
  { at: 0, name: t('Directory', 'Dizin'), desc: t('The entry is a directory and has no data.', 'Kayıt bir dizin ve verisi yok.') },
  { at: 1, name: t('Modification time', 'Değişiklik zamanı'), desc: t('A 32-bit Unix modification time follows.', 'Ardından 32 bit Unix değişiklik zamanı gelir.') },
  { at: 2, name: 'CRC32', desc: t('A CRC-32 of the unpacked data follows.', 'Ardından açılmış verinin CRC-32’si gelir.') },
  { at: 3, name: t('Size unknown', 'Boyut bilinmiyor'), desc: t('The unpacked size is not known; extract until the end of data.', 'Açılmış boyut bilinmiyor; veri bitene kadar açılır.') },
];

/** RAR5 vint at o, read before lim: 7 bits per byte, low first, high bit set on every byte but the last. Returns [value, length], or null past lim or ten bytes. */
function vint5(b: Uint8Array, o: number, lim: number): [number, number] | null {
  let v = 0;
  for (let i = 0; i < 10; i++) {
    if (o + i >= lim) return null;
    const x = b[o + i]!;
    v += (x & 0x7f) * 2 ** (7 * i);
    if (!(x & 0x80)) return [v, i + 1];
  }
  return null;
}

/** True when the extra area [p, end) of a RAR5 file header has a record of type `want`: 1 is encryption, 2 a BLAKE2sp hash. */
function extra5(b: Uint8Array, p: number, end: number, want: number) {
  while (p < end) {
    const n = vint5(b, p, end);
    const type = n && vint5(b, p + n[1], end);
    if (!type) return false;
    if (type[0] === want) return true;
    p += n[1] + n[0];
  }
  return false;
}

/** What to say about the data of a file, n bytes at o: only the ones stored without compression can be opened. */
const data = (b: Uint8Array, o: number, n: number, x: { size: number; locked: boolean; split: boolean; store: boolean; crc?: number; blake?: boolean }) =>
  !n ? { no: 'empty' } : x.locked ? { no: 'encrypted' } : x.split ? { no: 'volume' } : !x.store ? { no: 'RAR' } : held(b, 'stored', [[o, n]], x.size < 0 ? n : x.size, x.crc, undefined, x.blake ? { unchecked: 'BLAKE2sp' } : {});

interface V { o: number; n: number; v: number }
/** What block5 read, for the tour: fields by key, the header end and the CRC-32 it computed. */
interface Read5 { f: Partial<Record<string, V>>; hEnd?: number; calc?: number; name?: string }

interface Entry5 extends ArchiveEntry {
  /** End of the block, header and data. */
  end: number;
}

/** One RAR5 block at p; B is optional so the entry listing can reuse it. Returns null at a block that cannot be read. */
function block5(b: Uint8Array, p: number, B: Builder | null, t: T, R?: Read5): { type: number; end: number; file?: Entry5 } | null {
  const r = reader(b, true);
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  if (p + 7 > b.length) return null;
  let q = p + 4;
  const vint = (lim: number) => {
    const x = vint5(b, q, lim);
    if (!x) throw new RangeError('vint');
    q += x[1];
    return x[0];
  };
  const field = (key: string, lim: number, name: string, k: Parameters<Builder['add']>[2] = 'len', fmt: (v: number) => unknown = (v) => v, desc = '', bits?: Bit[]) => {
    const o = q;
    const v = vint(lim);
    if (R) R.f[key] = { o, n: q - o, v };
    add(o, q - o, k, name, fmt(v), desc);
    // a one-byte vint holds the value as is; longer ones spread it over 7-bit groups, so their raw bits do not line up
    if (bits && q - o === 1) B?.bits(bits);
    return v;
  };
  try {
    const crc = r.u32(p);
    const hsize = vint(b.length);
    const hEnd = q + hsize;
    const ok = hEnd <= b.length;
    const calc = ok ? crc32(b, p + 4, hEnd) : crc;
    const good = calc === crc;
    if (R) Object.assign(R, { hEnd, calc }), Object.assign(R.f, { hcrc: { o: p, n: 4, v: crc }, hs: { o: p + 4, n: q - p - 4, v: hsize } });
    add(p, 4, 'chk', t('Header CRC', 'Başlık CRC’si'), `${hx(crc)}${ok ? ' · ' + (good ? t('valid', 'geçerli') : t('mismatch', 'uyuşmuyor')) : ''}`, t('CRC-32 of the header from the size field to its end.', 'Boyut alanından sonuna kadar başlığın CRC-32’si.'));
    if (!good) B?.bad();
    add(p + 4, q - p - 4, 'len', t('Header size', 'Başlık boyutu'), by(hsize), t('Size of the rest of the header, from the type field; a variable-length integer.', 'Tür alanından itibaren başlığın geri kalanının boyutu; değişken uzunluklu tamsayı.'));
    if (!ok) return null;
    const type = field('type', hEnd, t('Header type', 'Başlık türü'), 'sig', (v) => `${v} · ${TYPES5(t)[v] ?? '?'}`);
    const flags = field('flags', hEnd, t('Header flags', 'Başlık bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' extra' : '', v & 2 ? ' data' : '', v & 4 ? ' skip-if-unknown' : '', v & 8 ? ' continued-from' : '', v & 16 ? ' continues-in' : ''].join(''), '', HEAD5(t));
    const extra = flags & 1 ? field('extra', hEnd, t('Extra area size', 'Ek alan boyutu')) : 0;
    const dsize = flags & 2 ? field('dsize', hEnd, t('Data size', 'Veri boyutu'), 'len', by) : 0;
    const bodyEnd = hEnd - extra;
    let file: Entry5 | undefined;
    if (type === 1) {
      field('af', bodyEnd, t('Archive flags', 'Arşiv bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' volume' : '', v & 2 ? ' volume-number' : '', v & 4 ? ' solid' : '', v & 8 ? ' recovery' : '', v & 16 ? ' locked' : ''].join(''), '', MAIN5(t));
    } else if (type === 2 || type === 3) {
      const ff = field('ff', bodyEnd, t('File flags', 'Dosya bayrakları'), 'hdr', (v) => hx(v) + [v & 1 ? ' directory' : '', v & 2 ? ' mtime' : '', v & 4 ? ' crc32' : '', v & 8 ? ' size-unknown' : ''].join(''), '', FILE5(t));
      const size = field('us', bodyEnd, t('Unpacked size', 'Açılmış boyut'), 'len', by);
      field('attr', bodyEnd, t('Attributes', 'Öznitelikler'), 'hdr', (v) => `${hx(v)} · 0${v.toString(8)}`, t('Windows attributes or a Unix mode, depending on the host OS.', 'Ana işletim sistemine göre Windows öznitelikleri ya da Unix kipi.'));
      if (ff & 2 && q + 4 <= bodyEnd) {
        const s = r.u32(q);
        if (R) R.f.mtime = { o: q, n: 4, v: s };
        q = (add(q, 4, 'hdr', t('Modification time', 'Değişiklik zamanı'), `${s} · ${new Date(s * 1000).toISOString().replace('.000Z', 'Z')}`), q + 4);
      }
      const dcrc = ff & 4 && q + 4 <= bodyEnd ? r.u32(q) : undefined;
      if (ff & 4 && q + 4 <= bodyEnd && R) R.f.dcrc = { o: q, n: 4, v: r.u32(q) };
      if (ff & 4 && q + 4 <= bodyEnd) q = (add(q, 4, 'chk', t('Data CRC', 'Veri CRC’si'), hx(r.u32(q)), t('CRC-32 of the unpacked file.', 'Açılmış dosyanın CRC-32’si.')), q + 4);
      const comp = field('comp', bodyEnd, t('Compression', 'Sıkıştırma'), 'hdr', (v) => `v${v & 63}, ${METHODS[(v >> 7) & 7] ?? '?'}${v & 64 ? ', solid' : ''}, dict ${dictKB(v)} KB`, t('Algorithm version, solid flag, method 0 (store) to 5 (best), dictionary size.', 'Algoritma sürümü, katı bayrağı, yöntem 0 (saklama) ile 5 (en iyi) arası, sözlük boyutu.'));
      field('host', bodyEnd, t('Host OS', 'Ana işletim sistemi'), 'hdr', (v) => `${v} · ${OS5[v] ?? '?'}`);
      const nl = field('nl', bodyEnd, t('Name length', 'Ad uzunluğu'));
      if (q + nl > bodyEnd) throw new RangeError('name');
      const name = new TextDecoder().decode(b.subarray(q, q + nl));
      if (R) Object.assign(R, { name }), R.f.name = { o: q, n: nl, v: nl };
      add(q, nl, 'str', type === 2 ? t('Name', 'Ad') : t('Service name', 'Hizmet adı'), name, type === 3 ? t('CMT archive comment, QO quick open, ACL, STM stream, RR recovery record.', 'CMT arşiv yorumu, QO hızlı açma, ACL, STM akış, RR kurtarma kaydı.') : '');
      const o = q;
      q += nl;
      if (type === 2) file = { path: name, size: ff & 8 ? -1 : size, o, dir: (ff & 1) !== 0, end: 0, ...(ff & 1 ? {} : data(b, hEnd, dsize, { size: ff & 8 ? -1 : size, locked: extra5(b, bodyEnd, hEnd, 1), blake: dcrc === undefined && extra5(b, bodyEnd, hEnd, 2), split: (flags & 24) !== 0, store: ((comp >> 7) & 7) === 0, crc: dcrc })) };
    } else if (type === 5) {
      field('ef', bodyEnd, t('End flags', 'Son bayrakları'), 'hdr', (v) => hx(v) + (v & 1 ? t(' · more volumes', ' · başka ciltler var') : ''), '', [
        { at: 0, name: t('Not the last volume', 'Son cilt değil'), desc: t('The archive continues in the next volume.', 'Arşiv sonraki ciltte devam eder.') },
      ]);
    } else if (type === 4) {
      if (R) R.f.enc = { o: q, n: bodyEnd - q, v: 0 };
      add(q, bodyEnd - q, 'hdr', t('Encryption parameters', 'Şifreleme parametreleri'), by(bodyEnd - q), t('Version, flags, KDF count, salt and password check; everything after is encrypted.', 'Sürüm, bayraklar, KDF sayısı, tuz ve parola denetimi; sonrasındaki her şey şifrelidir.'));
      q = bodyEnd;
    }
    if (q < bodyEnd) add(q, bodyEnd - q, 'hdr', t('Other header fields', 'Diğer başlık alanları'), by(bodyEnd - q));
    if (extra) add(bodyEnd, extra, 'dat', t('Extra area', 'Ek alan'), by(extra), t('Records of size, type and data: encryption, hashes (BLAKE2), high-precision times, version, links, owner.', 'Boyut, tür ve veri kayıtları: şifreleme, özetler (BLAKE2), yüksek hassasiyetli zamanlar, sürüm, bağlar, sahip.'));
    const end = Math.min(hEnd + dsize, b.length);
    if (dsize) add(hEnd, end - hEnd, 'dat', type === 2 ? t('File data', 'Dosya verisi') : t('Service data', 'Hizmet verisi'), by(dsize) + (hEnd + dsize > b.length ? t(' · TRUNCATED', ' · KESİK') : ''));
    if (dsize && hEnd + dsize > b.length) B?.bad(true);
    if (file) file.end = end;
    return { type, end, file };
  } catch {
    return null;
  }
}

/** The header CRC of the RAR4 block at p against the CRC-32 of its header, with the mismatches UnRAR accepts (arcread.cpp). */
function crc4(b: Uint8Array, p: number) {
  const r = reader(b, true);
  const type = b[p + 2]!;
  const flags = r.u16(p + 3);
  const hs = r.u16(p + 5);
  const calc = crc32(b, p + 2, p + hs) & 0xffff;
  // old embedded comments are left out of HEAD_CRC, and old authenticity blocks do not set it reliably
  const loose = type === 0x76 || type === 0x79 || (type === 0x73 && !!(flags & 2)) || ((type === 0x74 || type === 0x7a) && !!(flags & 8));
  // the old Unix owners sub-block (UO_HEAD 0x101): its text fields count in HEAD_CRC but not in HEAD_SIZE
  const owners = type === 0x77 && hs >= 13 && r.u16(p + 11) === 0x101;
  // a volume rebuilt from a REV file: that file keeps its own record in the 7 reserved bytes
  const rebuilt = type === 0x7b && (flags & 4) !== 0 && b.subarray(p + hs - 7, p + hs).every((x) => !x);
  const same = calc === r.u16(p);
  return { calc, same, loose, owners, rebuilt, damaged: !same && !loose && !owners && !rebuilt };
}

/** RAR4 block: CRC16, type, flags, header size, then ADD_SIZE when flag 0x8000 is set. */
function block4(b: Uint8Array, p: number, B: Builder | null, t: T): { type: number; end: number; file?: ArchiveEntry; cut?: boolean } | null {
  const r = reader(b, true);
  if (p + 7 > b.length) return null;
  const type = b[p + 2]!;
  const flags = r.u16(p + 3);
  const hsize = r.u16(p + 5);
  if (hsize < 7 || p + hsize > b.length) return null;
  const add = (o: number, n: number, k: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B?.add(o, n, k, name, val, desc);
  const crc = crc4(b, p);
  add(p, 2, 'chk', t('Header CRC', 'Başlık CRC’si'), hx(r.u16(p)) + (crc.same ? ' · ' + t('valid', 'geçerli') : crc.damaged ? ' · ' + t('mismatch', 'uyuşmuyor') : ''), t('Low 16 bits of the CRC-32 of the header from the type byte.', 'Tür byte’ından itibaren başlığın CRC-32’sinin düşük 16 biti.'));
  if (crc.damaged) B?.bad();
  add(p + 2, 1, 'sig', t('Header type', 'Başlık türü'), `${hx(type)} · ${TYPES4[type] ?? '?'}`);
  add(p + 3, 2, 'hdr', t('Header flags', 'Başlık bayrakları'), hx(flags));
  B?.bits(FLAGS4(t, type));
  add(p + 5, 2, 'len', t('Header size', 'Başlık boyutu'), by(hsize));
  let q = p + 7;
  let added = 0;
  let file: ArchiveEntry | undefined;
  if (type === 0x74 && hsize >= 32) {
    const large = (flags & 0x100) !== 0 && hsize >= 40;
    const low = large ? t('This field holds the low 32 bits; the high 32 bits are in “High sizes”.', 'Bu alan düşük 32 biti tutar; üst 32 bit “Yüksek boyutlar” alanındadır.') : '';
    added = r.u32(q) + (large ? r.u32(q + 25) * 2 ** 32 : 0);
    const unpacked = r.u32(q + 4) + (large ? r.u32(q + 29) * 2 ** 32 : 0);
    add(q, 4, 'len', t('Packed size', 'Paketli boyut'), by(added), low);
    add(q + 4, 4, 'len', t('Unpacked size', 'Açılmış boyut'), by(unpacked), low);
    add(q + 8, 1, 'hdr', t('Host OS', 'Ana işletim sistemi'), b[q + 8]);
    add(q + 9, 4, 'chk', t('File CRC', 'Dosya CRC’si'), hx(r.u32(q + 9)));
    add(q + 13, 4, 'hdr', t('DOS time', 'DOS zamanı'), hx(r.u32(q + 13)));
    add(q + 17, 1, 'hdr', t('Unpack version', 'Açma sürümü'), b[q + 17]! / 10);
    add(q + 18, 1, 'hdr', t('Method', 'Yöntem'), `${hx(b[q + 18]!)} · ${METHODS[b[q + 18]! - 0x30] ?? '?'}`);
    const [crc, store] = [r.u32(q + 9), b[q + 18] === 0x30];
    const nl = r.u16(q + 19);
    add(q + 19, 2, 'len', t('Name length', 'Ad uzunluğu'), nl);
    add(q + 21, 4, 'hdr', t('Attributes', 'Öznitelikler'), hx(r.u32(q + 21)));
    q += 25;
    if (large) {
      add(q, 8, 'len', t('High sizes', 'Yüksek boyutlar'), t('upper 32 bits of both sizes', 'iki boyutun üst 32 biti'));
      q += 8;
    }
    const n = Math.min(nl, p + hsize - q);
    const raw = b.subarray(q, q + n);
    const z = raw.indexOf(0); // a zero byte separates the OEM name from its Unicode encoding
    const uni = (flags & 0x200) !== 0 && z >= 0 && z + 1 < raw.length;
    const name = (uni ? unicode4(raw.subarray(0, z), raw.subarray(z + 1)) : new TextDecoder().decode(z >= 0 ? raw.subarray(0, z) : raw)).replace(/\\/g, '/');
    add(q, n, 'str', t('Name', 'Ad'), name, uni ? t('The plain name in the system’s code page, a zero byte, then the same name in a packed Unicode form, which is shown here.', 'Sistemin kod sayfasındaki düz ad, bir sıfır byte’ı, ardından aynı adın paketli Unicode biçimi; burada o gösterilir.') : '');
    const dir = (flags & 0xe0) === 0xe0;
    file = { path: name, size: unpacked, o: q, dir, ...(dir ? {} : data(b, p + hsize, added, { size: unpacked, locked: (flags & 4) !== 0, split: (flags & 3) !== 0, store, crc })) };
    q += n;
  } else if (flags & 0x8000 && hsize >= 11) {
    added = r.u32(q);
    add(q, 4, 'len', t('Added size', 'Ek boyut'), by(added));
    q += 4;
  }
  // the main header's reserved words, a salt, extended times or a comment
  if (q < p + hsize) add(q, p + hsize - q, 'hdr', t('Other header fields', 'Diğer başlık alanları'), by(p + hsize - q));
  const end = Math.min(p + hsize + added, b.length);
  if (added) add(p + hsize, end - (p + hsize), 'dat', type === 0x74 ? t('File data', 'Dosya verisi') : t('Block data', 'Blok verisi'), by(added));
  if (added && p + hsize + added > b.length) B?.bad(true);
  return { type, end: Math.max(end, p + hsize), file, cut: p + hsize + added > b.length };
}

/** True when the blocks before p could be a whole archive from before RAR 3.0, which has no end block: every file needs a version below 2.9 and the last block ends right at the end of the file. */
function before3(b: Uint8Array, seen: Seen[]) {
  const files = seen.filter((s) => s.blk?.file);
  const L = seen.at(-1)?.blk;
  return files.length > 0 && !!L && !L.cut && L.end === b.length && files.every((s) => b[s.p + 24]! < 29);
}

/** True when every header after the block at p is encrypted: a RAR5 encryption header, or a RAR4 main header with flag 0x80. */
const encrypted = (b: Uint8Array, p: number, v5: boolean, type: number) => (v5 ? type === 4 : type === 0x73 && (b[p + 3]! & 0x80) !== 0);

export function rar(b: Uint8Array, B: Builder) {
  const { t } = B;
  const v5 = at(b, 0, SIG5);
  const sl = v5 ? 8 : 7;
  B.group(t('Signature', 'İmza'));
  if (b.length < sl) return;
  B.add(0, sl, 'sig', t('Signature', 'İmza'), v5 ? 'Rar!\\x1A\\x07\\x01\\x00 · RAR 5' : 'Rar!\\x1A\\x07\\x00 · RAR 1.5–4', t('RAR 5 adds a 01 byte before the final 00; older archives use the 7-byte form.', 'RAR 5 son 00’dan önce bir 01 byte’ı ekler; eski arşivler 7 byte’lık biçimi kullanır.'));
  let p = sl;
  let ended = false;
  const T5 = TYPES5(t);
  const seen: Seen[] = [];
  let n = 0;
  for (; p < b.length && n < MAX_BLOCKS; n++) {
    let type = -1;
    if (v5) {
      // the header type sits after the CRC and the header-size vint
      let q = p + 4;
      while (q < b.length && b[q]! & 0x80) q++;
      type = b[q + 1] ?? -1;
      B.group(T5[type] ?? t('Block', 'Blok'));
    } else B.group(TYPES4[b[p + 2] ?? -1] ?? t('Block', 'Blok'));
    const R: Read5 = { f: {} };
    const blk = v5 ? block5(b, p, B, t, R) : block4(b, p, B, t);
    seen.push({ p, R, blk });
    if (!blk || blk.end <= p) break;
    p = blk.end;
    if (encrypted(b, seen[n]!.p, v5, blk.type)) {
      ended = p < b.length; // the rest is encrypted
      break;
    }
    if ((ended = blk.type === (v5 ? 5 : 0x7b))) break;
  }
  // RAR 3.0 and later close every archive with an end-of-archive block; a block cut at the end of the file has no end either
  const old = !v5 && !ended && before3(b, seen);
  if (!ended && (p >= b.length || !(v5 ? block5(b, p, null, t) : block4(b, p, null, t)))) B.short(Math.min(p, b.length), old);
  if (p < b.length) {
    B.group(t('Remaining data', 'Kalan veri'));
    B.add(p, b.length - p, 'dat', t('Unread data', 'Okunmamış veri'), by(b.length - p), t('Encrypted headers, data after the end block, or a block this site cannot read.', 'Şifreli başlıklar, son bloktan sonraki veri ya da bu sitenin okuyamadığı bir blok.'));
  }
  tour(b, B, v5, seen, ended, n >= MAX_BLOCKS, old);
}

interface Seen { p: number; R: Read5; blk: { type: number; end: number; file?: ArchiveEntry; cut?: boolean } | null }

// toLocaleString builds a formatter on every call; the tour formats dozens of numbers per file
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');

/** Blocks spelled out at the start and at the end of the tour; the ones between are summed up in one step. */
const TOUR_HEAD = 3;
const TOUR_TAIL = 2;

/** Records how a RAR reader walks the archive: the signature, then block by block the header CRC and size, the fields, and the data the sizes skip, up to the end of archive block. */
function tour(b: Uint8Array, B: Builder, v5: boolean, seen: Seen[], ended: boolean, capped: boolean, old: boolean) {
  const { t } = B;
  const len = b.length;
  const r = reader(b, true);
  const num = (x: number) => t(EN.format(x), TR.format(x));
  const cut = (s: string) => (s.length > 80 ? s.slice(0, 40) + '…' + s.slice(-30) : s);
  const end = (f: V) => f.o + f.n;
  /** A vint as read: one byte is its value; longer ones are summed from their 7-bit groups. */
  const vt = (f: V) => f.n === 1 ? num(f.v) : `${[...b.subarray(f.o, end(f))].map((x) => H2[x]).join(' ')} = ${[...b.subarray(f.o, end(f))].map((x, i) => (i ? `${x & 127} × ${num(2 ** (7 * i))}` : `${x & 127}`)).join(' + ')} = ${num(f.v)}`;
  /** A flags value with the names of the bits set in it. */
  const fl = (bits: Bit[], v: number) => {
    const on = bits.filter((x) => x.w || (v >> x.at) & 1).map((x) => (x.w ? `${x.name}: ${x.vals?.[(v >> x.at) & ((1 << x.w) - 1)]}` : x.name));
    return hx(v) + (on.length ? ` (${on.join(', ')})` : t(' (none set)', ' (hiçbiri işaretli değil)'));
  };
  const how = (m: number) => t(METHODS[m] ?? 'not defined', ['saklama', 'en hızlı', 'hızlı', 'normal', 'iyi', 'en iyi'][m] ?? 'tanımsız');
  const cutEnd = (o: number) => t(` The file ends at ${hx(len)}, ${size(t, o - len)} short: it is cut, and the archive with it.`, ` Dosya ${hx(len)} konumunda, ${size(t, o - len)} eksik bitiyor: yarıda kesilmiş, arşiv de onunla birlikte.`);
  /** Records a block's steps; one that would start at or past the end of the file is said with the step before it. */
  const flush = (S: [number, number, string][]) => {
    for (let i = S.length - 1; i > 0; i--) if (S[i]![0] >= len) S[i - 1]![2] += ' ' + S.splice(i, 1)[0]![2];
    for (const [o, n, say] of S) B.step(o, n, say);
  };
  const few = (p: number) => B.step(p, len - p, t(
    `At ${hx(p)} the file has ${size(t, len - p)} left, fewer than the 7 bytes of the smallest block header: the archive was cut before its end.`,
    `${hx(p)} konumunda dosyada ${size(t, len - p)} kaldı; en küçük blok başlığının 7 byte’ından az: arşiv sonuna varmadan kesilmiş.`,
  ));

  if (v5) B.step(0, 8, t(
    'Read the 8-byte signature “Rar!” 1A 07 01 00: the 01 before the last byte marks RAR 5, whose headers are mostly vints, variable-length integers of 7 bits per byte, low group first. The first block starts at 0x8.',
    '8 byte’lık imzayı oku: “Rar!” 1A 07 01 00. Son byte’tan önceki 01 RAR 5’i gösterir; başlıkları çoğunlukla vint’lerden, yani byte başına 7 bit taşıyan, düşük grubu önde değişken uzunluklu tamsayılardan oluşur. İlk blok 0x8 konumunda başlar.',
  ) + (seen.length ? '' : t(' The file ends right there: no block follows, so the archive was cut.', ' Dosya tam orada bitiyor: ardından blok gelmiyor, arşiv kesilmiş.')));
  else B.step(0, 7, t(
    `Read the 7-byte signature “Rar!” 1A 07 00: the RAR 1.5 to 4 format, with fixed-width little-endian headers. It is also the marker block: HEAD_CRC ${hx(r.u16(0))}, type ${hx(b[2]!)}, HEAD_SIZE ${r.u16(5)}, so the next block starts at 0x7.`,
    `7 byte’lık imzayı oku: “Rar!” 1A 07 00. Bu, sabit genişlikli little-endian başlıklarıyla RAR 1.5–4 biçimi. İmza aynı zamanda işaret bloğudur: HEAD_CRC ${hx(r.u16(0))}, tür ${hx(b[2]!)}, HEAD_SIZE ${r.u16(5)}; sonraki blok 0x7 konumunda başlar.`,
  ) + (seen.length ? '' : t(' The file ends right there: no block follows, so the archive was cut.', ' Dosya tam orada bitiyor: ardından blok gelmiyor, arşiv kesilmiş.')));

  /** Spells out one RAR 5 block; true when it ends the tour (a cut or unreadable header, cut data, the end or an encryption header). */
  const walk5 = ({ p, R, blk }: Seen): boolean => {
    const { f } = R;
    if (p + 7 > len) return few(p), true;
    const hs = f.hs;
    if (!hs) return B.step(p + 4, len - p - 4, t(
      `The header size at ${hx(p + 4)} is not a valid vint: it does not end within 10 bytes or before the end of the file. This site cannot find the end of the header and stops here.`,
      `${hx(p + 4)} konumundaki başlık boyutu geçerli bir vint değil: 10 byte içinde ya da dosya sonundan önce bitmiyor. Bu site başlığın sonunu bulamaz ve burada durur.`,
    )), true;
    const hEnd = R.hEnd!;
    const crc = f.hcrc!.v;
    B.step(p, 4 + hs.n, t(
      `Read the block at ${hx(p)}: first the header CRC-32, ${hx(crc)}, then the header size at ${hx(hs.o)}, a vint: ${vt(hs)}. The header ends at ${hx(end(hs))} + ${num(hs.v)} = ${hx(hEnd)}.`,
      `${hx(p)} konumundaki bloğu oku: önce başlık CRC-32’si (${hx(crc)}), sonra ${hx(hs.o)} konumundaki başlık boyutu (bir vint): ${vt(hs)}. Başlık ${hx(end(hs))} + ${num(hs.v)} = ${hx(hEnd)} konumunda biter.`,
    ) + (hEnd > len
      ? t(` That is past the end of the file at ${hx(len)}: the header is cut, and the archive with it.`, ` Bu, ${hx(len)} konumundaki dosya sonunun ötesinde: başlık kesilmiş, arşiv de onunla birlikte.`)
      : R.calc === crc
        ? t(` The CRC-32 of the bytes from ${hx(p + 4)} up to there is the same: the header is intact.`, ` ${hx(p + 4)} konumundan oraya kadarki byte’ların CRC-32’si de aynı: başlık sağlam.`)
        : t(` The CRC-32 of the bytes from ${hx(p + 4)} up to there is ${hx(R.calc!)}: they differ, so the header is damaged.`, ` ${hx(p + 4)} konumundan oraya kadarki byte’ların CRC-32’si ${hx(R.calc!)}: eşleşmiyorlar, başlık bozuk.`)));
    if (hEnd > len) return true;
    if (!blk) {
      const from = Math.max(end(hs), ...Object.values(f).map((x) => (x!.o > p ? end(x!) : 0)));
      // the fields must end where the extra area starts, or at the header end
      const lim = hEnd - (f.extra?.v ?? 0);
      return B.step(from < hEnd ? from : hs.o, from < hEnd ? hEnd - from : hs.n, (lim < from
        ? t(`The fields from ${hx(from)} do not fit: the extra area size ${num(f.extra!.v)} leaves no room for them in the header.`, `${hx(from)} konumundan sonraki alanlar sığmıyor: ek alan boyutu ${num(f.extra!.v)}, başlıkta onlara yer bırakmıyor.`)
        : t(`The fields from ${hx(from)} do not fit: a value is not a valid vint, or a value or the name runs past ${hx(lim)}, ${f.extra ? 'where the extra area starts' : 'the end of the header'}.`, `${hx(from)} konumundan sonraki alanlar sığmıyor: bir değer geçerli bir vint değil ya da bir değer veya ad, ${hx(lim)} konumundaki ${f.extra ? 'ek alan başlangıcını' : 'başlık sonunu'} aşıyor.`))
        + t(' The header is damaged and this site stops reading.', ' Başlık bozuk; bu site okumayı burada bırakır.')), true;
    }

    const S: [number, number, string][] = [];
    const type = f.type!.v;
    const { extra, dsize } = f;
    const last = dsize ?? extra ?? f.flags!;
    // the extra records are read first: an encryption record changes what the data area holds
    let enc = false;
    let xs: [number, number, string] | undefined;
    if (extra && extra.v > 0) {
      const from = hEnd - extra.v;
      const XR: Record<number, string> = type === 1 ? { 1: t('locator', 'konum göstergesi'), 2: t('metadata', 'üst veri') } : { 1: t('encryption', 'şifreleme'), 2: t('file hash', 'dosya özeti'), 3: t('file time', 'dosya zamanı'), 4: t('file version', 'dosya sürümü'), 5: t('redirection', 'yönlendirme'), 6: t('Unix owner', 'Unix sahibi'), 7: t('service data', 'hizmet verisi') };
      const list: string[] = [];
      let q = from;
      let count = 0;
      let bad = -1;
      while (q < hEnd && count < 4096) {
        const sz = vint5(b, q, hEnd);
        const ty = sz && sz[0] > 0 && q + sz[1] + sz[0] <= hEnd ? vint5(b, q + sz[1], q + sz[1] + sz[0]) : null;
        if (!sz || !ty) { bad = q; break; }
        if (type !== 1 && ty[0] === 1) enc = true;
        if (count++ < 6) list.push(t(`type ${ty[0]} (${XR[ty[0]] ?? 'unknown'}), size ${num(sz[0])}`, `tür ${ty[0]} (${XR[ty[0]] ?? 'bilinmiyor'}), boyut ${num(sz[0])}`));
        q += sz[1] + sz[0];
      }
      if (from >= end(last)) xs = [from, extra.v, t(
        `The extra area at ${hx(from)} holds ${num(count)} record${count === 1 ? '' : 's'}${count ? ': ' + list.join('; ') : ''}${count > list.length ? `; and ${num(count - list.length)} more` : ''}.`,
        `${hx(from)} konumundaki ek alan ${num(count)} kayıt tutar${count ? ': ' + list.join('; ') : ''}${count > list.length ? `; ${num(count - list.length)} kayıt daha` : ''}.`,
      ) + (bad >= 0 ? t(` The record at ${hx(bad)} has no valid size or type, or runs past the end of the header: the extra area is damaged.`, ` ${hx(bad)} konumundaki kaydın geçerli boyutu ya da türü yok, ya da başlık sonunu aşıyor: ek alan bozuk.`) : '')];
    }
    S.push([f.type!.o, end(last) - f.type!.o, t(`Header type ${num(type)}: `, `Başlık türü ${num(type)}: `) + (TYPES5(t)[type] ?? t('not a type RAR 5 defines, so this site reads only its sizes', 'RAR 5’in tanımladığı bir tür değil; bu site yalnızca boyutlarını okur')) + t(`. Header flags ${fl(HEAD5(t), f.flags!.v)}.`, `. Başlık bayrakları ${fl(HEAD5(t), f.flags!.v)}.`)
      + (extra ? t(` Extra area size ${vt(extra)}: the last ${size(t, extra.v)} of the header hold extra records.`, ` Ek alan boyutu ${vt(extra)}: başlığın son ${size(t, extra.v)}’ı ek kayıtları tutar.`) : '')
      + (dsize ? t(` Data size ${vt(dsize)}: that many bytes follow the header.`, ` Veri boyutu ${vt(dsize)}: başlıktan sonra bu kadar byte gelir.`) : '')]);

    const ff = f.ff?.v ?? 0;
    const comp = f.comp?.v ?? 0;
    const method = (comp >> 7) & 7;
    const dict = dictKB(comp);
    if (type === 1 && f.af) S.push([f.af.o, f.af.n, t(`Archive flags ${fl(MAIN5(t), f.af.v)}.`, `Arşiv bayrakları ${fl(MAIN5(t), f.af.v)}.`)]);
    else if ((type === 2 || type === 3) && f.ff && f.attr && f.comp && f.host && f.name) {
      const tail = f.dcrc ?? f.mtime ?? f.attr;
      const at = f.attr.v;
      const time = f.mtime ? new Date(f.mtime.v * 1000).toISOString().replace('T', ' ').replace('.000Z', ' UTC') : '';
      S.push([f.ff.o, end(tail) - f.ff.o, t(`File flags ${fl(FILE5(t), ff)}.`, `Dosya bayrakları ${fl(FILE5(t), ff)}.`)
        + (ff & 8 ? t(' Unpacked size unknown', ' Açılmış boyut bilinmiyor') : t(' Unpacked size ', ' Açılmış boyut ') + (f.us!.n === 1 ? size(t, f.us!.v) : t(`${vt(f.us!)} bytes`, `${vt(f.us!)} byte`)))
        + t(`, attributes ${vt(f.attr)}${f.attr.n > 1 ? ` = ${hx(at)}` : ''}`, `, öznitelikler ${vt(f.attr)}${f.attr.n > 1 ? ` = ${hx(at)}` : ''}`)
        + (f.mtime ? t(`, modified ${time}`, `, değişiklik zamanı ${time}`) : '')
        + (f.dcrc ? t(`, data CRC-32 ${hx(f.dcrc.v)}`, `, veri CRC-32’si ${hx(f.dcrc.v)}`) : '') + '.']);
      S.push([f.comp.o, f.comp.n, t(
        `Compression info ${vt(f.comp)}${f.comp.n > 1 ? ` = ${hx(comp)}` : ''}: algorithm version ${comp & 63}, method ${method} (${how(method)}), dictionary ${num(dict)} KB.${comp & 64 ? ' The solid bit is set: unpacking goes on from the stream of the file before.' : ''}`,
        `Sıkıştırma bilgisi ${vt(f.comp)}${f.comp.n > 1 ? ` = ${hx(comp)}` : ''}: algoritma sürümü ${comp & 63}, yöntem ${method} (${how(method)}), sözlük ${num(dict)} KB.${comp & 64 ? ' Katı biti dolu: açma, önceki dosyanın akışından devam eder.' : ''}`,
      ) + (type === 2 && !(ff & 1) && !enc ? (method === 0 ? t(' Method 0 stores the file: its data area holds the bytes as they are.', ' Yöntem 0 dosyayı saklar: veri alanı byte’ları olduğu gibi tutar.') : t(' The data area holds the file packed.', ' Veri alanı dosyayı paketlenmiş tutar.')) : '')]);
      const host = f.host.v;
      const name = `“${cut(R.name ?? '')}”`;
      S.push([f.host.o, end(f.name) - f.host.o, t(`Host OS ${host} (${OS5[host] ?? 'unknown'})`, `Ana işletim sistemi ${host} (${OS5[host] ?? 'bilinmiyor'})`)
        + (host === 1 ? t(`, so the attributes are a Unix mode, octal 0${at.toString(8)}`, `; öznitelikler bir Unix kipi, sekizlik 0${at.toString(8)}`) : host === 0 ? t(', so the attributes are Windows file attributes', '; öznitelikler Windows dosya öznitelikleri') : '')
        + t(`. Name length ${vt(f.nl!)}: the ${type === 3 ? 'service ' : ''}name at ${hx(f.name.o)} is ${name}.`, `. Ad uzunluğu ${vt(f.nl!)}: ${hx(f.name.o)} konumundaki ${type === 3 ? 'hizmet adı' : 'ad'} ${name}.`)]);
    } else if (type === 5 && f.ef) S.push([f.ef.o, f.ef.n, f.ef.v & 1
      ? t(`End of archive flags ${hx(f.ef.v)}: the archive goes on in the next volume. This volume ends here.`, `Arşiv sonu bayrakları ${hx(f.ef.v)}: arşiv sonraki ciltte sürer. Bu cilt burada biter.`)
      : t(`End of archive flags ${hx(f.ef.v)}: no volume follows. The archive ends here.`, `Arşiv sonu bayrakları ${hx(f.ef.v)}: ardından cilt gelmez. Arşiv burada biter.`)]);
    else if (type === 4) {
      const e = f.enc && f.enc.n > 0 ? f.enc : { o: p, n: hEnd - p, v: 0 };
      S.push([e.o, e.n, t(
        `The rest of this header holds the encryption parameters. Every header after ${hx(hEnd)} is encrypted, so not even the file list can be read without the password.`,
        `Bu başlığın kalanı şifreleme parametrelerini tutar. ${hx(hEnd)} konumundan sonraki her başlık şifreli; parola olmadan dosya listesi bile okunamaz.`,
      )]);
    }

    if (xs) S.push(xs);

    let stop = type === 4 || type === 5;
    if (dsize && dsize.v > 0) {
      const dEnd = hEnd + dsize.v;
      S.push([hEnd, dsize.v, t(`The data area follows the header: ${size(t, dsize.v)} from ${hx(hEnd)}`, `Veri alanı başlığın ardından gelir: ${hx(hEnd)} konumundan itibaren ${size(t, dsize.v)}`)
        + (type === 2 ? (enc ? t(', encrypted', ', şifreli') : method === 0 ? t(', the file’s bytes as stored', ', dosyanın saklanan byte’ları') : t(`, packed with method ${method}`, `, ${method} yöntemiyle paketlenmiş`)) : '') + '.'
        + (dEnd > len ? cutEnd(dEnd) : stop ? (type === 5 ? t(' The archive ends with it.', ' Arşiv onunla biter.') : '') : t(` The next block starts at ${hx(hEnd)} + ${num(dsize.v)} = ${hx(dEnd)}.`, ` Sonraki blok ${hx(hEnd)} + ${num(dsize.v)} = ${hx(dEnd)} konumunda başlar.`))]);
      stop ||= dEnd > len;
    } else if (!stop) S[S.length - 1]![2] += t(` No data area: the next block starts right after the header, at ${hx(hEnd)}.`, ` Veri alanı yok: sonraki blok başlığın hemen ardından, ${hx(hEnd)} konumunda başlar.`);
    if (type === 4 && hEnd + (dsize?.v ?? 0) >= len) S[S.length - 1]![2] += t(' The file ends there: the encrypted headers that must follow are missing, so the archive is cut.', ' Dosya orada bitiyor: ardından gelmesi gereken şifreli başlıklar yok, arşiv kesilmiş.');
    flush(S);
    return stop;
  };

  /** Spells out one RAR 1.5–4 block; true when it ends the tour. */
  const walk4 = ({ p, blk }: Seen): boolean => {
    if (p + 7 > len) return few(p), true;
    const type = b[p + 2]!;
    const flags = r.u16(p + 3);
    const hs = r.u16(p + 5);
    const crc = r.u16(p);
    const N4: Record<number, string> = { 0x73: t('main header', 'ana başlık'), 0x74: t('file header', 'dosya başlığı'), 0x75: t('comment', 'yorum'), 0x76: t('old authenticity', 'eski özgünlük'), 0x77: t('subblock', 'alt blok'), 0x78: t('recovery record', 'kurtarma kaydı'), 0x79: t('authenticity', 'özgünlük'), 0x7a: t('service header', 'hizmet başlığı'), 0x7b: t('end of archive', 'arşiv sonu') };
    B.step(p, 7, t(
      `Read the 7-byte header of the block at ${hx(p)}: HEAD_CRC ${hx(crc)}, type ${hx(type)} (${N4[type] ?? 'unknown'}), HEAD_FLAGS ${fl(FLAGS4(t, type), flags)}, HEAD_SIZE ${num(hs)}.`,
      `${hx(p)} konumundaki bloğun 7 byte’lık başlığını oku: HEAD_CRC ${hx(crc)}, tür ${hx(type)} (${N4[type] ?? 'bilinmiyor'}), HEAD_FLAGS ${fl(FLAGS4(t, type), flags)}, HEAD_SIZE ${num(hs)}.`,
    ) + (hs < 7
      ? t(' A header cannot be shorter than these 7 bytes: the block is damaged and this site stops here.', ' Bir başlık bu 7 byte’tan kısa olamaz: blok bozuk; bu site burada durur.')
      : p + hs > len ? t(` The header would end at ${hx(p + hs)}, past the end of the file at ${hx(len)}: it is cut, and the archive with it.`, ` Başlık ${hx(p + hs)} konumunda bitmeli, ama dosya ${hx(len)} konumunda bitiyor: başlık kesilmiş, arşiv de onunla birlikte.`) : ''));
    if (!blk) return true;

    const { calc, same, loose, owners, rebuilt } = crc4(b, p);
    const S: [number, number, string][] = [[p + 2, hs - 2, t(
      `Take the CRC-32 of the header from the type byte at ${hx(p + 2)} to ${hx(p + hs - 1)}: its low 16 bits are ${hx(calc)}`,
      `Başlığın ${hx(p + 2)} konumundaki tür byte’ından ${hx(p + hs - 1)} konumuna kadar CRC-32’sini al: düşük 16 biti ${hx(calc)}`,
    ) + (same ? t(', the same as HEAD_CRC: the header is intact.', '; HEAD_CRC ile aynı: başlık sağlam.') : owners ? t(`, not HEAD_CRC ${hx(crc)}. That does not prove damage here: the sub-block type at ${hx(p + 11)} is 0x101, the old Unix owners. Its text fields count in HEAD_CRC but not in HEAD_SIZE, so UnRAR accepts the mismatch.`, `; HEAD_CRC ise ${hx(crc)}. Bu, burada başlığın bozuk olduğunu kanıtlamaz: ${hx(p + 11)} konumundaki alt blok türü 0x101, yani eski Unix sahip bilgisi. Metin alanları HEAD_CRC’ye katılır ama HEAD_SIZE’a katılmaz; bu yüzden UnRAR uyuşmazlığı kabul eder.`) : rebuilt ? t(`, not HEAD_CRC ${hx(crc)}. That does not prove damage here: flag 0x0004 reserves the 7 bytes at ${hx(p + hs - 7)} and they are all zero. A volume rebuilt from a REV file can have zeros there, because the REV file keeps its own record in that place, so UnRAR accepts the mismatch.`, `; HEAD_CRC ise ${hx(crc)}. Bu, burada başlığın bozuk olduğunu kanıtlamaz: 0x0004 bayrağı ${hx(p + hs - 7)} konumundaki 7 byte’ı ayırır ve hepsi sıfır. REV dosyasından yeniden oluşturulan bir ciltte burada sıfırlar olabilir, çünkü REV dosyası bu yerde kendi kaydını tutar; bu yüzden UnRAR uyuşmazlığı kabul eder.`) : loose ? t(`, not HEAD_CRC ${hx(crc)}. That does not prove damage here: an old header with a comment inside it is summed only up to the comment, and old authenticity blocks do not keep a reliable CRC.`, `; HEAD_CRC ise ${hx(crc)}. Bu, burada başlığın bozuk olduğunu kanıtlamaz: içinde yorum taşıyan eski bir başlıkta yalnızca yorumdan önceki alanlar hesaba katılır, eski özgünlük bloklarının CRC’si de güvenilir değildir.`) : t(`, not HEAD_CRC ${hx(crc)}: the header is damaged.`, `; HEAD_CRC ise ${hx(crc)}: başlık bozuk.`))
      + (type === 0x73 && flags & 0x80 ? t(' The encrypted headers flag is set: the headers after this one cannot be read without the password.', ' Şifreli başlıklar bayrağı dolu: bundan sonraki başlıklar parola olmadan okunamaz.') : '')]];
    let data = 0;
    let what = t('block data', 'blok verisi');
    let sizes = 'ADD_SIZE';
    if (type === 0x74 && hs >= 32) {
      const pack = r.u32(p + 7);
      const unp = r.u32(p + 11);
      const high = flags & 0x100 && p + 40 <= p + hs;
      data = pack + (high ? r.u32(p + 32) * 2 ** 32 : 0);
      sizes = 'PACK_SIZE';
      S.push([p + 7, 8, t(`PACK_SIZE ${num(pack)}: the bytes of packed data after the header. UNP_SIZE ${num(unp)}: the file’s size once unpacked.`, `PACK_SIZE ${num(pack)}: başlıktan sonraki paketli veri byte’ları. UNP_SIZE ${num(unp)}: dosyanın açılmış boyutu.`)
        + (high ? t(` The large file flag adds the high 32 bits at ${hx(p + 32)} and ${hx(p + 36)}: ${num(data)} and ${num(unp + r.u32(p + 36) * 2 ** 32)}.`, ` Büyük dosya bayrağı ${hx(p + 32)} ve ${hx(p + 36)} konumlarındaki üst 32 biti ekler: ${num(data)} ve ${num(unp + r.u32(p + 36) * 2 ** 32)}.`) : '')]);
      const os = b[p + 15]!;
      const ver = b[p + 24]!;
      const m = b[p + 25]!;
      const OS4 = ['MS-DOS', 'OS/2', 'Windows', 'Unix', 'Mac OS', 'BeOS'];
      S.push([p + 15, 11, t(
        `HOST_OS ${os} (${OS4[os] ?? 'unknown'}), FILE_CRC ${hx(r.u32(p + 16))}, FTIME ${hx(r.u32(p + 20))} (an MS-DOS date and time), UNP_VER ${ver} (version ${ver / 10} is needed to unpack), METHOD ${hx(m)} (${m >= 0x30 ? how(m - 0x30) : 'not defined'}).`,
        `HOST_OS ${os} (${OS4[os] ?? 'bilinmiyor'}), FILE_CRC ${hx(r.u32(p + 16))}, FTIME ${hx(r.u32(p + 20))} (MS-DOS tarih ve saati), UNP_VER ${ver} (açmak için ${String(ver / 10).replace('.', ',')} sürümü gerekir), METHOD ${hx(m)} (${m >= 0x30 ? how(m - 0x30) : 'tanımsız'}).`,
      )]);
      const nl = r.u16(p + 26);
      const no = p + 32 + (high ? 8 : 0);
      const n = Math.min(nl, p + hs - no);
      const name = `“${cut(blk.file?.path ?? '')}”`;
      S.push([p + 26, no + n - (p + 26), t(`NAME_SIZE ${num(nl)}, ATTR ${hx(r.u32(p + 28))}; the name at ${hx(no)} is ${name}.`, `NAME_SIZE ${num(nl)}, ATTR ${hx(r.u32(p + 28))}; ${hx(no)} konumundaki ad ${name}.`)
        + (n < nl ? t(` NAME_SIZE asks for ${size(t, nl)}, but the header ends after ${size(t, Math.max(n, 0))}.`, ` NAME_SIZE ${size(t, nl)} istiyor, ama başlık ${size(t, Math.max(n, 0))} sonra bitiyor.`) : '')]);
      what = flags & 4 ? t('file data, encrypted', 'dosya verisi, şifreli') : m === 0x30 ? t('file data, stored as is', 'dosya verisi, olduğu gibi saklanmış') : t('file data, packed', 'dosya verisi, paketlenmiş');
    } else if (flags & 0x8000 && hs >= 11) data = r.u32(p + 7);

    const next = p + hs + data;
    const endarc = flags & 1 ? t(' This is the end of archive block: the archive goes on in the next volume.', ' Bu arşiv sonu bloğu: arşiv sonraki ciltte sürer.') : t(' This is the end of archive block: the archive ends here.', ' Bu arşiv sonu bloğu: arşiv burada biter.');
    if (data > 0) S.push([p + hs, data, t(`From ${hx(p + hs)}: ${size(t, data)} of ${what}.`, `${hx(p + hs)} konumundan itibaren ${size(t, data)} ${what}.`)
      + (next > len ? cutEnd(next) : type === 0x7b ? endarc : t(` The next block starts at ${hx(p)} + HEAD_SIZE ${num(hs)} + ${sizes} ${num(data)} = ${hx(next)}.`, ` Sonraki blok ${hx(p)} + HEAD_SIZE ${num(hs)} + ${sizes} ${num(data)} = ${hx(next)} konumunda başlar.`))]);
    else S[S.length - 1]![2] += type === 0x7b
      ? endarc
      : t(` The block has no data, so the next one starts at ${hx(p)} + HEAD_SIZE ${num(hs)} = ${hx(next)}.`, ` Bloğun verisi yok; sonraki blok ${hx(p)} + HEAD_SIZE ${num(hs)} = ${hx(next)} konumunda başlar.`);
    flush(S);
    return type === 0x7b || next > len;
  };

  const last = seen.length - 1;
  let stopped = false;
  for (let i = 0; i <= last; i++) {
    if (i === TOUR_HEAD && last - TOUR_TAIL - TOUR_HEAD >= 1) {
      // the blocks between are read the same way; the last ones are spelled out again
      const mid = seen.slice(i, last - TOUR_TAIL + 1);
      const files = mid.filter((s) => s.blk?.type === (v5 ? 2 : 0x74)).length;
      const bad = mid.filter((s) => (v5 ? s.R.calc !== s.R.f.hcrc?.v : s.blk && crc4(b, s.p).damaged)).length;
      const nx = seen[last - TOUR_TAIL + 1]!.p;
      B.step(mid[0]!.p, nx - mid[0]!.p, t(
        `The next ${num(mid.length)} blocks, ${num(files)} of them file headers, are read the same way: header CRC, size, fields, then past the data to the next block. The block after them starts at ${hx(nx)}.`,
        `Sonraki ${num(mid.length)} blok (${num(files)} tanesi dosya başlığı) aynı biçimde okunur: başlık CRC’si, boyut, alanlar, ardından veriyi atlayıp sonraki bloğa geçilir. Onlardan sonraki blok ${hx(nx)} konumunda başlar.`,
      ) + (bad ? t(` In ${num(bad)} of them the header CRC does not match.`, ` Bunların ${num(bad)} tanesinde başlık CRC’si eşleşmiyor.`) : ''));
      i = last - TOUR_TAIL + 1;
    }
    stopped = v5 ? walk5(seen[i]!) : walk4(seen[i]!);
  }
  const L = seen[last];
  if (!L || !L.blk) return;
  const p = L.blk.end;
  const enc = encrypted(b, L.p, v5, L.blk.type);
  if (ended && p < len) B.step(p, len - p, enc
    ? t(`The remaining ${size(t, len - p)} from ${hx(p)} are encrypted headers and data; this site stops here.`, `${hx(p)} konumundan itibaren kalan ${size(t, len - p)} şifreli başlık ve veri; bu site burada durur.`)
    : t(`${size(t, len - p)} follow the end of the archive at ${hx(p)}. They are not part of it, and this site does not read them.`, `${hx(p)} konumundaki arşiv sonundan sonra ${size(t, len - p)} geliyor. Arşivin parçası değiller; bu site onları okumaz.`));
  else if (enc) return;
  else if (capped && p < len) B.step(p, len - p, t(`This site reads at most ${num(MAX_BLOCKS)} blocks and stops at ${hx(p)}.`, `Bu site en çok ${num(MAX_BLOCKS)} blok okur ve ${hx(p)} konumunda durur.`));
  else if (!stopped && old) B.step(L.p, len - L.p, t(
    `The file ends at ${hx(len)} right after this block, with no end of archive block. Archives made before RAR 3.0 have none, and every file here needs a version below 2.9, so the archive can be whole. A cut exactly between two blocks looks the same.`,
    `Dosya ${hx(len)} konumunda, bu bloğun hemen ardından, arşiv sonu bloğu olmadan bitiyor. RAR 3.0’dan önce yapılan arşivlerde bu blok yoktur ve buradaki her dosya 2.9’dan düşük bir sürüm ister; yani arşiv tam olabilir. Tam iki blok arasından kesilmiş bir arşiv de böyle görünür.`,
  ));
  else if (!stopped) B.step(L.p, len - L.p, t(
    `The file ends at ${hx(len)} after this block, with no end of archive block: the archive was probably cut.`,
    `Dosya bu bloktan sonra ${hx(len)} konumunda, arşiv sonu bloğu olmadan bitiyor: arşiv büyük olasılıkla kesilmiş.`,
  ));
}

/** File list from the file headers. */
export function rarEntries(b: Uint8Array): ArchiveEntry[] {
  if (!rarMatch(b)) return [];
  const v5 = at(b, 0, SIG5);
  const out: ArchiveEntry[] = [];
  const t: T = (en) => en;
  let p = v5 ? 8 : 7;
  for (let n = 0; p < b.length && n < MAX_BLOCKS && out.length < ENTRIES_MAX; n++) {
    const blk = v5 ? block5(b, p, null, t) : block4(b, p, null, t);
    if (!blk || blk.end <= p) break;
    if (blk.file) {
      const { end: _, ...e } = { end: 0, ...blk.file };
      out.push(e);
    }
    if (blk.type === (v5 ? 5 : 0x7b) || encrypted(b, p, v5, blk.type)) break;
    p = blk.end;
  }
  return out;
}
