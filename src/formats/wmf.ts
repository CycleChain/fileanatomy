import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { type Builder, size as sz } from '../core/model';

/** Records mapped one by one; the rest up to META_EOF is one field. */
const MAX_RECORDS = 5_000;
const KEY = 0x9ac6cdd7;
const PLACEABLE = 22;
const HDR = 18;

/** META_* function numbers from MS-WMF 2.1.1.1 (RecordType). */
const FN: Record<number, string> = {
  0x0000: 'EOF', 0x0035: 'REALIZEPALETTE', 0x0037: 'SETPALENTRIES', 0x0102: 'SETBKMODE', 0x0103: 'SETMAPMODE', 0x0104: 'SETROP2',
  0x0105: 'SETRELABS', 0x0106: 'SETPOLYFILLMODE', 0x0107: 'SETSTRETCHBLTMODE', 0x0108: 'SETTEXTCHAREXTRA', 0x0127: 'RESTOREDC',
  0x012a: 'INVERTREGION', 0x012b: 'PAINTREGION', 0x012c: 'SELECTCLIPREGION', 0x012d: 'SELECTOBJECT', 0x012e: 'SETTEXTALIGN',
  0x0139: 'RESIZEPALETTE', 0x0142: 'DIBCREATEPATTERNBRUSH', 0x0149: 'SETLAYOUT', 0x0201: 'SETBKCOLOR', 0x0209: 'SETTEXTCOLOR',
  0x020a: 'SETTEXTJUSTIFICATION', 0x020b: 'SETWINDOWORG', 0x020c: 'SETWINDOWEXT', 0x020d: 'SETVIEWPORTORG', 0x020e: 'SETVIEWPORTEXT',
  0x020f: 'OFFSETWINDOWORG', 0x0211: 'OFFSETVIEWPORTORG', 0x0213: 'LINETO', 0x0214: 'MOVETO', 0x0220: 'OFFSETCLIPRGN', 0x0228: 'FILLREGION',
  0x0231: 'SETMAPPERFLAGS', 0x0234: 'SELECTPALETTE', 0x0324: 'POLYGON', 0x0325: 'POLYLINE', 0x0410: 'SCALEWINDOWEXT',
  0x0412: 'SCALEVIEWPORTEXT', 0x0415: 'EXCLUDECLIPRECT', 0x0416: 'INTERSECTCLIPRECT', 0x0418: 'ELLIPSE', 0x0419: 'FLOODFILL',
  0x041b: 'RECTANGLE', 0x041f: 'SETPIXEL', 0x0429: 'FRAMEREGION', 0x0436: 'ANIMATEPALETTE', 0x0521: 'TEXTOUT', 0x0538: 'POLYPOLYGON',
  0x0548: 'EXTFLOODFILL', 0x061c: 'ROUNDRECT', 0x061d: 'PATBLT', 0x0626: 'ESCAPE', 0x06ff: 'CREATEREGION', 0x0817: 'ARC', 0x081a: 'PIE',
  0x0830: 'CHORD', 0x0922: 'BITBLT', 0x0940: 'DIBBITBLT', 0x0a32: 'EXTTEXTOUT', 0x0b23: 'STRETCHBLT', 0x0b41: 'DIBSTRETCHBLT',
  0x0d33: 'SETDIBTODEV', 0x0f43: 'STRETCHDIB', 0x001e: 'SAVEDC', 0x00f7: 'CREATEPALETTE', 0x01f0: 'DELETEOBJECT',
  0x01f9: 'CREATEPATTERNBRUSH', 0x02fa: 'CREATEPENINDIRECT', 0x02fb: 'CREATEFONTINDIRECT', 0x02fc: 'CREATEBRUSHINDIRECT',
};
const MAP_MODE = ['', 'MM_TEXT', 'MM_LOMETRIC', 'MM_HIMETRIC', 'MM_LOENGLISH', 'MM_HIENGLISH', 'MM_TWIPS', 'MM_ISOTROPIC', 'MM_ANISOTROPIC'];
const PEN = ['PS_SOLID', 'PS_DASH', 'PS_DOT', 'PS_DASHDOT', 'PS_DASHDOTDOT', 'PS_NULL', 'PS_INSIDEFRAME', 'PS_USERSTYLE', 'PS_ALTERNATE'];
const CAP = ['', 'PS_ENDCAP_SQUARE', 'PS_ENDCAP_FLAT'];
const JOIN = ['', 'PS_JOIN_BEVEL', 'PS_JOIN_MITER'];
const BRUSH = ['BS_SOLID', 'BS_NULL', 'BS_HATCHED', 'BS_PATTERN', 'BS_INDEXED', 'BS_DIBPATTERN', 'BS_DIBPATTERNPT', 'BS_PATTERN8X8', 'BS_DIBPATTERN8X8', 'BS_MONOPATTERN'];
const ROP: Record<number, string> = { 0x00cc0020: 'SRCCOPY', 0x00ee0086: 'SRCPAINT', 0x008800c6: 'SRCAND', 0x00660046: 'SRCINVERT', 0x00f00021: 'PATCOPY', 0x00000042: 'BLACKNESS', 0x00ff0062: 'WHITENESS' };
const h4 = (x: number) => '0x' + x.toString(16).toUpperCase().padStart(4, '0');
const UNITS: Record<number, string> = { 1440: 'twips', 576: '1/576 inch', 1000: '1/1000 inch', 2540: '0.01 mm', 254: '0.1 mm' };

/** META_HEADER: type 1 or 2, header size 9 words, version 0x0100 or 0x0300. */
const header = (b: Uint8Array, o: number) => {
  if (b.length < o + HDR) return false;
  const r = reader(b, true);
  return (r.u16(o) === 1 || r.u16(o) === 2) && r.u16(o + 2) === 9 && (r.u16(o + 4) === 0x100 || r.u16(o + 4) === 0x300);
};

