import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';

/** Directory entries and pool strings mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 20_000;
const MAGIC = 0x51890ace;
const HDR = 0x17c;
const ALIGN = 0x800;
const ENTRY = 28;
const NONE = 0xffffffff;
const up = (x: number) => Math.ceil(x / ALIGN) * ALIGN;
/** Files the tour follows one by one; the rest of the directory is one step. */
const TOUR_FILES = 20;

/** Bytes a file takes in the data block: with bit 0 set and bit 1 clear it is a zlib stream of its own (`z`). */
const stored = (flags: number, len: number, clen: number) => {
  const z = (flags & 3) === 1 && clen !== NONE;
  return { len: z ? clen : len, z };
};

/** Magic 0x51890ACE and version 4: later Volition packfiles share the magic but not the header. */
export function vppMatch(b: Uint8Array) {
  if (b.length < 8) return false;
  const r = reader(b, true);
  return r.u32(0) === MAGIC && r.u32(4) === 4;
}

export function vpp(b: Uint8Array, B: Builder) {
  walk(b, B);
  const { t } = B;
  const r = reader(b, true);
  /** NUL-terminated string at o, at most n bytes, cut at `z`. */
  const cstr = (o: number, n: number, z = b.length) => {
    let e = o;
    while (e < Math.min(o + n, z) && b[e]) e++;
    return r.str(o, e - o);
  };

  B.group(t('Header', 'Başlık'));
  const id = seq(r, B, 0, [
    ['magic', 4, 'sig', t('Magic', 'Sihirli sayı'), hx, t('0x51890ACE, stored little-endian as CE 0A 89 51: the Volition packfile descriptor.', '0x51890ACE, little-endian olarak CE 0A 89 51 diye saklanır: Volition paket dosyası tanımlayıcısı.')],
    ['ver', 4, 'hdr', t('Version', 'Sürüm'), String, t('4 for Saints Row 2 on PC. Other Volition packfiles share the magic with other version numbers and a different header.', 'PC’deki Saints Row 2 için 4. Diğer Volition paket dosyaları aynı sihirli sayıyı başka sürüm numaraları ve farklı bir başlıkla kullanır.')],
  ]);
  if (id._end < 8) return B.short(b.length);
  B.add(8, 65, 'str', t('Short name', 'Kısa ad'), cstr(8, 65), t('The package file name, NUL-padded to 65 bytes.', 'Paket dosyasının adı; NUL ile 65 byte’a doldurulur.'));
  B.add(0x49, 256, 'str', t('Path name', 'Yol adı'), cstr(0x49, 256), t('A directory path, NUL-padded to 256 bytes; often empty.', 'NUL ile 256 byte’a doldurulmuş dizin yolu; çoğu zaman boştur.'));
  B.add(0x149, 3, 'dat', t('Alignment padding', 'Hizalama dolgusu'), by(3), t('Pads the names so the numbers after them start on a 4-byte boundary.', 'Adları doldurur; ardından gelen sayılar 4 byte sınırında başlar.'));
  const f = seq(r, B, 0x14c, [
    ['flags', 4, 'hdr', t('Flags', 'Bayraklar'), (x) => {
      const v = Number(x);
      const on = [v & 1 && t('compressed', 'sıkıştırılmış'), v & 2 && t('condensed', 'yoğunlaştırılmış')].filter(Boolean);
      return `${hx(v)}${on.length ? ` (${on.join(', ')})` : ''}`;
    }, t('Bit 0: the data is zlib-compressed, as one stream when bit 1 is set too, otherwise one stream per file. Bit 1: the files are packed back to back.', 'Bit 0: veri zlib ile sıkıştırılmıştır; bit 1 de açıksa tek akış olarak, değilse her dosya kendi akışıyla. Bit 1: dosyalar art arda paketlenir.')],
  ]);
  if (f._end > 0x14c)
    B.bits([
      { at: 0, name: t('Compressed', 'Sıkıştırılmış'), desc: t('The data is zlib-compressed: one stream when bit 1 is set too, otherwise one stream per file.', 'Veri zlib ile sıkıştırılmıştır: bit 1 de açıksa tek akış, değilse dosya başına bir akış.') },
      { at: 1, name: t('Condensed', 'Yoğunlaştırılmış'), desc: t('Files follow each other with no 2048-byte alignment between them.', 'Dosyalar aralarında 2048 byte hizalama olmadan birbirini izler.') },
    ]);
  const h = seq(r, B, 0x150, [
    ['sector', 4, 'hdr', t('Unknown', 'Bilinmiyor'), hx, t('Not documented for version 4; Volition’s later headers keep the starting sector here. 0 on disk.', 'Sürüm 4 için belgelenmemiş; Volition’ın sonraki başlıkları burada başlangıç sektörünü tutar. Diskte 0.')],
    ['count', 4, 'len', t('File count', 'Dosya sayısı'), (x) => t(`${x} files`, `${x} dosya`), t('Number of 28-byte directory entries.', '28 byte’lık dizin girdilerinin sayısı.')],
    ['size', 4, 'len', t('Package size', 'Paket boyutu'), by, t('Size of the whole package file.', 'Paket dosyasının tamamının boyutu.')],
    ['dir', 4, 'len', t('Directory size', 'Dizin boyutu'), by, t('Bytes of directory entries, before 2048-byte padding.', '2048 byte dolgudan önceki dizin girdisi byte’ları.')],
    ['names', 4, 'len', t('File names size', 'Dosya adları boyutu'), by, t('Bytes of NUL-terminated file names, before padding.', 'Dolgudan önce NUL ile biten dosya adlarının byte sayısı.')],
    ['exts', 4, 'len', t('Extensions size', 'Uzantılar boyutu'), by, t('Bytes of NUL-terminated extensions, before padding.', 'Dolgudan önce NUL ile biten uzantıların byte sayısı.')],
    ['data', 4, 'len', t('Uncompressed data size', 'Sıkıştırılmamış veri boyutu'), by, t('Size of the data block once decompressed.', 'Açıldıktan sonra veri bloğunun boyutu.')],
    ['cdata', 4, 'len', t('Compressed data size', 'Sıkıştırılmış veri boyutu'), (x) => (Number(x) === NONE ? t('0xFFFFFFFF (not compressed)', '0xFFFFFFFF (sıkıştırılmamış)') : by(x)), t('Size of the zlib data; 0xFFFFFFFF when the data is stored.', 'zlib verisinin boyutu; veri düz saklanıyorsa 0xFFFFFFFF.')],
    ['u1', 4, 'hdr', t('Unknown', 'Bilinmiyor'), hx, t('Not documented; 0 on disk. Volition’s later headers keep runtime pointers here.', 'Belgelenmemiş; diskte 0. Volition’ın sonraki başlıkları burada çalışma zamanı işaretçileri tutar.')],
    ['u2', 4, 'hdr', t('Unknown', 'Bilinmiyor'), hx],
    ['u3', 4, 'hdr', t('Unknown', 'Bilinmiyor'), hx],
  ]);
  if (h._end < HDR) return B.short(b.length);
  B.add(HDR, ALIGN - HDR, 'dat', t('Header padding', 'Başlık dolgusu'), by(ALIGN - HDR), t('Zeros up to 2048 bytes: every block of the package starts on a 2048-byte boundary, a DVD sector.', '2048 byte’a kadar sıfırlar: paketin her bloğu 2048 byte sınırında, bir DVD sektöründe başlar.'));
  if (b.length < ALIGN) return B.short(b.length);

  const [flags, count, size, dir, nsize, esize, cdata] = [Number(f.flags), Number(h.count), Number(h.size), Number(h.dir), Number(h.names), Number(h.exts), Number(h.cdata)];
  if (size > b.length) B.short(b.length);
  const end = size >= ALIGN && size <= b.length ? size : b.length;
  const namesAt = up(ALIGN + dir);
  const extAt = up(namesAt + nsize);
  const dataAt = up(extAt + esize);

  /** Padding from o up to z, both cut at the package end. */
  const pad = (o: number, z: number, name: string) => {
    z = Math.min(z, end);
    if (o < z) B.add(o, z - o, 'dat', name, by(z - o), t('Zeros up to the next 2048-byte boundary.', 'Sonraki 2048 byte sınırına kadar sıfırlar.'));
  };

  B.group(t('Directory', 'Dizin'));
  const n = Math.max(0, Math.min(count, Math.floor(dir / ENTRY), Math.floor((end - ALIGN) / ENTRY)));
  if (n < Math.min(count, Math.floor(dir / ENTRY))) B.short(b.length);
  const files: { name: string; off: number; len: number; z: boolean }[] = [];
  for (let i = 0; i < n; i++) {
    const p = ALIGN + i * ENTRY;
    const [no, eo, , off, len, clen] = [0, 4, 8, 12, 16, 20].map((k) => r.u32(p + k)) as number[];
    const name = namesAt + no! < end ? cstr(namesAt + no!, 256, Math.min(namesAt + nsize, end)) : '';
    const ext = extAt + eo! < end ? cstr(extAt + eo!, 256, Math.min(extAt + esize, end)) : '';
    files.push({ name: ext ? `${name}.${ext}` : name, off: off!, ...stored(flags, len!, clen!) });
    if (i >= MAX_ROWS) continue;
    const L = `${t('File', 'Dosya')} ${i}`;
    seq(r, B, p, [
      ['n', 4, 'len', `${L} ${t('name offset', 'ad ofseti')}`, (x) => `${hx(x)} · ${name}`, t('Where the name starts in the file names pool.', 'Adın dosya adları havuzunda başladığı yer.')],
      ['e', 4, 'len', `${L} ${t('extension offset', 'uzantı ofseti')}`, (x) => `${hx(x)} · ${ext}`, t('Where the extension starts in the extensions pool; files can share one.', 'Uzantının uzantılar havuzunda başladığı yer; dosyalar aynı uzantıyı paylaşabilir.')],
      ['u', 4, 'hdr', `${L} ${t('unknown', 'bilinmiyor')}`, hx, t('Not documented; 0 in packages seen so far.', 'Belgelenmemiş; görülen paketlerde 0.')],
      ['o', 4, 'len', `${L} ${t('data offset', 'veri ofseti')}`, hx, t('Where the file starts, from the start of the data block.', 'Dosyanın veri bloğunun başından itibaren başladığı yer.')],
      ['s', 4, 'len', `${L} ${t('size', 'boyutu')}`, by, t('Uncompressed size of the file.', 'Dosyanın sıkıştırılmamış boyutu.')],
      ['c', 4, 'len', `${L} ${t('compressed size', 'sıkıştırılmış boyutu')}`, (x) => (Number(x) === NONE ? t('0xFFFFFFFF (not compressed)', '0xFFFFFFFF (sıkıştırılmamış)') : by(x)), t('0xFFFFFFFF when the file is stored.', 'Dosya düz saklanıyorsa 0xFFFFFFFF.')],
      ['k', 4, 'hdr', `${L} ${t('package pointer', 'paket işaretçisi')}`, hx, t('Filled in by the game at run time with the owning package; 0 on disk.', 'Oyun çalışırken sahibi olan paketle doldurur; diskte 0.')],
    ]);
    if (clen !== NONE && !(flags & 1)) B.bad();
  }
  if (n > MAX_ROWS) B.add(ALIGN + MAX_ROWS * ENTRY, (n - MAX_ROWS) * ENTRY, 'len', t('More entries', 'Diğer girdiler'), t(`${n - MAX_ROWS} entries`, `${n - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
  pad(ALIGN + n * ENTRY, namesAt, t('Directory padding', 'Dizin dolgusu'));

  /** A pool of NUL-terminated strings, then its padding. */
  const pool = (at: number, len: number, next: number, name: string, padName: string, desc: string) => {
    const z = Math.min(at + len, end);
    let p = at;
    for (let k = 0; p < z; k++) {
      let e = p;
      while (e < z && b[e]) e++;
      if (k === MAX_ROWS) {
        B.add(p, z - p, 'str', name, by(z - p), desc);
        p = z;
        break;
      }
      B.add(p, Math.min(e + 1, z) - p, 'str', name, r.str(p, e - p), desc);
      p = Math.min(e + 1, z);
    }
    pad(Math.max(p, at), next, padName);
  };
  if (namesAt < end) {
    B.group(t('File names', 'Dosya adları'));
    pool(namesAt, nsize, extAt, t('File name', 'Dosya adı'), t('File names padding', 'Dosya adları dolgusu'), t('A file name without its extension, ending in a NUL byte.', 'Uzantısı olmadan, NUL byte ile biten dosya adı.'));
  }
  if (extAt < end) {
    B.group(t('Extensions', 'Uzantılar'));
    pool(extAt, esize, dataAt, t('Extension', 'Uzantı'), t('Extensions padding', 'Uzantılar dolgusu'), t('An extension without the dot, ending in a NUL byte.', 'Noktasız, NUL byte ile biten uzantı.'));
  }

  if (dataAt < end) {
    B.group(t('Data', 'Veri'));
    let p = dataAt;
    if ((flags & 3) === 3) {
      const z = cdata === NONE ? end : Math.min(dataAt + cdata, end);
      if (cdata !== NONE && dataAt + cdata > end) B.short(b.length);
      p = B.add(dataAt, z - dataAt, 'dat', t('Compressed data', 'Sıkıştırılmış veri'), t(`zlib stream, ${by(z - dataAt)} → ${by(Number(h.data))}`, `zlib akışı, ${by(z - dataAt)} → ${by(Number(h.data))}`), t('Every file in one zlib stream; the directory offsets point into the decompressed bytes.', 'Tüm dosyalar tek bir zlib akışında; dizin ofsetleri açılmış byte’ların içine işaret eder.'));
    } else {
      const sorted = files.slice(0, MAX_ROWS).sort((a, c) => a.off - c.off);
      for (const x of sorted) {
        const o = dataAt + x.off;
        if (o < p || o >= end) continue;
        if (o > p) B.add(p, o - p, 'dat', t('Padding', 'Dolgu'), by(o - p), t('Bytes between two files.', 'İki dosya arasındaki byte’lar.'));
        if (o + x.len > end) B.short(b.length);
        p = B.add(o, Math.min(x.len, end - o), 'dat', x.name || t('File data', 'Dosya verisi'), by(x.len), x.z ? t('The zlib stream of one file.', 'Bir dosyanın zlib akışı.') : t('The stored bytes of one file, as the directory gives them.', 'Dizinin verdiği şekliyle bir dosyanın saklanan byte’ları.'));
      }
    }
    pad(p, end, t('Data padding', 'Veri dolgusu'));
  }

  if (end < b.length) {
    B.add(end, b.length - end, 'dat', t('Trailing data', 'Artık veri'), by(b.length - end), t('Bytes after the package size the header gives; no part of the package points to them.', 'Başlığın verdiği paket boyutundan sonraki byte’lar; paketin hiçbir kısmı onlara işaret etmez.'));
    B.trailing();
  }
}

/** The read-order tour: the header, the 2048-byte block arithmetic, then each directory entry through its name and extension to its data. */
function walk(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  /** A NUL-terminated string at o inside [o, z), at most 256 bytes: [text, end]. */
  const str = (o: number, z: number) => {
    let e = o;
    const lim = Math.min(o + 256, z, len);
    while (e < lim && b[e]) e++;
    return [r.str(o, e - o), e] as const;
  };
  if (len < 8) return B.step(0, len, t(`The file is only ${size(t, len)} long; the magic and the version need 8.`, `Dosya yalnızca ${size(t, len)} uzunluğunda; sihirli sayı ve sürüm 8 byte ister.`));
  const magic = r.u32(0);
  const ver = r.u32(4);
  if (magic !== MAGIC) return B.step(0, 4, t(`Read the first 4 bytes little-endian: ${hx(magic)}, not 0x51890ACE, so this is not a Volition packfile.`, `İlk 4 byte’ı little-endian oku: ${hx(magic)}; 0x51890ACE değil, yani bu bir Volition paket dosyası değil.`));
  if (ver !== 4) return B.step(0, 8, t(`The magic 0x51890ACE is right, but the version is ${ver}, not 4: the header layout walked here is version 4’s, and other versions lay it out differently.`, `Sihirli sayı 0x51890ACE doğru, ama sürüm 4 değil ${ver}: burada izlenen başlık düzeni sürüm 4’ündür, diğer sürümler başlığı farklı dizer.`));
  B.step(0, 8, t('Read the first 8 bytes little-endian: CE 0A 89 51 is the magic 0x51890ACE, then version 4, the Saints Row 2 PC packfile.', 'İlk 8 byte’ı little-endian oku: CE 0A 89 51, 0x51890ACE sihirli sayısıdır; ardından sürüm 4, yani Saints Row 2 PC paket dosyası.'));
  if (len < HDR) return B.step(8, len - 8, t(`The header runs to ${hx(HDR)}, but the file ends at ${hx(len)}: the header is cut short, and every block starts at 0x800 or later, past the end.`, `Başlık ${hx(HDR)} konumuna kadar sürer, ama dosya ${hx(len)} konumunda bitiyor: başlık yarım kalmış; her blok 0x800 konumunda ya da sonrasında, dosya sonunun ötesinde başlar.`));
  const short = str(8, 8 + 65)[0];
  const path = str(0x49, 0x49 + 256)[0];
  B.step(8, 0x149 - 8, t(
    `Skip the two names: the short name “${short}” in 65 bytes and ${path ? `the path name “${path}”` : 'an empty path name'} in 256 bytes. No file is found through them.`,
    `İki adı atla: 65 byte’lık alandaki kısa ad “${short}” ve 256 byte’lık alandaki ${path ? `yol adı “${path}”` : 'boş yol adı'}. Hiçbir dosya bunlar üzerinden bulunmaz.`,
  ));
  const [flags, count, pkg, dir, nsize, esize, data, cdata] = [0x14c, 0x154, 0x158, 0x15c, 0x160, 0x164, 0x168, 0x16c].map((o) => r.u32(o)) as [number, number, number, number, number, number, number, number];
  const packed = flags & 1;
  /** Bits 0 and 1 together: the whole block is one zlib stream. */
  const one = (flags & 3) === 3;
  B.step(0x14c, 4, t(
    `Flags ${hx(flags)}: bit 0 is ${packed ? `set, so the data is zlib-compressed, ${one ? 'as one stream, since bit 1 is set too' : 'each file as its own stream, since bit 1 is clear'}` : 'clear, so the data block is stored as it is'}; bit 1 is ${flags & 2 ? 'set, so the files are packed back to back' : 'clear, so the files are not condensed'}.`,
    `Bayraklar ${hx(flags)}: bit 0 ${packed ? `açık, yani veri zlib ile sıkıştırılmıştır: ${one ? 'bit 1 de açık olduğu için tek akış olarak' : 'bit 1 kapalı olduğu için her dosya kendi akışıyla'}` : 'kapalı, yani veri bloğu olduğu gibi saklanır'}; bit 1 ${flags & 2 ? 'açık, yani dosyalar art arda paketlenmiştir' : 'kapalı, yani dosyalar yoğunlaştırılmamıştır'}.`,
  ));
  const end = pkg >= ALIGN && pkg <= len ? pkg : len;
  B.step(0x154, 8, t(
    `File count ${count}, package size ${size(t, pkg)}${pkg === len ? ': the length of this file' : pkg > len ? `, but the file is only ${size(t, len)}: ${size(t, pkg - len)} are missing` : end === pkg ? `; the ${size(t, len - pkg)} after it in this file belong to no block` : ', less than the 2048-byte header, so the package is taken to run to the end of the file'}.`,
    `Dosya sayısı ${count}, paket boyutu ${size(t, pkg)}${pkg === len ? ': bu dosyanın uzunluğuyla aynı' : pkg > len ? `, ama dosya yalnızca ${size(t, len)}: ${size(t, pkg - len)} eksik` : end === pkg ? `; bu dosyada ondan sonra gelen ${size(t, len - pkg)} hiçbir bloğa ait değil` : `; 2048 byte’lık başlıktan bile küçük, bu yüzden paketin dosyanın sonuna kadar sürdüğü kabul edilir`}.`,
  ));
  B.step(0x15c, 12, t(
    `Read the block sizes before padding: directory ${size(t, dir)}${dir === count * ENTRY ? `, ${count} × 28` : `, though ${count} entries of 28 bytes need ${size(t, count * ENTRY)}`}; file names ${size(t, nsize)}; extensions ${size(t, esize)}.`,
    `Dolgudan önceki blok boyutlarını oku: dizin ${size(t, dir)}${dir === count * ENTRY ? `, ${count} × 28` : `, oysa 28 byte’lık ${count} girdi ${size(t, count * ENTRY)} ister`}; dosya adları ${size(t, nsize)}; uzantılar ${size(t, esize)}.`,
  ));
  B.step(0x168, 8, cdata === NONE
    ? t(`The data block holds ${size(t, data)}; the compressed size is 0xFFFFFFFF, the mark of stored data${packed ? ', although bit 0 says it is compressed' : ''}.`, `Veri bloğu ${size(t, data)} tutar; sıkıştırılmış boyut 0xFFFFFFFF, düz saklanan verinin işareti${packed ? '; oysa bit 0 sıkıştırılmış der' : ''}.`)
    : t(`The data block holds ${size(t, data)} once inflated, from ${size(t, cdata)} of zlib ${packed && !one ? 'streams' : 'stream'}${packed ? '' : ', although bit 0 says it is stored'}.`, `Veri bloğu açıldığında ${size(t, data)} tutar; ${size(t, cdata)} zlib akışından gelir${packed ? '' : ', oysa bit 0 düz saklandığını söyler'}.`));
  /** Why a block starts where it does: the previous block's start plus its size, rounded up to 2048. */
  const round = (base: number, n: number) => {
    const s = base + n;
    return up(s) === s
      ? t(`${hx(base)} + ${size(t, n)} = ${hx(s)}, already a multiple of 2048`, `${hx(base)} + ${size(t, n)} = ${hx(s)}, zaten 2048’in katı`)
      : t(`${hx(base)} + ${size(t, n)} = ${hx(s)}, rounded up to a multiple of 2048`, `${hx(base)} + ${size(t, n)} = ${hx(s)}, 2048’in katına yukarı yuvarlanır`);
  };
  B.step(HDR, ALIGN - HDR, t(
    `The header ends at ${hx(HDR)} and is padded to 2048 bytes, so the directory starts at 0x800. Every later block starts on the next 2048-byte boundary.`,
    `Başlık ${hx(HDR)} konumunda biter ve 2048 byte’a doldurulur; böylece dizin 0x800 konumunda başlar. Sonraki her blok bir sonraki 2048 byte sınırında başlar.`,
  ));
  if (!count) return B.step(0x154, 4, t('The file count is 0: the directory lists nothing, so there is no file to follow.', 'Dosya sayısı 0: dizin hiçbir şey listelemez, izlenecek dosya yok.'));
  const n = Math.max(0, Math.min(count, Math.floor((end - ALIGN) / ENTRY)));
  if (!n) return B.step(Math.min(ALIGN, len - 1), ENTRY, t(`The first directory entry needs 28 bytes at 0x800, but the package ends at ${hx(end)}: there is no entry to read.`, `İlk dizin girdisi 0x800 konumunda 28 byte ister, ama paket ${hx(end)} konumunda bitiyor: okunacak girdi yok.`));
  const namesAt = up(ALIGN + dir);
  const extAt = up(namesAt + nsize);
  const dataAt = up(extAt + esize);
  const entry = (i: number) => {
    const p = ALIGN + i * ENTRY;
    const [no, eo, , off, sz, cs] = [0, 4, 8, 12, 16, 20].map((k) => r.u32(p + k)) as [number, number, number, number, number, number];
    const [name, nameEnd] = no < nsize && namesAt + no < end ? str(namesAt + no, namesAt + nsize) : ['', -1];
    const [ext, extEnd] = eo < esize && extAt + eo < end ? str(extAt + eo, extAt + esize) : ['', -1];
    const full = name + (ext ? `.${ext}` : '');
    // EN label, TR nominative and TR genitive
    const l = full ? [`“${full}”`, `“${full}” dosyası`, `“${full}” dosyasının`] : [t('the file', 'dosya'), 'dosya', 'dosyanın'];
    return { p, no, eo, off, sz, ...stored(flags, sz, cs), cs, name, nameEnd, ext, extEnd, full, l };
  };
  /** “, up to its NUL byte” only when the string really ends in one. */
  const nul = (o: number, e: number) => (b[e] === 0 ? t(', up to its NUL byte', '; NUL byte’ına kadar') : e - o === 256 ? t(', its first 256 bytes', '; ilk 256 byte’ı') : t(', with no NUL byte to end it', '; onu bitiren NUL byte yok'));

  // The first file: entry, name, extension, data, with the block arithmetic where each block is first needed.
  const f = entry(0);
  B.step(f.p, ENTRY, t(
    `Read directory entry 0 at 0x800: name offset ${hx(f.no)}, extension offset ${hx(f.eo)}, data offset ${hx(f.off)}, size ${size(t, f.sz)}, compressed size ${f.cs === NONE ? `0xFFFFFFFF${packed ? '' : ' (stored)'}` : `${size(t, f.cs)}${packed ? '' : ', although bit 0 says the data is stored'}`}.`,
    `0x800 konumundaki 0. dizin girdisini oku: ad ofseti ${hx(f.no)}, uzantı ofseti ${hx(f.eo)}, veri ofseti ${hx(f.off)}, boyut ${size(t, f.sz)}, sıkıştırılmış boyut ${f.cs === NONE ? `0xFFFFFFFF${packed ? '' : ' (düz)'}` : `${size(t, f.cs)}${packed ? '' : '; oysa bit 0 verinin düz saklandığını söyler'}`}.`,
  ));
  const namesWhy = round(ALIGN, dir);
  if (f.nameEnd >= 0) B.step(namesAt + f.no, f.nameEnd - namesAt - f.no + (b[f.nameEnd] === 0 ? 1 : 0), t(
    `The file names block starts at ${hx(namesAt)}: ${namesWhy}. The name is at ${hx(namesAt)} + ${hx(f.no)}: “${f.name}”${nul(namesAt + f.no, f.nameEnd)}.`,
    `Dosya adları bloğu ${hx(namesAt)} konumunda başlar: ${namesWhy}. Ad ${hx(namesAt)} + ${hx(f.no)} konumunda: “${f.name}”${nul(namesAt + f.no, f.nameEnd)}.`,
  ));
  else B.step(f.p, 4, t(
    `The file names block starts at ${hx(namesAt)}: ${namesWhy}. ${f.no < nsize ? `Name offset ${hx(f.no)} puts the name at ${hx(namesAt + f.no)}, past the package end at ${hx(end)}` : `It holds ${size(t, nsize)}, and name offset ${hx(f.no)} falls outside it${namesAt + f.no >= end ? ' and past the package end' : ''}`}: the first file has no name to read.`,
    `Dosya adları bloğu ${hx(namesAt)} konumunda başlar: ${namesWhy}. ${f.no < nsize ? `${hx(f.no)} ad ofseti adı ${hx(namesAt + f.no)} konumuna koyar; bu, ${hx(end)} konumundaki paket sonunun ötesinde` : `${size(t, nsize)} tutar ve ${hx(f.no)} ad ofseti onun dışında kalıyor${namesAt + f.no >= end ? ', paketin sonunu da aşıyor' : ''}`}: ilk dosyanın okunacak adı yok.`,
  ));
  const extWhy = round(namesAt, nsize);
  if (f.extEnd >= 0) B.step(extAt + f.eo, f.extEnd - extAt - f.eo + (b[f.extEnd] === 0 ? 1 : 0), t(
    `The extensions block starts at ${hx(extAt)}: ${extWhy}. The extension is at ${hx(extAt)} + ${hx(f.eo)}: “${f.ext}”${nul(extAt + f.eo, f.extEnd)}. So the first file is “${f.full}”.`,
    `Uzantılar bloğu ${hx(extAt)} konumunda başlar: ${extWhy}. Uzantı ${hx(extAt)} + ${hx(f.eo)} konumunda: “${f.ext}”${nul(extAt + f.eo, f.extEnd)}. Yani ilk dosya “${f.full}”.`,
  ));
  else B.step(f.p + 4, 4, t(
    `The extensions block starts at ${hx(extAt)}: ${extWhy}. ${f.eo < esize ? `Extension offset ${hx(f.eo)} puts the extension at ${hx(extAt + f.eo)}, past the package end at ${hx(end)}` : `It holds ${size(t, esize)}, and extension offset ${hx(f.eo)} falls outside it${extAt + f.eo >= end ? ' and past the package end' : ''}`}: the first file has no extension to read.`,
    `Uzantılar bloğu ${hx(extAt)} konumunda başlar: ${extWhy}. ${f.eo < esize ? `${hx(f.eo)} uzantı ofseti uzantıyı ${hx(extAt + f.eo)} konumuna koyar; bu, ${hx(end)} konumundaki paket sonunun ötesinde` : `${size(t, esize)} tutar ve ${hx(f.eo)} uzantı ofseti onun dışında kalıyor${extAt + f.eo >= end ? ', paketin sonunu da aşıyor' : ''}`}: ilk dosyanın okunacak uzantısı yok.`,
  ));
  const dataWhy = round(extAt, esize);
  const start = t(`The data block starts at ${hx(dataAt)}: ${dataWhy}.`, `Veri bloğu ${hx(dataAt)} konumunda başlar: ${dataWhy}.`);
  let last = dataAt;
  if (one) {
    if (dataAt >= end) return B.step(f.p + 12, 8, `${start} ${t(`The package ends at ${hx(end)}, before it: there is no zlib stream to read.`, `Paket ondan önce, ${hx(end)} konumunda bitiyor: okunacak zlib akışı yok.`)}`);
    const z = cdata === NONE ? end : Math.min(dataAt + cdata, end);
    const zh = z - dataAt >= 2 && (b[dataAt]! & 15) === 8 && ((b[dataAt]! << 8) | b[dataAt + 1]!) % 31 === 0;
    B.step(dataAt, z - dataAt, `${start} ${t(
      `It holds ${size(t, z - dataAt)} of one zlib stream${zh ? `, opening with ${hx(b[dataAt]!)}: deflate` : ', but it does not open with a valid zlib header'}${cdata !== NONE && dataAt + cdata > end ? `, cut off: the header gives ${size(t, cdata)}` : ''}. The header says it inflates to ${size(t, data)}; data offsets count into those inflated bytes, so ${f.l[0]} is the ${size(t, f.sz)} from ${hx(f.off)} of the result.`,
      `Tek bir zlib akışının ${size(t, z - dataAt)}’ını tutar${zh ? `; ${hx(b[dataAt]!)} ile açılır: deflate` : ', ama geçerli bir zlib başlığıyla açılmıyor'}${cdata !== NONE && dataAt + cdata > end ? `; kesilmiş, başlık ${size(t, cdata)} verir` : ''}. Başlığa göre akış açılınca ${size(t, data)} verir; veri ofsetleri açılmış byte’ların içinden sayılır, yani ${f.l[1]} sonucun ${hx(f.off)} konumundan başlayan ${size(t, f.sz)}’lık kısmıdır.`,
    )}`);
    last = z;
  } else {
    const o = dataAt + f.off;
    if (o >= end) B.step(f.p + 12, 8, `${start} ${t(`Data offset ${hx(f.off)} puts ${f.l[0]} at ${hx(o)}, past the package end at ${hx(end)}: its bytes are not here.`, `${hx(f.off)} veri ofseti ${f.l[2]} başlangıcını ${hx(o)} konumuna koyar; bu, ${hx(end)} konumundaki paket sonunun ötesinde: byte’ları burada yok.`)}`);
    else {
      B.step(o, Math.min(f.len, end - o) || 1, `${start} ${f.z ? t(
        `Bit 1 is clear, so each file is its own zlib stream: ${f.l[0]} is the ${size(t, f.cs)} at ${hx(dataAt)} + ${hx(f.off)} = ${hx(o)}, which inflate to ${size(t, f.sz)}${o + f.cs > end ? `; only ${size(t, end - o)} are here before the package ends` : ''}.`,
        `Bit 1 kapalı, yani her dosya kendi zlib akışıdır: ${f.l[1]} ${hx(dataAt)} + ${hx(f.off)} = ${hx(o)} konumundaki ${size(t, f.cs)}’tır; açılınca ${size(t, f.sz)} olur${o + f.cs > end ? `; paket bitmeden önce yalnızca ${size(t, end - o)} burada` : ''}.`,
      ) : t(
        `Jump to ${hx(dataAt)} + ${hx(f.off)} = ${hx(o)} and read ${f.l[0]}, ${size(t, f.sz)} as they are${o + f.sz > end ? `; only ${size(t, end - o)} are here before the package ends` : ''}.`,
        `${hx(dataAt)} + ${hx(f.off)} = ${hx(o)} konumuna atla ve ${f.l[2]} ${size(t, f.sz)}’lık verisini olduğu gibi oku${o + f.sz > end ? `; paket bitmeden önce yalnızca ${size(t, end - o)} burada` : ''}.`,
      )}`);
      last = Math.min(o + f.len, end);
    }
  }

  // The other files: one step each at its data, or at its entry when the block is one zlib stream, then one step for the rest.
  const k = Math.min(n, TOUR_FILES);
  for (let i = 1; i < k; i++) {
    const x = entry(i);
    const o = dataAt + x.off;
    const named = x.full ? `“${x.full}”` : t('no name to read', 'okunacak adı yok');
    if (one || o >= end) B.step(x.p, ENTRY, t(
      `Entry ${i} at ${hx(x.p)}: ${named}, ${size(t, x.sz)} at data offset ${hx(x.off)}${one ? ' of the inflated block' : `, which is ${hx(o)}, past the package end`}.`,
      `${hx(x.p)} konumundaki ${i}. girdi: ${named}; ${one ? 'açılmış bloğun ' : ''}${hx(x.off)} veri ofsetinde ${size(t, x.sz)}${one ? '' : `; bu ${hx(o)} eder, paket sonunun ötesinde`}.`,
    ));
    else {
      B.step(o, Math.min(x.len, end - o) || 1, t(
        `Entry ${i} at ${hx(x.p)}: ${named}. Read its ${size(t, x.len)}${x.z ? ' of zlib stream' : ''} at ${hx(dataAt)} + ${hx(x.off)} = ${hx(o)}${x.z ? `, which inflate to ${size(t, x.sz)}` : ''}${o + x.len > end ? `; only ${size(t, end - o)} are here` : ''}.`,
        `${hx(x.p)} konumundaki ${i}. girdi: ${named}. ${size(t, x.len)}’lık ${x.z ? 'zlib akışını' : 'verisini'} ${hx(dataAt)} + ${hx(x.off)} = ${hx(o)} konumunda oku${x.z ? `; açılınca ${size(t, x.sz)} olur` : ''}${o + x.len > end ? `; yalnızca ${size(t, end - o)} burada` : ''}.`,
      ));
      last = Math.max(last, Math.min(o + x.len, end));
    }
  }
  if (n > k) {
    // the files not toured one by one still move where the stored data ends
    if (!one) for (let i = k; i < n; i++) {
      const p = ALIGN + i * ENTRY;
      const o = dataAt + r.u32(p + 12);
      if (o < end) last = Math.max(last, Math.min(o + stored(flags, r.u32(p + 16), r.u32(p + 20)).len, end));
    }
    B.step(ALIGN + k * ENTRY, (n - k) * ENTRY, t(
      `The other ${n - k} entries, up to ${hx(ALIGN + n * ENTRY)}, are read the same way: name, extension, then data offset and size.`,
      `${hx(ALIGN + n * ENTRY)} konumuna kadarki diğer ${n - k} girdi aynı biçimde okunur: ad, uzantı, ardından veri ofseti ve boyut.`,
    ));
  }
  if (n < count) {
    const o = ALIGN + n * ENTRY;
    B.step(o < end ? o : o - ENTRY, o < end ? end - o : ENTRY, t(
      `The header counts ${count} entries, but the package ends at ${hx(end)} after ${n}: the rest of the directory is missing.`,
      `Başlık ${count} girdi sayar, ama paket ${n} girdiden sonra ${hx(end)} konumunda bitiyor: dizinin geri kalanı eksik.`,
    ));
  }
  if (last < end) B.step(last, end - last, last === dataAt ? t(
    `No file has bytes here: the ${size(t, end - last)} from the data block start at ${hx(last)} to the package end at ${hx(end)} belong to no file.`,
    `Burada hiçbir dosyanın byte’ı yok: veri bloğunun ${hx(last)} konumundaki başından ${hx(end)} konumundaki paket sonuna kadarki ${size(t, end - last)} hiçbir dosyaya ait değil.`,
  ) : t(
    `The data ends at ${hx(last)}. The ${size(t, end - last)} from there to the package end at ${hx(end)} belong to no file: padding.`,
    `Veri ${hx(last)} konumunda biter. Oradan ${hx(end)} konumundaki paket sonuna kadarki ${size(t, end - last)} hiçbir dosyaya ait değil: dolgu.`,
  ));
  if (end < len) B.step(end, len - end, t(
    `The package size ends the package at ${hx(end)}; the ${size(t, len - end)} after it are trailing data that nothing points to.`,
    `Paket boyutu paketi ${hx(end)} konumunda bitirir; ardından gelen ${size(t, len - end)} hiçbir şeyin işaret etmediği artık veridir.`,
  ));
}
