import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq } from '../core/model';

/** Directory entries and pool strings mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 20_000;
const MAGIC = 0x51890ace;
const HDR = 0x17c;
const ALIGN = 0x800;
const ENTRY = 28;
const NONE = 0xffffffff;
const up = (x: number) => Math.ceil(x / ALIGN) * ALIGN;

/** Magic 0x51890ACE and version 4: later Volition packfiles share the magic but not the header. */
export function vppMatch(b: Uint8Array) {
  if (b.length < 8) return false;
  const r = reader(b, true);
  return r.u32(0) === MAGIC && r.u32(4) === 4;
}

export function vpp(b: Uint8Array, B: Builder) {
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
    }, t('Bit 0: the data block is zlib-compressed. Bit 1: the files are packed back to back as one stream.', 'Bit 0: veri bloğu zlib ile sıkıştırılmıştır. Bit 1: dosyalar tek akış olarak art arda paketlenir.')],
  ]);
  if (f._end > 0x14c)
    B.bits([
      { at: 0, name: t('Compressed', 'Sıkıştırılmış'), desc: t('The data block is one zlib stream.', 'Veri bloğu tek bir zlib akışıdır.') },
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
    ['cdata', 4, 'len', t('Compressed data size', 'Sıkıştırılmış veri boyutu'), (x) => (Number(x) === NONE ? t('0xFFFFFFFF (not compressed)', '0xFFFFFFFF (sıkıştırılmamış)') : by(x)), t('Size of the zlib stream; 0xFFFFFFFF when the data is stored.', 'zlib akışının boyutu; veri düz saklanıyorsa 0xFFFFFFFF.')],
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
  const files: { name: string; off: number; len: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p = ALIGN + i * ENTRY;
    const [no, eo, , off, len, clen] = [0, 4, 8, 12, 16, 20].map((k) => r.u32(p + k)) as number[];
    const name = namesAt + no! < end ? cstr(namesAt + no!, 256, Math.min(namesAt + nsize, end)) : '';
    const ext = extAt + eo! < end ? cstr(extAt + eo!, 256, Math.min(extAt + esize, end)) : '';
    files.push({ name: ext ? `${name}.${ext}` : name, off: off!, len: len! });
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
    if (flags & 1) {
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
        p = B.add(o, Math.min(x.len, end - o), 'dat', x.name || t('File data', 'Dosya verisi'), by(x.len), t('The stored bytes of one file, as the directory gives them.', 'Dizinin verdiği şekliyle bir dosyanın saklanan byte’ları.'));
      }
    }
    pad(p, end, t('Data padding', 'Veri dolgusu'));
  }

  if (end < b.length) {
    B.add(end, b.length - end, 'dat', t('Trailing data', 'Artık veri'), by(b.length - end), t('Bytes after the package size the header gives; no part of the package points to them.', 'Başlığın verdiği paket boyutundan sonraki byte’lar; paketin hiçbir kısmı onlara işaret etmez.'));
    B.trailing();
  }
}