/** A placeable header (key 0x9AC6CDD7) followed by a valid META_HEADER, or a META_HEADER at offset 0. */
export function wmfMatch(b: Uint8Array) {
  if (b.length >= 4 && reader(b, true).u32(0) === KEY) return header(b, PLACEABLE);
  return header(b, 0);
}

/** Some writers count the placeable header in the file size too: the size is the whole file, and META_EOF is its last 6 bytes. */
const countsAll = (b: Uint8Array, base: number, words: number) => base > 0 && words * 2 === b.length && [3, 0, 0, 0, 0, 0].every((x, i) => b[b.length - 6 + i] === x);

type P = 'i16' | 'u16' | 'color' | 'obj' | 'map' | 'bk' | 'pen' | 'brush' | 'rop' | 'pts' | 'text' | 'dib';
/** Parameters of the records decoded here, in file order (MS-WMF stores most coordinates last-first). */
const params = (t: T): Record<number, [P, string][]> => {
  const yx: [P, string][] = [['i16', 'Y'], ['i16', 'X']];
  const box: [P, string][] = [['i16', t('Bottom', 'Alt')], ['i16', t('Right', 'Sağ')], ['i16', t('Top', 'Üst')], ['i16', t('Left', 'Sol')]];
  const colour: [P, string][] = [['color', t('Colour', 'Renk')]];
  const obj: [P, string][] = [['obj', t('Object index', 'Nesne dizini')]];
  return {
    0x0103: [['map', t('Map mode', 'Eşleme kipi')]],
    0x0102: [['bk', t('Background mode', 'Arka plan kipi')]],
    0x020b: yx, 0x020c: yx, 0x020d: yx, 0x020e: yx, 0x020f: yx, 0x0211: yx, 0x0213: yx, 0x0214: yx,
    0x041b: box, 0x0418: box, 0x0415: box, 0x0416: box,
    0x061c: [['i16', t('Corner height', 'Köşe yüksekliği')], ['i16', t('Corner width', 'Köşe genişliği')], ...box],
    0x0201: colour, 0x0209: colour,
    0x012d: obj, 0x01f0: obj, 0x0234: obj,
    0x02fa: [['pen', t('Pen style', 'Kalem stili')], ['i16', t('Pen width', 'Kalem kalınlığı')], ['i16', t('Pen width (unused)', 'Kalem kalınlığı (kullanılmaz)')], ...colour],
    0x02fc: [['brush', t('Brush style', 'Fırça stili')], ...colour, ['u16', t('Hatch style', 'Tarama stili')]],
    0x0324: [['pts', '']], 0x0325: [['pts', '']],
    0x0521: [['text', '']],
    0x0f43: [['rop', t('Raster operation', 'Raster işlemi')], ['u16', t('Colour usage', 'Renk kullanımı')], ['i16', t('Source height', 'Kaynak yüksekliği')], ['i16', t('Source width', 'Kaynak genişliği')], ['i16', t('Source Y', 'Kaynak Y')], ['i16', t('Source X', 'Kaynak X')], ['i16', t('Destination height', 'Hedef yüksekliği')], ['i16', t('Destination width', 'Hedef genişliği')], ['i16', t('Destination Y', 'Hedef Y')], ['i16', t('Destination X', 'Hedef X')], ['dib', '']],
  };
};

