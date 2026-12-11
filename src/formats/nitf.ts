import { at, by, reader } from '../core/bytes';
import type { Builder, Kind } from '../core/model';

/** NITF 2.1 and its NATO twin NSIF 1.0 share one layout (MIL-STD-2500C, STANAG 4545). */
const VERSIONS = ['NITF02.10', 'NSIF01.00'];
/** Fixed fields of a file header with no segments: FHDR through XHDL. */
const MIN_HL = 388;

export function nitfMatch(b: Uint8Array) {
  if (!VERSIONS.some((v) => at(b, 0, v))) return false;
  // CLEVEL is two digits and STYPE is always "BF01"
  return b.length < 15 || (b[9]! >= 0x30 && b[9]! <= 0x39 && b[10]! >= 0x30 && b[10]! <= 0x39 && at(b, 11, 'BF01'));
}

const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : 0);
const date = (s: string) => (/^\d{14}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12)}` : s);

export function nitf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  let p = 0;
  /** One fixed-width ASCII field; returns its trimmed text. `code` is the field's mnemonic in the standard. */
  const f = (code: string, n: number, k: Kind, name: string, desc = '', fmt?: (v: string) => string) => {
    const v = r.str(p, n).trim();
    B.add(p, n, k, name, fmt ? fmt(v) : v, desc ? `${code}: ${desc}` : code);
    p += n;
    return v;
  };
  /** A count or length field just read: zero-padded digits only; anything else counts as 0 and is marked wrong. */
  const int = (v: string) => {
    if (p <= b.length && !/^\d+$/.test(v)) B.bad();
    return num(v);
  };
  const len = (v: string) => by(num(v));
  const px = (v: string) => `${num(v)} px`;
  const yn = (m: Record<string, string>) => (v: string) => (m[v] ? `${v} (${m[v]})` : v);

  const classes = { U: t('unclassified', 'tasnif dışı'), R: t('restricted', 'hizmete özel'), C: t('confidential', 'özel'), S: t('secret', 'gizli'), T: t('top secret', 'çok gizli') };
  /** The 167-byte security block every header and subheader carries; `x` is its mnemonic prefix (FS, IS, TS, …). */
  const security = (x: string) => {
    f(x + 'CLAS', 1, 'hdr', t('Security classification', 'Güvenlik sınıfı'), t('U, R, C, S or T.', 'U, R, C, S ya da T.'), yn(classes));
    f(x + 'CLSY', 2, 'hdr', t('Classification system', 'Sınıflandırma sistemi'), t('Country code of the system the classification follows; blank when unclassified.', 'Sınıflandırmanın izlediği sistemin ülke kodu; gizli değilse boş.'));
    f(x + 'CODE', 11, 'str', t('Codewords', 'Kod sözcükleri'));
    f(x + 'CTLH', 2, 'str', t('Control and handling', 'Denetim ve işleme'));
    f(x + 'REL', 20, 'str', t('Release instructions', 'Dağıtım talimatı'));
    f(x + 'DCTP', 2, 'hdr', t('Declassification type', 'Gizlilik kaldırma türü'));
    f(x + 'DCDT', 8, 'hdr', t('Declassification date', 'Gizlilik kaldırma tarihi'));
    f(x + 'DCXM', 4, 'hdr', t('Declassification exemption', 'Gizlilik kaldırma istisnası'));
    f(x + 'DG', 1, 'hdr', t('Downgrade', 'Derece düşürme'));
    f(x + 'DGDT', 8, 'hdr', t('Downgrade date', 'Derece düşürme tarihi'));
    f(x + 'CLTX', 43, 'str', t('Classification text', 'Sınıflandırma metni'));
    f(x + 'CATP', 1, 'hdr', t('Classification authority type', 'Sınıflandırma makamı türü'));
    f(x + 'CAUT', 40, 'str', t('Classification authority', 'Sınıflandırma makamı'));
    f(x + 'CRSN', 1, 'hdr', t('Classification reason', 'Sınıflandırma nedeni'));
    f(x + 'SRDT', 8, 'hdr', t('Security source date', 'Güvenlik kaynağı tarihi'));
    f(x + 'CTLN', 15, 'str', t('Security control number', 'Güvenlik denetim numarası'));
  };
  /** A length-prefixed extension block (user-defined or extended data, holding TREs): length, overflow pointer, data. */
  const ext = (code: string, name: string) => {
    const n = int(f(code + 'L', 5, 'len', t(`${name} length`, `${name} uzunluğu`), t('0 when the block is absent; else 3 bytes of overflow pointer plus the TREs.', 'Blok yoksa 0; değilse 3 byte taşma işaretçisi ve TRE’ler.'), len));
    if (n < 3) return;
    f(code + 'OFL', 3, 'hdr', t(`${name} overflow`, `${name} taşması`), t('Number of the DES that holds TREs that did not fit; 000 when none.', 'Sığmayan TRE’leri tutan DES’in numarası; yoksa 000.'));
    B.add(p, n - 3, 'dat', name, by(n - 3), t('Tagged record extensions: a 6-character tag, a 5-digit length, then the data.', 'Etiketli kayıt uzantıları: 6 karakterlik etiket, 5 basamaklı uzunluk, ardından veri.'));
    p += n - 3;
  };

  B.group(t('File header', 'Dosya başlığı'));
  f('FHDR', 4, 'sig', t('File profile name', 'Dosya profili adı'), t('NITF, or NSIF for the NATO profile.', 'NITF ya da NATO profili için NSIF.'));
  f('FVER', 5, 'sig', t('File version', 'Dosya sürümü'), t('02.10 for NITF 2.1, 01.00 for NSIF 1.0.', 'NITF 2.1 için 02.10, NSIF 1.0 için 01.00.'));
  const levels: Record<string, [string, string]> = { '03': ['2048', '50 MB'], '05': ['8192', '1 GB'], '06': ['65 536', '2 GB'], '07': ['99 999 999', '10 GB'] };
  f('CLEVEL', 2, 'hdr', t('Complexity level', 'Karmaşıklık düzeyi'), t('The smallest reader class that must handle the file: it bounds image size, file size and segment counts.', 'Dosyayı işlemesi gereken en küçük okuyucu sınıfı: görüntü boyutunu, dosya boyutunu ve bölüm sayılarını sınırlar.'), (v) => {
    const l = levels[v];
    return l ? t(`${v} (up to ${l[0]} × ${l[0]} px, ${l[1]})`, `${v} (en fazla ${l[0]} × ${l[0]} px, ${l[1]})`) : v === '09' ? t('09 (no limit)', '09 (sınırsız)') : v;
  });
  f('STYPE', 4, 'sig', t('Standard type', 'Standart türü'), t('Always BF01: the ISO/IEC 12087-5 Basic Image Interchange Format.', 'Her zaman BF01: ISO/IEC 12087-5 Temel Görüntü Değişim Biçimi.'));
  f('OSTAID', 10, 'str', t('Originating station', 'Kaynak istasyon'), t('Identifies the system or station that made the file.', 'Dosyayı üreten sistemi ya da istasyonu tanımlar.'));
  f('FDT', 14, 'hdr', t('File date and time', 'Dosya tarihi ve saati'), t('CCYYMMDDhhmmss in UTC.', 'UTC olarak CCYYMMDDhhmmss.'), date);
  f('FTITLE', 80, 'str', t('File title', 'Dosya başlığı metni'));
  if (p > b.length) return B.short(b.length);

  B.group(t('File security', 'Dosya güvenliği'));
  security('FS');
  f('FSCOP', 5, 'hdr', t('File copy number', 'Dosya kopya numarası'), t('00000 when copies are not tracked.', 'Kopyalar izlenmiyorsa 00000.'));
  f('FSCPYS', 5, 'hdr', t('Number of copies', 'Kopya sayısı'));
  f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'), t('0: not encrypted; the only value the standard defines.', '0: şifresiz; standardın tanımladığı tek değer.'), yn({ '0': t('not encrypted', 'şifresiz') }));
  if (p > b.length) return B.short(b.length);

  B.group(t('Originator', 'Kaynak'));
  const hex = (o: number) => (b[o] ?? 0).toString(16).toUpperCase().padStart(2, '0');
  B.add(p, 3, 'hdr', t('Background colour', 'Arka plan rengi'), `#${hex(p)}${hex(p + 1)}${hex(p + 2)}`, t('FBKGC: three binary bytes, red, green, blue, for areas no image covers.', 'FBKGC: hiçbir görüntünün kaplamadığı alanlar için kırmızı, yeşil, mavi olarak üç ikili byte.'));
  p += 3;
  f('ONAME', 24, 'str', t('Originator name', 'Kaynak adı'));
  f('OPHONE', 18, 'str', t('Originator phone', 'Kaynak telefonu'));

  B.group(t('Segment table', 'Bölüm tablosu'));
  const fl = int(f('FL', 12, 'len', t('File length', 'Dosya uzunluğu'), t('Bytes in the whole file, header included; 999999999999 when it was streamed.', 'Başlık dahil tüm dosyanın byte sayısı; akışla yazıldıysa 999999999999.'), len));
  const hl = int(f('HL', 6, 'len', t('Header length', 'Başlık uzunluğu'), t('Bytes in this file header; the first segment starts here.', 'Bu dosya başlığının byte sayısı; ilk bölüm burada başlar.'), len));
  /** Segment kinds in file order: count mnemonic, subheader and data length widths. */
  const kinds = [
    { k: 'image', c: 'NUMI', sh: ['LISH', 6], d: ['LI', 10], en: 'Image', tr: 'Görüntü' },
    { k: 'graphic', c: 'NUMS', sh: ['LSSH', 4], d: ['LS', 6], en: 'Graphic', tr: 'Grafik' },
    { k: 'reserved', c: 'NUMX', sh: ['', 0], d: ['', 0], en: 'Reserved', tr: 'Ayrılmış' },
    { k: 'text', c: 'NUMT', sh: ['LTSH', 4], d: ['LT', 5], en: 'Text', tr: 'Metin' },
    { k: 'des', c: 'NUMDES', sh: ['LDSH', 4], d: ['LD', 9], en: 'DES', tr: 'DES' },
    { k: 'res', c: 'NUMRES', sh: ['LRESH', 4], d: ['LRE', 7], en: 'Reserved extension', tr: 'Ayrılmış uzantı' },
  ] as const;
  const segs: { k: (typeof kinds)[number]['k']; i: number; sh: number; d: number }[] = [];
  for (const s of kinds) {
    if (p >= b.length) break;
    const count = int(f(s.c, 3, 'len', t(`${s.en} segments`, `${s.tr} bölümleri`), s.k === 'reserved' ? t('Reserved for future use; always 000.', 'İleride kullanım için ayrılmış; her zaman 000.') : '', (v) => String(num(v))));
    if (!s.sh[1]) continue;
    for (let i = 1; i <= count; i++) {
      if (p >= b.length) {
        B.short(b.length);
        break;
      }
      const sh = int(f(s.sh[0] + i, s.sh[1], 'len', t(`${s.en} subheader length`, `${s.tr} alt başlık uzunluğu`), '', len));
      const d = int(f(s.d[0] + i, s.d[1], 'len', t(`${s.en} length`, `${s.tr} uzunluğu`), '', len));
      segs.push({ k: s.k, i, sh, d });
    }
  }
  if (p < b.length) {
    ext('UDHD', t('User-defined header data', 'Kullanıcı tanımlı başlık verisi'));
    if (p < b.length) ext('XHD', t('Extended header data', 'Genişletilmiş başlık verisi'));
  }
  const end = fl > 0 && fl < 999999999999 ? fl : b.length;
  if (end > b.length || p < MIN_HL || p > b.length) B.short(b.length);

  let o = hl >= p ? hl : p;
  for (const s of segs) {
    if (o >= b.length) break;
    const sub = Math.min(s.sh, b.length - o);
    const data = o + s.sh;
    p = o;
    if (s.k === 'image') {
      B.group(t(`Image subheader ${s.i}`, `Görüntü alt başlığı ${s.i}`));
      const im = image(data);
      if (data < b.length && s.d) {
        B.group(t(`Image data ${s.i}`, `Görüntü verisi ${s.i}`));
        B.add(data, s.d, 'dat', t('Image data', 'Görüntü verisi'), im, t('Pixels in the order the image mode gives, or the compressed stream the compression field names.', 'Görüntü kipinin verdiği sırada pikseller ya da sıkıştırma alanının adlandırdığı sıkıştırılmış akış.'));
      }
    } else if (s.k === 'graphic') {
      B.group(t(`Graphic subheader ${s.i}`, `Grafik alt başlığı ${s.i}`));
      f('SY', 2, 'sig', t('Segment type', 'Bölüm türü'));
      f('SID', 10, 'str', t('Graphic identifier', 'Grafik kimliği'));
      f('SNAME', 20, 'str', t('Graphic name', 'Grafik adı'));
      security('SS');
      f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
      f('SFMT', 1, 'hdr', t('Graphic type', 'Grafik türü'), t('C: Computer Graphics Metafile.', 'C: Computer Graphics Metafile.'));
      f('SSTRUCT', 13, 'hdr', t('Reserved', 'Ayrılmış'));
      f('SDLVL', 3, 'hdr', t('Display level', 'Görüntüleme düzeyi'));
      f('SALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'));
      f('SLOC', 10, 'hdr', t('Graphic location', 'Grafik konumu'), t('Row and column, 5 digits each, relative to the attached segment.', 'Bağlı bölüme göre satır ve sütun, her biri 5 basamak.'));
      f('SBND1', 10, 'hdr', t('First bound', 'İlk sınır'));
      f('SCOLOR', 1, 'hdr', t('Graphic colour', 'Grafik rengi'), t('C: colour, M: monochrome.', 'C: renkli, M: tek renk.'));
      f('SBND2', 10, 'hdr', t('Second bound', 'İkinci sınır'));
      f('SRES2', 2, 'hdr', t('Reserved', 'Ayrılmış'));
      ext('SXSHD', t('Extended subheader data', 'Genişletilmiş alt başlık verisi'));
      seg(data, s.d, t(`Graphic data ${s.i}`, `Grafik verisi ${s.i}`), t('Graphic data', 'Grafik verisi'), by(s.d), t('A CGM drawing.', 'Bir CGM çizimi.'));
    } else if (s.k === 'text') {
      B.group(t(`Text subheader ${s.i}`, `Metin alt başlığı ${s.i}`));
      f('TE', 2, 'sig', t('Segment type', 'Bölüm türü'));
      f('TEXTID', 7, 'str', t('Text identifier', 'Metin kimliği'));
      f('TXTALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'));
      f('TXTDT', 14, 'hdr', t('Text date and time', 'Metin tarihi ve saati'), '', date);
      f('TXTITL', 80, 'str', t('Text title', 'Metin başlığı'));
      security('TS');
      f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
      f('TXTFMT', 3, 'hdr', t('Text format', 'Metin biçimi'), '', yn({ STA: t('standard ASCII', 'standart ASCII'), MTF: t('USMTF message', 'USMTF iletisi'), UT1: t('extended character set', 'genişletilmiş karakter kümesi'), U8S: t('UTF-8 subset', 'UTF-8 alt kümesi') }));
      ext('TXSHD', t('Extended subheader data', 'Genişletilmiş alt başlık verisi'));
      seg(data, s.d, t(`Text ${s.i}`, `Metin ${s.i}`), t('Text', 'Metin'), r.str(data, Math.min(s.d, 160)).trim(), t('Lines end in CR LF.', 'Satırlar CR LF ile biter.'));
    } else {
      const des = s.k === 'des';
      const x = des ? 'DES' : 'RES';
      B.group(des ? t(`DES subheader ${s.i}`, `DES alt başlığı ${s.i}`) : t(`Reserved extension subheader ${s.i}`, `Ayrılmış uzantı alt başlığı ${s.i}`));
      f(des ? 'DE' : 'RE', 2, 'sig', t('Segment type', 'Bölüm türü'));
      const id = f(x + 'ID', 25, 'str', t(`${x} identifier`, `${x} kimliği`), des ? t('Names the data extension; TRE_OVERFLOW holds TREs that did not fit a header.', 'Veri uzantısını adlandırır; TRE_OVERFLOW bir başlığa sığmayan TRE’leri tutar.') : '');
      f(x + 'VER', 2, 'hdr', t(`${x} version`, `${x} sürümü`));
      security(x);
      if (des && id === 'TRE_OVERFLOW') {
        f('DESOFLW', 6, 'hdr', t('Overflowed header type', 'Taşan başlık türü'));
        f('DESITEM', 3, 'hdr', t('Overflowed item', 'Taşan öğe'));
      }
      const n = int(f(x + 'SHL', 4, 'len', t(`${x} user subheader length`, `${x} kullanıcı alt başlığı uzunluğu`), '', len));
      if (n) {
        B.add(p, n, 'dat', t(`${x} user subheader`, `${x} kullanıcı alt başlığı`), by(n));
        p += n;
      }
      seg(data, s.d, des ? t(`DES data ${s.i}`, `DES verisi ${s.i}`) : t(`Reserved extension data ${s.i}`, `Ayrılmış uzantı verisi ${s.i}`), t(`${x} data`, `${x} verisi`), by(s.d));
    }
    // subheader bytes the fixed fields did not reach
    if (p < o + sub) B.add(p, o + sub - p, 'dat', t('Rest of subheader', 'Alt başlığın kalanı'), by(o + sub - p));
    o = data + s.d;
  }

  const last = Math.max(o, p);
  if (last < b.length && end <= b.length && last >= end) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(last, b.length - last, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - last), t('Bytes past the file length the header gives.', 'Başlığın verdiği dosya uzunluğundan sonraki byte’lar.'));
    B.trailing();
  }
  if (o > b.length) B.short(b.length);

  function seg(o: number, n: number, group: string, name: string, val: string, desc = '') {
    if (!n || o >= b.length) return;
    B.group(group);
    B.add(o, n, 'dat', name, val, desc);
  }

  /** The image subheader at p; returns the image data's summary. */
  function image(data: number) {
    f('IM', 2, 'sig', t('Segment type', 'Bölüm türü'), t('IM marks an image subheader.', 'IM bir görüntü alt başlığını işaretler.'));
    f('IID1', 10, 'str', t('Image identifier 1', 'Görüntü kimliği 1'));
    f('IDATIM', 14, 'hdr', t('Image date and time', 'Görüntü tarihi ve saati'), t('When the image was acquired, CCYYMMDDhhmmss.', 'Görüntünün elde edildiği an, CCYYMMDDhhmmss.'), date);
    f('TGTID', 17, 'str', t('Target identifier', 'Hedef kimliği'));
    f('IID2', 80, 'str', t('Image identifier 2', 'Görüntü kimliği 2'), t('Free-text title of the image.', 'Görüntünün serbest metin başlığı.'));
    security('IS');
    f('ENCRYP', 1, 'hdr', t('Encryption', 'Şifreleme'));
    f('ISORCE', 42, 'str', t('Image source', 'Görüntü kaynağı'), t('Sensor or source of the image.', 'Görüntünün algılayıcısı ya da kaynağı.'));
    const rows = int(f('NROWS', 8, 'len', t('Rows', 'Satırlar'), t('Significant rows of pixels.', 'Anlamlı piksel satırları.'), px));
    const cols = int(f('NCOLS', 8, 'len', t('Columns', 'Sütunlar'), t('Significant columns of pixels.', 'Anlamlı piksel sütunları.'), px));
    f('PVTYPE', 3, 'hdr', t('Pixel value type', 'Piksel değer türü'), '', yn({ INT: t('unsigned integer', 'işaretsiz tamsayı'), B: t('bi-level', 'iki düzeyli'), SI: t('signed integer', 'işaretli tamsayı'), R: t('real', 'gerçel'), C: t('complex', 'karmaşık') }));
    f('IREP', 8, 'hdr', t('Image representation', 'Görüntü gösterimi'), t('How the bands make a picture: MONO, RGB, RGB/LUT, MULTI, YCbCr601, …', 'Bantların nasıl resim oluşturduğu: MONO, RGB, RGB/LUT, MULTI, YCbCr601, …'));
    f('ICAT', 8, 'hdr', t('Image category', 'Görüntü kategorisi'), t('VIS for visible light; IR, SAR, MS and others for other sensors.', 'Görünür ışık için VIS; diğer algılayıcılar için IR, SAR, MS ve diğerleri.'));
    f('ABPP', 2, 'hdr', t('Actual bits per pixel', 'Gerçek piksel başına bit'), t('Significant bits in each stored pixel value.', 'Saklanan her piksel değerindeki anlamlı bit.'), (v) => `${num(v)} bit`);
    f('PJUST', 1, 'hdr', t('Pixel justification', 'Piksel hizalaması'), t('R: significant bits at the right of the stored value; L: at the left.', 'R: anlamlı bitler saklanan değerin sağında; L: solunda.'));
    const ic = f('ICORDS', 1, 'hdr', t('Image coordinate system', 'Görüntü koordinat sistemi'), t('Blank when there are no corner coordinates.', 'Köşe koordinatı yoksa boş.'), yn({ U: 'UTM MGRS', G: t('geographic', 'coğrafi'), N: t('UTM north', 'UTM kuzey'), S: t('UTM south', 'UTM güney'), D: t('decimal degrees', 'ondalık derece') }));
    if (ic) f('IGEOLO', 60, 'str', t('Image geolocation', 'Görüntü coğrafi konumu'), t('Four corners, 15 characters each: first row first column, first row last column, last row last column, last row first column.', 'Her biri 15 karakterlik dört köşe: ilk satır ilk sütun, ilk satır son sütun, son satır son sütun, son satır ilk sütun.'));
    const nicom = int(f('NICOM', 1, 'len', t('Image comments', 'Görüntü yorumları'), t('Number of 80-character comments that follow.', 'Ardından gelen 80 karakterlik yorum sayısı.')));
    for (let i = 1; i <= nicom; i++) f('ICOM' + i, 80, 'str', t(`Image comment ${i}`, `Görüntü yorumu ${i}`));
    const comp = f('IC', 2, 'hdr', t('Compression', 'Sıkıştırma'), t('NC: none. An M prefix means a block mask precedes the data.', 'NC: yok. M öneki verinin önünde bir blok maskesi olduğunu belirtir.'), yn({ NC: t('not compressed', 'sıkıştırmasız'), NM: t('not compressed, block mask', 'sıkıştırmasız, blok maskeli'), C1: t('bi-level, ITU-T T.4', 'iki düzeyli, ITU-T T.4'), C3: 'JPEG', M3: t('JPEG, block mask', 'JPEG, blok maskeli'), C4: t('vector quantization', 'vektör nicemleme'), C5: t('lossless JPEG', 'kayıpsız JPEG'), C8: 'JPEG 2000', M8: t('JPEG 2000, block mask', 'JPEG 2000, blok maskeli'), I1: t('downsampled JPEG', 'alt örneklenmiş JPEG') }));
    if (comp !== 'NC' && comp !== 'NM') f('COMRAT', 4, 'hdr', t('Compression rate', 'Sıkıştırma oranı'));
    let bands = int(f('NBANDS', 1, 'len', t('Bands', 'Bantlar'), t('Bands in the image; 0 means the count is in XBANDS.', 'Görüntüdeki bant sayısı; 0 ise sayı XBANDS’tedir.')));
    if (!bands) bands = int(f('XBANDS', 5, 'len', t('Extended band count', 'Genişletilmiş bant sayısı')));
    for (let i = 1; i <= bands && p < b.length; i++) {
      f('IREPBAND' + i, 2, 'hdr', t('Band representation', 'Bant gösterimi'), t('This band’s role: M, R, G, B, LU, Y, Cb, Cr or blank.', 'Bu bandın rolü: M, R, G, B, LU, Y, Cb, Cr ya da boş.'));
      f('ISUBCAT' + i, 6, 'hdr', t('Band subcategory', 'Bant alt kategorisi'), t('Often the wavelength for multispectral bands.', 'Çok bantlı görüntülerde çoğunlukla dalga boyu.'));
      f('IFC' + i, 1, 'hdr', t('Filter condition', 'Filtre durumu'), t('Always N.', 'Her zaman N.'));
      f('IMFLT' + i, 3, 'hdr', t('Standard filter code', 'Standart filtre kodu'));
      const luts = int(f('NLUTS' + i, 1, 'len', t('Lookup tables', 'Arama tabloları'), t('0 to 4 lookup tables for this band.', 'Bu bant için 0 ile 4 arası arama tablosu.')));
      if (luts) {
        const ne = int(f('NELUT' + i, 5, 'len', t('Lookup table entries', 'Arama tablosu girdileri')));
        B.add(p, ne * luts, 'dat', t('Lookup tables', 'Arama tabloları'), t(`${luts} × ${ne} entries`, `${luts} × ${ne} girdi`));
        p += ne * luts;
      }
    }
    f('ISYNC', 1, 'hdr', t('Image sync code', 'Görüntü eşzamanlama kodu'), t('Always 0.', 'Her zaman 0.'));
    f('IMODE', 1, 'hdr', t('Image mode', 'Görüntü kipi'), t('How the bands are interleaved in the data.', 'Bantların veride nasıl iç içe geçtiği.'), yn({ B: t('band interleaved by block', 'bloğa göre bant iç içe'), P: t('pixel interleaved', 'piksele göre iç içe'), R: t('band interleaved by row', 'satıra göre bant iç içe'), S: t('band sequential', 'bant sıralı') }));
    f('NBPR', 4, 'len', t('Blocks per row', 'Satır başına blok'), '', (v) => String(num(v)));
    f('NBPC', 4, 'len', t('Blocks per column', 'Sütun başına blok'), '', (v) => String(num(v)));
    f('NPPBH', 4, 'len', t('Pixels per block, horizontal', 'Blok başına yatay piksel'), t('0000 means the block is as wide as the image (only with one block per row).', '0000 bloğun görüntü kadar geniş olduğunu belirtir (satır başına tek blok varsa).'), px);
    f('NPPBV', 4, 'len', t('Pixels per block, vertical', 'Blok başına dikey piksel'), '', px);
    const nbpp = int(f('NBPP', 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), t('Bits each pixel value takes in each band, before compression.', 'Her piksel değerinin her bantta sıkıştırmadan önce kapladığı bit.'), (v) => `${num(v)} bit`));
    f('IDLVL', 3, 'hdr', t('Display level', 'Görüntüleme düzeyi'), t('Drawing order among segments; lower levels are drawn first.', 'Bölümler arası çizim sırası; düşük düzeyler önce çizilir.'));
    f('IALVL', 3, 'hdr', t('Attachment level', 'Bağlanma düzeyi'), t('Display level of the segment this one is attached to; 000 for none.', 'Bu bölümün bağlı olduğu bölümün görüntüleme düzeyi; yoksa 000.'));
    f('ILOC', 10, 'hdr', t('Image location', 'Görüntü konumu'), t('Row and column of the first pixel, 5 digits each, relative to the attached segment.', 'İlk pikselin bağlı bölüme göre satır ve sütunu, her biri 5 basamak.'));
    f('IMAG', 4, 'hdr', t('Image magnification', 'Görüntü büyütmesi'));
    if (p < data) ext('UDID', t('User-defined image data', 'Kullanıcı tanımlı görüntü verisi'));
    if (p < data) ext('IXSHD', t('Image extended subheader data', 'Görüntü genişletilmiş alt başlık verisi'));
    const what = t(`${cols} × ${rows} px × ${bands} band × ${nbpp} bit`, `${cols} × ${rows} px × ${bands} bant × ${nbpp} bit`);
    return comp === 'NC' || comp === 'NM' ? what : `${comp} · ${what}`;
  }
}
