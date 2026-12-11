import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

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
  p = B.add(p, 4, 'len', t('File size', 'Dosya boyutu'), t(`${words} words (${words * 2} byte)`, `${words} sözcük (${words * 2} byte)`) + (fits ? t(' · matches', ' · uyuyor') : ''), t('Size of the metafile in 16-bit words, header included, placeable header excluded.', 'Metafile’ın 16 bitlik sözcük olarak boyutu; başlık dahil, yerleştirilebilir başlık hariç.'));
  if (base + words * 2 > b.length) B.bad(true);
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