export function wmf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const s16 = (o: number) => (r.u16(o) << 16) >> 16;
  const P = params(t);
  let p = 0;
  tour(b, B);

  if (b.length >= 4 && r.u32(0) === KEY) {
    B.group(t('Placeable header', 'Yerleştirilebilir başlık'));
    p = B.add(0, 4, 'sig', t('Key', 'Anahtar'), hx(KEY), t('Aldus placeable metafile key, D7 CD C6 9A on disk. MS-WMF documents it as META_PLACEABLE, outside the record stream; most .wmf files start with it.', 'Aldus yerleştirilebilir metafile anahtarı, diskte D7 CD C6 9A. MS-WMF bunu kayıt akışının dışında, META_PLACEABLE adıyla tanımlar; çoğu .wmf dosyası onunla başlar.'));
    if (b.length < PLACEABLE) return void (B.add(p, b.length - p, 'hdr', t('Placeable header', 'Yerleştirilebilir başlık'), by(b.length - p)), B.short(b.length));
    p = B.add(4, 2, 'hdr', t('Handle', 'Tanıtıcı'), r.u16(4), t('Always 0 on disk; a metafile handle only in memory.', 'Diskte her zaman 0; yalnızca bellekte bir metafile tanıtıcısı.'));
    p = B.add(6, 8, 'hdr', t('Bounding box', 'Sınır kutusu'), `(${s16(6)}, ${s16(8)}) – (${s16(10)}, ${s16(12)})`, t('Left, top, right, bottom of the picture in logical units.', 'Resmin mantıksal birimlerde sol, üst, sağ ve alt kenarı.'));
    const inch = r.u16(14);
    p = B.add(14, 2, 'hdr', t('Units per inch', 'İnç başına birim'), UNITS[inch] ? `${inch} (${UNITS[inch]})` : String(inch), t('Logical units in one inch; the bounding box divided by this gives the printed size. 1440 is twips.', 'Bir inçteki mantıksal birim; sınır kutusu bununla bölününce basılı boyut çıkar. 1440 twip demektir.'));
    p = B.add(16, 4, 'hdr', t('Reserved', 'Ayrılmış'), hx(r.u32(16)), t('Must be 0.', '0 olmalıdır.'));
    let x = 0;
    for (let i = 0; i < 20; i += 2) x ^= r.u16(i);
    const sum = r.u16(20);
    p = B.add(20, 2, 'chk', t('Checksum', 'Sağlama'), sum === x ? `${hx(sum)} · ${t('valid', 'geçerli')}` : `${hx(sum)} · ${t('expected', 'beklenen')} ${hx(x)}`, t('XOR of the ten 16-bit words before it.', 'Önceki on adet 16 bitlik sözcüğün XOR’u.'));
    if (sum !== x) B.bad();
  }

  const base = p;
  B.group(t('Header', 'Başlık'));
  if (b.length < base + HDR) {
    if (p < b.length) B.add(p, b.length - p, 'hdr', t('Header', 'Başlık'), by(b.length - p));
    return B.short(b.length);
  }
  const type = r.u16(p);
  p = B.add(p, 2, 'hdr', t('Type', 'Tür'), type === 1 ? t('1 (memory metafile)', '1 (bellek metafile’ı)') : type === 2 ? t('2 (disk metafile)', '2 (disk metafile’ı)') : String(type), t('1: records are in this file. 2: the same, written by a disk-based device context.', '1: kayıtlar bu dosyadadır. 2: aynısı, disk tabanlı bir aygıt bağlamınca yazılmış.'));
  p = B.add(p, 2, 'len', t('Header size', 'Başlık boyutu'), t(`${r.u16(p)} words`, `${r.u16(p)} sözcük`), t('Always 9 words (18 bytes).', 'Her zaman 9 sözcük (18 byte).'));
  const ver = r.u16(p);
  p = B.add(p, 2, 'hdr', t('Version', 'Sürüm'), `${h4(ver)}${ver === 0x300 ? t(' (Windows 3.0, DIBs)', ' (Windows 3.0, DIB’ler)') : ver === 0x100 ? ' (Windows 2.0)' : ''}`, t('0x0300 supports device-independent bitmaps; 0x0100 does not.', '0x0300 aygıttan bağımsız bit eşlemleri destekler; 0x0100 desteklemez.'));
  const words = r.u32(p);
  const fits = base + words * 2 === b.length;
  const all = countsAll(b, base, words);
  p = B.add(p, 4, 'len', t('File size', 'Dosya boyutu'), t(`${words} words (${words * 2} byte)`, `${words} sözcük (${words * 2} byte)`) + (fits ? t(' · matches', ' · uyuyor') : all ? t(' · counts the 22-byte placeable header too', ' · 22 byte’lık yerleştirilebilir başlığı da sayıyor') : ''), t('Size of the metafile in 16-bit words, header included, placeable header excluded. Some writers count the placeable header too.', 'Metafile’ın 16 bitlik sözcük olarak boyutu; başlık dahil, yerleştirilebilir başlık hariç. Bazı yazıcılar yerleştirilebilir başlığı da sayar.'));
  if (base + words * 2 > b.length && !all) B.bad(true);
  p = B.add(p, 2, 'hdr', t('Object count', 'Nesne sayısı'), r.u16(p), t('Size of the object table: pens, brushes, fonts, palettes and regions alive at once.', 'Nesne tablosunun boyutu: aynı anda var olan kalemler, fırçalar, yazı tipleri, paletler ve bölgeler.'));
  p = B.add(p, 4, 'len', t('Largest record', 'En büyük kayıt'), t(`${r.u32(p)} words`, `${r.u32(p)} sözcük`), t('Size of the largest record, so a player can allocate one buffer.', 'En büyük kaydın boyutu; oynatıcı tek bir arabellek ayırabilsin diye.'));
  p = B.add(p, 2, 'hdr', t('Number of members', 'Üye sayısı'), r.u16(p), t('Unused; 0.', 'Kullanılmaz; 0.'));

  let k = 0;
  let rest = -1;
  let ended = false;
  while (p + 6 <= b.length) {
    const size = r.u32(p);
    const fn = r.u16(p + 4);
    const n = Math.min(size * 2, b.length - p);
    const name = FN[fn] ? 'META_' + FN[fn] : h4(fn);
    if (size < 3) {
      B.group(name);
      B.add(p, 4, 'len', t('Record size', 'Kayıt boyutu'), t(`${size} words`, `${size} sözcük`), t('Below the 3-word minimum: the records cannot be followed from here.', '3 sözcüklük alt sınırın altında: kayıtlar buradan izlenemez.'));
      B.bad();
      B.add(p + 4, b.length - p - 4, 'dat', t('Unreadable records', 'Okunamayan kayıtlar'), by(b.length - p - 4));
      return;
    }
    if (k++ === MAX_RECORDS) rest = p;
    if (rest < 0) record(p, n, size, fn, name);
    p += n;
    if (size * 2 > n) B.short(b.length);
    if (fn === 0) {
      ended = true;
      break;
    }
  }
  if (rest >= 0) {
    B.group(t('More records', 'Diğer kayıtlar'));
    B.add(rest, p - rest, 'dat', t('More records', 'Diğer kayıtlar'), by(p - rest), t(`Only the first ${MAX_RECORDS} records are mapped one by one.`, `Yalnızca ilk ${MAX_RECORDS} kayıt tek tek gösterilir.`));
  }
  if (!ended) {
    if (p < b.length) {
      B.group(t('Records', 'Kayıtlar'));
      B.add(p, b.length - p, 'dat', t('Partial record', 'Yarım kayıt'), by(b.length - p));
    }
    return B.short(b.length);
  }
  if (p < b.length) {
    B.group(t('Trailing data', 'Artık veri'));
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Artık veri'), by(b.length - p), t('Bytes after META_EOF; no part of the metafile points to them.', 'META_EOF’tan sonraki byte’lar; metafile’ın hiçbir yeri onları göstermez.'));
    B.trailing();
  }

  function record(o: number, n: number, size: number, fn: number, name: string) {
    B.group(name);
    B.add(o, 4, 'len', t('Record size', 'Kayıt boyutu'), t(`${size} words (${size * 2} byte)`, `${size} sözcük (${size * 2} byte)`), t('Whole record in 16-bit words, this 6-byte header included.', 'Bu 6 byte’lık başlık dahil, 16 bitlik sözcük olarak tüm kayıt.'));
    if (o + size * 2 > b.length) B.bad(true);
    B.add(o + 4, 2, 'hdr', t('Function', 'İşlev'), `${h4(fn)} ${name}`, t('Record type. The low byte numbers the GDI function; the high byte is roughly its parameter word count.', 'Kayıt türü. Alt byte GDI işlevini numaralar; üst byte kabaca parametre sözcük sayısıdır.'));
    const end = o + n;
    let q = o + 6;
    for (const [kind, label] of P[fn] ?? []) {
      if (q >= end) break;
      if (kind === 'i16' || kind === 'u16') {
        if (q + 2 > end) break;
        q = B.add(q, 2, 'hdr', label, kind === 'i16' ? s16(q) : r.u16(q));
      } else if (kind === 'obj') {
        if (q + 2 > end) break;
        q = B.add(q, 2, 'hdr', label, r.u16(q), t('Index into the object table, counted from 0 in creation order.', 'Nesne tablosuna dizin; oluşturulma sırasıyla 0’dan sayılır.'));
      } else if (kind === 'map') {
        if (q + 2 > end) break;
        const m = r.u16(q);
        q = B.add(q, 2, 'hdr', label, `${m}${MAP_MODE[m] ? ` (${MAP_MODE[m]})` : ''}`, t('How logical units map to the device: MM_TEXT is pixels, MM_ANISOTROPIC scales by the window and viewport extents.', 'Mantıksal birimlerin aygıta nasıl eşlendiği: MM_TEXT pikseldir, MM_ANISOTROPIC pencere ve görüntü alanı boyutlarıyla ölçekler.'));
      } else if (kind === 'bk') {
        if (q + 2 > end) break;
        const m = r.u16(q);
        q = B.add(q, 2, 'hdr', label, m === 1 ? '1 (TRANSPARENT)' : m === 2 ? '2 (OPAQUE)' : String(m), t('Whether text and hatches fill their background.', 'Metin ve tarama desenlerinin arka planlarını doldurup doldurmadığı.'));
      } else if (kind === 'pen') {
        if (q + 2 > end) break;
        const v = r.u16(q);
        const parts = [PEN[v & 15] ?? String(v & 15), CAP[(v >> 8) & 15], JOIN[(v >> 12) & 15]].filter(Boolean);
        q = B.add(q, 2, 'hdr', label, `${h4(v)}: ${parts.join(', ')}`);
        B.bits([
          { at: 0, w: 4, name: t('Line style', 'Çizgi stili'), vals: Object.fromEntries(PEN.map((x, i) => [i, x])) },
          { at: 8, w: 4, name: t('End cap', 'Uç biçimi'), vals: { 0: 'PS_ENDCAP_ROUND', 1: 'PS_ENDCAP_SQUARE', 2: 'PS_ENDCAP_FLAT' } },
          { at: 12, w: 4, name: t('Line join', 'Birleşim biçimi'), vals: { 0: 'PS_JOIN_ROUND', 1: 'PS_JOIN_BEVEL', 2: 'PS_JOIN_MITER' } },
        ]);
      } else if (kind === 'brush') {
        if (q + 2 > end) break;
        const v = r.u16(q);
        q = B.add(q, 2, 'hdr', label, `${v}${BRUSH[v] ? ` (${BRUSH[v]})` : ''}`);
      } else if (kind === 'color') {
        if (q + 4 > end) break;
        q = B.add(q, 4, 'hdr', label, '#' + [b[q]!, b[q + 1]!, b[q + 2]!].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join(''), t('ColorRef: red, green, blue and a reserved byte.', 'ColorRef: kırmızı, yeşil, mavi ve ayrılmış bir byte.'));
      } else if (kind === 'rop') {
        if (q + 4 > end) break;
        const v = r.u32(q);
        q = B.add(q, 4, 'hdr', label, `0x${v.toString(16).toUpperCase().padStart(8, '0')}${ROP[v] ? ` (${ROP[v]})` : ''}`, t('Ternary raster operation: how source, brush and destination pixels combine.', 'Üçlü raster işlemi: kaynak, fırça ve hedef piksellerinin nasıl birleştiği.'));
      } else if (kind === 'pts') {
        if (q + 2 > end) break;
        const c = Math.max(0, s16(q));
        q = B.add(q, 2, 'len', t('Point count', 'Nokta sayısı'), c);
        const z = Math.min(q + c * 4, end);
        if (z > q) {
          const list: string[] = [];
          for (let i = q; i + 4 <= z && list.length < 40; i += 4) list.push(`(${s16(i)}, ${s16(i + 2)})`);
          q = B.add(q, z - q, 'dat', t('Points', 'Noktalar'), list.join(' '), t('X, Y pairs of 16-bit signed logical coordinates.', '16 bitlik işaretli mantıksal koordinat X, Y çiftleri.'));
        }
      } else if (kind === 'text') {
        if (q + 2 > end) break;
        const c = Math.max(0, s16(q));
        q = B.add(q, 2, 'len', t('Text length', 'Metin uzunluğu'), by(c));
        const z = Math.min(q + c + (c & 1), end);
        if (z > q) q = B.add(q, z - q, 'str', t('Text', 'Metin'), r.str(q, Math.min(c, z - q)), t('Characters in the selected font’s code page, padded to an even length.', 'Seçili yazı tipinin kod sayfasındaki karakterler; çift uzunluğa dolgulanır.'));
        for (const l of ['Y', 'X']) if (q + 2 <= end) q = B.add(q, 2, 'hdr', l, s16(q));
      } else if (kind === 'dib') {
        const hs = q + 4 <= end ? r.u32(q) : 0;
        if (hs < 12 || q + hs > end) break;
        const core = hs === 12;
        const w = core ? r.u16(q + 4) : r.u32(q + 4) | 0;
        const h = core ? s16(q + 6) : r.u32(q + 8) | 0;
        const bpp = r.u16(q + (core ? 10 : 14));
        q = B.add(q, hs, 'hdr', t('DIB header', 'DIB başlığı'), `${w} × ${Math.abs(h)} px, ${bpp} bit`, t('BITMAPINFOHEADER of the device-independent bitmap: size, planes, bit depth, compression.', 'Aygıttan bağımsız bit eşlemin BITMAPINFOHEADER’ı: boyut, düzlem, bit derinliği, sıkıştırma.'));
        const used = !core && hs >= 36 ? r.u32(q - hs + 32) : 0;
        const entries = used || (bpp <= 8 ? 1 << bpp : 0);
        const ct = Math.min(entries * (core ? 3 : 4), end - q);
        if (ct > 0) q = B.add(q, ct, 'dat', t('DIB colour table', 'DIB renk tablosu'), t(`${entries} entries`, `${entries} girdi`));
        if (q < end) q = B.add(q, end - q, 'dat', t('DIB pixels', 'DIB pikselleri'), by(end - q), t('Bottom-up rows, each padded to 4 bytes.', 'Aşağıdan yukarı satırlar; her biri 4 byte’a dolgulanır.'));
      }
    }
    if (q < end) B.add(q, end - q, 'dat', t('Parameters', 'Parametreler'), by(end - q), t('Record parameters, mostly 16-bit words stored in reverse order.', 'Kayıt parametreleri; çoğu ters sırada saklanan 16 bitlik sözcükler.'));
  }
}

/** Records the tour steps one by one before it sums up the rest; the header steps and the last three fit around them. */
const TOUR_RECORDS = 28;
/** Records that put a new object in the lowest free slot of the object table (MS-WMF 3.1.4.1). */
const CREATES: Record<number, [string, string]> = {
  0x00f7: ['palette', 'palet'], 0x01f9: ['pattern brush', 'desenli fırça'], 0x0142: ['DIB pattern brush', 'DIB desenli fırça'], 0x02fa: ['pen', 'kalem'],
  0x02fb: ['font', 'yazı tipi'], 0x02fc: ['brush', 'fırça'], 0x06ff: ['region', 'bölge'],
};

/** Records how a player walks the file: placeable header, META_HEADER, then record by record up to META_EOF. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const s16 = (o: number) => (r.u16(o) << 16) >> 16;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr')).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))).replace(/^-/, '−'); return t(s, s.replace('.', ',')); };
  const div = (a: number, c: number) => `${num(a)} / ${num(c)} ${Number((a / c).toPrecision(4)) === a / c ? '=' : '≈'} ${real(a / c)}`;
  const words = (n: number) => t(`${num(n)} word${n === 1 ? '' : 's'}`, `${num(n)} sözcük`);
  const colour = (o: number) => '#' + [b[o]!, b[o + 1]!, b[o + 2]!].map((x) => x.toString(16).toUpperCase().padStart(2, '0')).join('');
  if (len < 4) return B.step(0, len, t(`The file is only ${sz(t, len)} long; a metafile header needs 18.`, `Dosya yalnızca ${sz(t, len)} uzunluğunda; metafile başlığı için 18 byte gerekir.`));

  let base = 0;
  if (r.u32(0) === KEY) {
    base = PLACEABLE;
    B.step(0, 4, t('Read the first 4 bytes as a little-endian number: 0x9AC6CDD7, the Aldus placeable key. A 22-byte placeable header comes first; the metafile itself starts at 0x16.', 'İlk 4 byte’ı little-endian sayı olarak oku: 0x9AC6CDD7, Aldus yerleştirilebilir anahtarı. Önce 22 byte’lık yerleştirilebilir başlık gelir; asıl metafile 0x16 konumunda başlar.')
      + (len < PLACEABLE ? t(` But the file is only ${sz(t, len)} long.`, ` Ama dosya yalnızca ${sz(t, len)} uzunluğunda.`) : ''));
    if (len < PLACEABLE) return;
    const w = s16(10) - s16(6), h = s16(12) - s16(8), inch = r.u16(14);
    const box = t(`The bounding box runs from (${num(s16(6))}, ${num(s16(8))}) to (${num(s16(10))}, ${num(s16(12))}), ${num(w)} × ${num(h)} logical units`, `Sınır kutusu (${num(s16(6))}, ${num(s16(8))}) ile (${num(s16(10))}, ${num(s16(12))}) arasında: ${num(w)} × ${num(h)} mantıksal birim`);
    B.step(6, 10, inch
      ? box + t(`. At ${num(inch)} units per inch the picture is ${div(w, inch)} by ${div(h, inch)} inches.`, `. İnç başına ${num(inch)} birimle resim ${div(w, inch)} × ${div(h, inch)} inç olur.`)
      : box + t('. Units per inch is 0, so the printed size cannot be worked out.', '. İnç başına birim 0, bu yüzden basılı boyut hesaplanamaz.'));
    let x = 0;
    for (let i = 0; i < 20; i += 2) x ^= r.u16(i);
    const sum = r.u16(20);
    B.step(20, 2, t(`XOR the ten 16-bit words before the checksum: ${hx(x)}. ${sum === x ? 'The stored checksum is the same.' : `The stored checksum is ${hx(sum)}, so they do not match.`}`, `Sağlamadan önceki on adet 16 bitlik sözcüğü XOR’la: ${hx(x)}. ${sum === x ? 'Saklanan sağlama da bu.' : `Saklanan sağlama ${hx(sum)}; ikisi uyuşmuyor.`}`));
  }

  if (len < base + HDR) {
    const o = base < len ? base : 0;
    return B.step(o, len - o, t(`The META_HEADER needs 18 bytes at ${hx(base)}, but the file ends at ${hx(len)}.`, `META_HEADER için ${hx(base)} konumunda 18 byte gerekir, ama dosya ${hx(len)} konumunda bitiyor.`));
  }
  const type = r.u16(base), hw = r.u16(base + 2), ver = r.u16(base + 4);
  const typeName = type === 1 ? t(' (in memory)', ' (bellekte)') : type === 2 ? t(' (on disk)', ' (diskte)') : t(', not 1 or 2', '; 1 ya da 2 değil');
  const verName = ver === 0x300 ? t(', which allows device-independent bitmaps', '; aygıttan bağımsız bit eşlemlere izin verir') : ver === 0x100 ? t(', which does not support device-independent bitmaps', '; aygıttan bağımsız bit eşlemleri desteklemez') : t(', not 0x100 or 0x300', '; 0x100 ya da 0x300 değil');
  B.step(base, 6, t(`At ${hx(base)} the META_HEADER: type ${type}${typeName}, header size ${words(hw)}${hw === 9 ? ' = 18 bytes' : ', not the 9 words its 18 bytes make'}, version ${h4(ver)}${verName}.`, `${hx(base)} konumunda META_HEADER: tür ${type}${typeName}, başlık boyutu ${words(hw)}${hw === 9 ? ' = 18 byte' : '; oysa 18 byte’lık başlık 9 sözcük eder'}, sürüm ${h4(ver)}${verName}.`));
  const fw = r.u32(base + 6), all = countsAll(b, base, fw), fe = all ? len : base + fw * 2;
  if (all) B.step(base + 6, 4, t(`The file size is ${words(fw)} = ${sz(t, len)}, the length of the whole file: the writer counted the 22-byte placeable header too, which MS-WMF leaves out.`, `Dosya boyutu ${words(fw)} = ${sz(t, len)}, yani tüm dosyanın uzunluğu: yazan program, MS-WMF’nin saymadığı 22 byte’lık yerleştirilebilir başlığı da saymış.`));
  else B.step(base + 6, 4, t(`The file size is ${words(fw)}, counted from ${hx(base)}: ${hx(base)} + ${num(fw)} × 2 = ${hx(fe)}`, `Dosya boyutu ${hx(base)} konumundan sayılan ${words(fw)}: ${hx(base)} + ${num(fw)} × 2 = ${hx(fe)}`)
    + (fe === len ? t(', the end of the file.', ', dosyanın sonu.') : fe > len ? t(`, but the file ends at ${hx(len)}, ${sz(t, fe - len)} sooner.`, `; ama dosya ${sz(t, fe - len)} önce, ${hx(len)} konumunda bitiyor.`) : t(`; the file goes on to ${hx(len)}.`, `; dosya ise ${hx(len)} konumuna kadar sürüyor.`)));
  const slots: ({ kind: string; at: number } | undefined)[] = new Array(r.u16(base + 10));
  B.step(base + 10, 2, slots.length
    ? t(`The object count is ${num(slots.length)}: set up an object table of that many slots for the pens, brushes and other objects the records create.`, `Nesne sayısı ${num(slots.length)}: kayıtların oluşturacağı kalemler, fırçalar ve diğer nesneler için bu kadar yuvalı bir nesne tablosu kur.`)
    : t('The object count is 0: the object table has no slots, so no record may create a pen, brush or other object.', 'Nesne sayısı 0: nesne tablosunda yuva yok; hiçbir kayıt kalem, fırça ya da başka bir nesne oluşturamaz.'));
  const most = r.u32(base + 12);
  B.step(base + 12, 4, t(`The largest record is ${words(most)} = ${sz(t, most * 2)}, so one buffer of that size should hold every record.`, `En büyük kayıt ${words(most)} = ${sz(t, most * 2)}; bu boyutta tek bir arabellek her kaydı almalı.`));

  /** What a record does, from its parameters at q up to e; '' when it names nothing more. */
  const what = (fn: number, q: number, e: number): string => {
    const has = (n: number) => q + n <= e;
    const pt = (o: number) => `(${num(s16(o + 2))}, ${num(s16(o))})`;
    if (fn === 0x0103 && has(2)) { const m = r.u16(q); return t(`: map mode ${m}${MAP_MODE[m] ? ` (${MAP_MODE[m]})` : ''}`, `: eşleme kipi ${m}${MAP_MODE[m] ? ` (${MAP_MODE[m]})` : ''}`); }
    if (fn === 0x0102 && has(2)) { const m = r.u16(q); return m === 1 ? t(': transparent background', ': saydam arka plan') : m === 2 ? t(': opaque background', ': opak arka plan') : t(`: background mode ${m}`, `: arka plan kipi ${m}`); }
    if ((fn === 0x0201 || fn === 0x0209) && has(4)) return `: ${colour(q)}`;
    if (fn >= 0x020b && fn <= 0x020e && has(4)) {
      const ext = fn === 0x020c || fn === 0x020e;
      return ext ? t(`: ${num(s16(q + 2))} × ${num(s16(q))}, stored Y first`, `: ${num(s16(q + 2))} × ${num(s16(q))}; önce Y saklanır`) : t(`: ${pt(q)}, stored Y first`, `: ${pt(q)}; önce Y saklanır`);
    }
    if ((fn === 0x0213 || fn === 0x0214) && has(4)) return t(` to ${pt(q)}, stored Y first`, `: ${pt(q)} noktasına; önce Y saklanır`);
    if ((fn === 0x041b || fn === 0x0418) && has(8)) return t(` from (${num(s16(q + 6))}, ${num(s16(q + 4))}) to (${num(s16(q + 2))}, ${num(s16(q))}), stored bottom, right, top, left`, `: (${num(s16(q + 6))}, ${num(s16(q + 4))}) ile (${num(s16(q + 2))}, ${num(s16(q))}) arası; alt, sağ, üst, sol sırasıyla saklanır`);
    if (fn === 0x061c && has(12)) return t(` from (${num(s16(q + 10))}, ${num(s16(q + 8))}) to (${num(s16(q + 6))}, ${num(s16(q + 4))}) with ${num(s16(q + 2))} × ${num(s16(q))} corners, stored last-first`, `: (${num(s16(q + 10))}, ${num(s16(q + 8))}) ile (${num(s16(q + 6))}, ${num(s16(q + 4))}) arası, ${num(s16(q + 2))} × ${num(s16(q))} köşelerle; değerler sondan başa saklanır`);
    if ((fn === 0x0324 || fn === 0x0325) && has(2)) {
      const c = s16(q), fit = Math.max(0, Math.floor((e - q - 2) / 4));
      if (c < 0) return t(`: the point count is ${num(c)}, below 0, so there are no points`, `: nokta sayısı ${num(c)}, 0’ın altında; nokta yok`);
      return t(`: ${num(c)} points of 4 bytes each`, `: 4’er byte’lık ${num(c)} nokta`) + (c > fit ? t(`, but the record holds only ${num(fit)}`, `; ama kayıtta yalnızca ${num(fit)} tane var`) : c && has(6) ? t(`, X first; the first is (${num(s16(q + 2))}, ${num(s16(q + 4))})`, `; önce X saklanır, ilki (${num(s16(q + 2))}, ${num(s16(q + 4))})`) : '');
    }
    if (fn === 0x0521 && has(2)) {
      const c = s16(q), n = Math.min(c, e - q - 2, 60);
      if (c < 0) return t(`: the text length is ${num(c)}, below 0, so there is no text`, `: metin uzunluğu ${num(c)}, 0’ın altında; metin yok`);
      return t(`: ${sz(t, c)} of text, “${r.str(q + 2, n)}${n < c ? '…' : ''}”`, `: ${sz(t, c)} metin, “${r.str(q + 2, n)}${n < c ? '…' : ''}”`);
    }
    if (fn === 0x0f43 && has(22)) {
      const rop = r.u32(q), d = q + 22, hs = d + 4 <= e ? r.u32(d) : 0;
      const dest = t(`: draw into ${num(s16(q + 16))} × ${num(s16(q + 14))} at (${num(s16(q + 20))}, ${num(s16(q + 18))}) with raster operation 0x${rop.toString(16).toUpperCase().padStart(8, '0')}${ROP[rop] ? ` (${ROP[rop]})` : ''}`, `: ${num(s16(q + 16))} × ${num(s16(q + 14))} boyutunda, (${num(s16(q + 20))}, ${num(s16(q + 18))}) konumuna 0x${rop.toString(16).toUpperCase().padStart(8, '0')}${ROP[rop] ? ` (${ROP[rop]})` : ''} raster işlemiyle çiz`);
      if (d + 4 > e) return dest + t(`. The record ends at ${hx(e)}, before the 4-byte size of the bitmap header at ${hx(d)}`, `. Kayıt, ${hx(d)} konumundaki bit eşlem başlığının 4 byte’lık boyutundan önce, ${hx(e)} konumunda bitiyor`);
      if (hs < 16 && hs !== 12) return dest + t(`. The bitmap header at ${hx(d)} gives its size as ${sz(t, hs)}: not the 12 of a BITMAPCOREHEADER, and too few for the width, height and bit depth of a BITMAPINFOHEADER`, `. ${hx(d)} konumundaki bit eşlem başlığı boyutunu ${sz(t, hs)} veriyor: BITMAPCOREHEADER’ın 12 byte’ı değil, BITMAPINFOHEADER’ın genişlik, yükseklik ve bit derinliği için de az`);
      if (d + hs > e) return dest + t(`. The bitmap header at ${hx(d)} gives its size as ${sz(t, hs)}, but the record ends at ${hx(e)}`, `. ${hx(d)} konumundaki bit eşlem başlığı boyutunu ${sz(t, hs)} veriyor, ama kayıt ${hx(e)} konumunda bitiyor`);
      const core = hs === 12, w = core ? r.u16(d + 4) : r.u32(d + 4) | 0, h = core ? s16(d + 6) : r.u32(d + 8) | 0, bpp = r.u16(d + (core ? 10 : 14));
      return dest + t(`. The bitmap at ${hx(d)} starts with a ${num(hs)}-byte header: ${num(w)} × ${num(Math.abs(h))} pixels, ${bpp} bits each`, `. ${hx(d)} konumundaki bit eşlem ${num(hs)} byte’lık bir başlıkla başlar: ${num(w)} × ${num(Math.abs(h))} piksel, her biri ${bpp} bit`);
    }
    return '';
  };
  /** An object-table move, said after the record's name. */
  const table = (fn: number, o: number, q: number, e: number): string => {
    const made = CREATES[fn];
    if (made) {
      const i = slots.findIndex((x) => x === undefined);
      const col = (fn === 0x02fa && q + 10 <= e) ? colour(q + 6) : (fn === 0x02fc && q + 6 <= e) ? colour(q + 2) : '';
      const c = col ? t(`, colour ${col}`, `, renk ${col}`) : '';
      if (i < 0) return c + t(`. None of the ${num(slots.length)} slots is free for it`, `. ${num(slots.length)} yuvanın hiçbiri onun için boş değil`);
      slots[i] = { kind: t(...made), at: o };
      return c + t(`. It takes slot ${i}, the lowest free one`, `. En düşük boş yuva olan ${i} numaralı yuvaya girer`);
    }
    if ((fn === 0x012d || fn === 0x01f0 || fn === 0x0234) && q + 2 <= e) {
      const i = r.u16(q), x = slots[i];
      const del = fn === 0x01f0;
      if (i >= slots.length) return t(`: slot ${i}, past the ${num(slots.length)}-slot table`, `: ${i} numaralı yuva, ${num(slots.length)} yuvalı tablonun dışında`);
      if (!x) return t(`: slot ${i}, which is empty`, `: ${i} numaralı yuva, ama boş`);
      if (del) slots[i] = undefined;
      return t(`: slot ${i}, the ${x.kind} created at ${hx(x.at)}${del ? ', is free again' : ''}`, `: ${i} numaralı yuva, ${hx(x.at)} konumunda oluşturulan ${x.kind}${del ? '; yuva yeniden boş' : ''}`);
    }
    return '';
  };

  let p = base + HDR, k = 0, big = 0, restAt = -1, restN = 0, last = -1;
  const flush = () => {
    if (restAt >= 0) B.step(restAt, p - restAt, t(`Walk the next ${num(restN)} records the same way, size by size, from ${hx(restAt)} to ${hx(p)}.`, `Sonraki ${num(restN)} kaydı aynı yolla, boyutlarına göre ilerleyerek ${hx(restAt)} konumundan ${hx(p)} konumuna kadar oku.`));
    restAt = -1;
  };
  while (p + 6 <= len) {
    const n = r.u32(p), fn = r.u16(p + 4), e = p + n * 2;
    if (n < 3) {
      flush();
      return B.step(p, 4, t(`The record at ${hx(p)} says ${words(n)}, below the 3 of a size and a function: the next record cannot be found, so the walk stops.`, `${hx(p)} konumundaki kayıt ${words(n)} diyor; boyut ve işlev için gereken 3 sözcüğün altında. Sonraki kayıt bulunamaz, okuma durur.`));
    }
    big = Math.max(big, n);
    if (e > len) {
      flush();
      return B.step(p, len - p, t(`The record at ${hx(p)} says ${words(n)}: ${hx(p)} + ${num(n)} × 2 = ${hx(e)}, but the file ends at ${hx(len)}. It was cut short or the size is wrong.`, `${hx(p)} konumundaki kayıt ${words(n)} diyor: ${hx(p)} + ${num(n)} × 2 = ${hx(e)}; ama dosya ${hx(len)} konumunda bitiyor. Dosya yarıda kesilmiş ya da boyut yanlış.`));
    }
    if (fn === 0) {
      flush();
      const sum = big === most ? t(` The largest record had ${words(big)}, as the header says.`, ` En büyük kayıt, başlığın dediği gibi ${words(big)}.`) : t(` The largest record had ${words(big)}; the header says ${num(most)}.`, ` En büyük kayıt ${words(big)}; başlık ise ${num(most)} diyor.`);
      B.step(p, n * 2, t(`At ${hx(p)}: ${words(n)}, function 0x0000, META_EOF${n === 3 ? '' : ', more than the 3 words its size and function take'}. Playback stops here, at ${hx(p)} + ${num(n)} × 2 = ${hx(e)}${e === fe ? ', where the header’s file size ends' : `; the header’s file size ends at ${hx(fe)}`}.`, `${hx(p)} konumunda: ${words(n)}, işlev 0x0000, META_EOF${n === 3 ? '' : '; oysa boyutu ve işlevi 3 sözcük tutar'}. Oynatma burada, ${hx(p)} + ${num(n)} × 2 = ${hx(e)} konumunda durur${e === fe ? '; başlıktaki dosya boyutu da burada biter' : `; başlıktaki dosya boyutu ise ${hx(fe)} konumunda biter`}.`) + sum);
      if (e < len) B.step(e, len - e, t(`META_EOF is followed by ${sz(t, len - e)} outside the metafile; no part of the metafile points there.`, `META_EOF’tan sonra metafile’ın dışında ${sz(t, len - e)} var; metafile’ın hiçbir yeri oraya işaret etmez.`));
      return;
    }
    if (k++ < TOUR_RECORDS) {
      const name = FN[fn] ? 'META_' + FN[fn] : '';
      const q = p + 6;
      const head = t(`At ${hx(p)}: ${words(n)}, function ${h4(fn)}`, `${hx(p)} konumunda: ${words(n)}, işlev ${h4(fn)}`);
      const body = name ? ` ${name}` + what(fn, q, e) + table(fn, p, q, e) : t(', which this site does not name; skip it by its size', '; bu site onu adlandırmıyor, boyutuna göre atla');
      B.step(p, n * 2, head + body + t(`. The next record is at ${hx(p)} + ${num(n)} × 2 = ${hx(e)}.`, `. Sonraki kayıt ${hx(p)} + ${num(n)} × 2 = ${hx(e)} konumunda.`));
    } else if (restAt < 0) {
      restAt = p;
      restN = 1;
    } else restN++;
    last = p;
    p = e;
  }
  flush();
  if (p < len) return B.step(p, len - p, t(`Only ${sz(t, len - p)} remain${len - p === 1 ? 's' : ''} at ${hx(p)}, too few for a 6-byte record start: the file ends without META_EOF.`, `${hx(p)} konumunda yalnızca ${sz(t, len - p)} kalıyor; 6 byte’lık kayıt başı için az. Dosya META_EOF olmadan bitiyor.`));
  if (last >= 0) B.step(last, len - last, t(`The record at ${hx(last)} ends at the end of the file, and it is not META_EOF: the file ends without one, so it was probably cut short.`, `${hx(last)} konumundaki kayıt dosyanın sonunda bitiyor ve META_EOF değil: dosya META_EOF olmadan bitiyor, büyük olasılıkla yarıda kesilmiş.`));
  else B.step(base, HDR, t(`After the header the file ends at ${hx(len)}: there are no records, not even META_EOF.`, `Başlıktan sonra dosya ${hx(len)} konumunda bitiyor: hiç kayıt yok, META_EOF bile.`));
}
