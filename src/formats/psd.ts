import { adler32, at, by, float, hx, inflate, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size as bytes } from '../core/model';
import type { Builder, Kind } from '../core/model';

/** Layers, tagged blocks and image resources with fields of their own; what follows is counted in one field. */
const MAX_LAYERS = 500;
const MAX_BLOCKS = 12_000;
const MAX_RESOURCES = 2000;
/** Colour channels go up to 56; a layer adds transparency and two masks. */
const MAX_CHANNELS = 59;
/** Compressed and uncompressed bytes the pixel checks may read in one file. */
const CHECK_BYTES = 64 << 20;

type Pair = [string, string];
const MODES: Record<number, Pair> = {
  0: ['Bitmap', 'Bitmap'], 1: ['Grayscale', 'Gri tonlama'], 2: ['Indexed colour', 'Dizinli renk'], 3: ['RGB', 'RGB'], 4: ['CMYK', 'CMYK'],
  7: ['Multichannel', 'Çok kanallı'], 8: ['Duotone', 'Duotone'], 9: ['Lab', 'Lab'],
};
const CHANNELS: Record<number, Pair[]> = {
  0: [['Black and white', 'Siyah beyaz']], 1: [['Grey', 'Gri']], 2: [['Colour index', 'Renk dizini']], 8: [['Grey', 'Gri']],
  3: [['Red', 'Kırmızı'], ['Green', 'Yeşil'], ['Blue', 'Mavi']],
  4: [['Cyan', 'Camgöbeği'], ['Magenta', 'Macenta'], ['Yellow', 'Sarı'], ['Black', 'Siyah']],
  9: [['Lightness', 'Açıklık (L)'], ['a', 'a'], ['b', 'b']],
};
const COMPRESSION: Record<number, Pair> = {
  0: ['raw, not compressed', 'ham, sıkıştırılmamış'], 1: ['RLE (PackBits)', 'RLE (PackBits)'], 2: ['ZIP without prediction', 'öngörüsüz ZIP'], 3: ['ZIP with prediction', 'öngörülü ZIP'],
};
const BLEND: Record<string, Pair> = {
  pass: ['pass through', 'içinden geçir'], norm: ['normal', 'normal'], diss: ['dissolve', 'çözün'], dark: ['darken', 'koyulaştır'], 'mul ': ['multiply', 'çoğalt'],
  idiv: ['color burn', 'renk yanması'], lbrn: ['linear burn', 'doğrusal yanma'], dkCl: ['darker color', 'daha koyu renk'], lite: ['lighten', 'açıklaştır'], scrn: ['screen', 'ekran'],
  'div ': ['color dodge', 'renk soldurma'], lddg: ['linear dodge', 'doğrusal soldurma'], lgCl: ['lighter color', 'daha açık renk'], over: ['overlay', 'kaplama'],
  sLit: ['soft light', 'yumuşak ışık'], hLit: ['hard light', 'sert ışık'], vLit: ['vivid light', 'canlı ışık'], lLit: ['linear light', 'doğrusal ışık'], pLit: ['pin light', 'iğne ışık'], hMix: ['hard mix', 'sert karışım'],
  diff: ['difference', 'fark'], smud: ['exclusion', 'dışlama'], fsub: ['subtract', 'çıkar'], fdiv: ['divide', 'böl'],
  'hue ': ['hue', 'ton'], 'sat ': ['saturation', 'doygunluk'], colr: ['color', 'renk'], 'lum ': ['luminosity', 'parlaklık'],
};
const DESCRIPTOR: Pair = ['A version number and a descriptor: a list of named settings.', 'Bir sürüm numarası ve bir tanımlayıcı: adlandırılmış ayarların listesi.'];
/** Image resources by number: name and, where the name does not say it, what it is for. */
const RESOURCES: Record<number, [...Pair, ...(Pair | [])]> = {
  1000: ['Photoshop 2.0 image data', 'Photoshop 2.0 görüntü bilgisi'], 1001: ['Macintosh print record', 'Macintosh yazdırma kaydı'], 1002: ['Macintosh page format', 'Macintosh sayfa biçimi'], 1003: ['Photoshop 2.0 colour table', 'Photoshop 2.0 renk tablosu'],
  1005: ['Resolution', 'Çözünürlük'], 1006: ['Alpha channel names', 'Alfa kanalı adları'], 1007: ['Display info (old)', 'Görüntüleme bilgisi (eski)'], 1008: ['Caption', 'Açıklama yazısı'], 1009: ['Border', 'Kenarlık'],
  1010: ['Background colour', 'Arka plan rengi'], 1011: ['Print flags', 'Yazdırma bayrakları'], 1012: ['Grayscale halftone', 'Gri tonlama yarım tonu'], 1013: ['Colour halftone', 'Renk yarım tonu'], 1014: ['Duotone halftone', 'Duotone yarım tonu'],
  1015: ['Grayscale transfer function', 'Gri tonlama aktarım fonksiyonu'], 1016: ['Colour transfer functions', 'Renk aktarım fonksiyonları'], 1017: ['Duotone transfer functions', 'Duotone aktarım fonksiyonları'], 1018: ['Duotone image info', 'Duotone görüntü bilgisi'],
  1019: ['Dot range', 'Nokta aralığı'], 1020: ['Obsolete', 'Kullanım dışı'], 1021: ['EPS options', 'EPS seçenekleri'], 1022: ['Quick Mask', 'Hızlı Maske'], 1023: ['Obsolete', 'Kullanım dışı'],
  1024: ['Target layer', 'Hedef katman', 'Index of the layer that was active; 0 is the bottom one.', 'Etkin olan katmanın sırası; en alttaki 0’dır.'], 1025: ['Working path', 'Çalışma yolu'],
  1026: ['Layer groups for dragging', 'Birlikte sürüklenen katmanlar', 'A number for each layer; layers with the same number move together.', 'Her katman için bir sayı; aynı sayıyı taşıyan katmanlar birlikte hareket eder.'], 1027: ['Obsolete', 'Kullanım dışı'],
  1028: ['IPTC record', 'IPTC kaydı', 'Caption, author and keywords of the File Info window, as IPTC-NAA records.', 'Dosya bilgisi penceresindeki açıklama, yazar ve anahtar sözcükler; IPTC-NAA kayıtları olarak.'], 1029: ['Mode for raw files', 'Ham dosyalar için mod'], 1030: ['JPEG quality', 'JPEG kalitesi'],
  1032: ['Grid and guides', 'Izgara ve kılavuzlar'], 1033: ['Thumbnail (Photoshop 4)', 'Küçük resim (Photoshop 4)'], 1034: ['Copyright flag', 'Telif hakkı işareti'], 1035: ['URL', 'URL'], 1036: ['Thumbnail', 'Küçük resim'],
  1037: ['Global light angle', 'Genel ışık açısı', 'Angle of the light for layer effects, in degrees.', 'Katman efektlerindeki ışığın açısı, derece olarak.'], 1038: ['Colour samplers (old)', 'Renk örnekleyiciler (eski)'],
  1039: ['ICC profile', 'ICC profili', 'The colour profile, byte for byte as in an .icc file. It says what the colour numbers look like.', 'Renk profili; .icc dosyasındaki byte’ların aynısı. Renk sayılarının nasıl göründüğünü söyler.'], 1040: ['Watermark', 'Filigran'],
  1041: ['No ICC profile on purpose', 'ICC profili bilerek yok'], 1042: ['Effects visible', 'Efektler görünür'], 1043: ['Spot halftone', 'Spot yarım ton'],
  1044: ['Seed for layer IDs', 'Katman kimliklerinin başlangıcı', 'New layers get numbers from here on, so that no number is used twice.', 'Yeni katmanlar buradan sonraki numaraları alır; böylece hiçbir numara iki kez kullanılmaz.'], 1045: ['Unicode alpha channel names', 'Unicode alfa kanalı adları'],
  1046: ['Colours used in the table', 'Tabloda kullanılan renkler'], 1047: ['Transparent colour index', 'Saydam rengin dizini'], 1049: ['Global light altitude', 'Genel ışık yüksekliği'], 1050: ['Slices', 'Dilimler'], 1051: ['Workflow URL', 'İş akışı URL’si'],
  1052: ['Jump to XPEP', 'Jump to XPEP'], 1053: ['Alpha identifiers', 'Alfa tanımlayıcıları'], 1054: ['URL list', 'URL listesi'], 1057: ['Version info', 'Sürüm bilgisi'], 1058: ['Exif data 1', 'Exif verisi 1'], 1059: ['Exif data 3', 'Exif verisi 3'],
  1060: ['XMP metadata', 'XMP meta verisi', 'File information as XML text: dates, author, history.', 'XML metni olarak dosya bilgisi: tarihler, yazar, geçmiş.'], 1061: ['Caption digest', 'Açıklama özeti', 'MD5 of the caption; it shows whether another program changed the IPTC record.', 'Açıklamanın MD5 özeti; IPTC kaydını başka bir programın değiştirip değiştirmediğini gösterir.'],
  1062: ['Print scale', 'Yazdırma ölçeği'], 1064: ['Pixel aspect ratio', 'Piksel en boy oranı'], 1065: ['Layer comps', 'Katman kompozisyonları'], 1066: ['Alternate duotone colours', 'Alternatif duotone renkleri'], 1067: ['Alternate spot colours', 'Alternatif spot renkler'],
  1069: ['Selected layer IDs', 'Seçili katman kimlikleri'], 1070: ['HDR toning', 'HDR tonlama'], 1071: ['Print info', 'Yazdırma bilgisi'], 1072: ['Layer groups enabled', 'Etkin katman grupları'], 1073: ['Colour samplers', 'Renk örnekleyiciler'],
  1074: ['Measurement scale', 'Ölçüm ölçeği'], 1075: ['Timeline', 'Zaman çizelgesi'], 1076: ['Sheet disclosure', 'Katman açıklığı'], 1077: ['Display info', 'Görüntüleme bilgisi'], 1078: ['Onion skins', 'Soğan zarı'],
  1080: ['Count tool', 'Sayım aracı'], 1082: ['Print information', 'Yazdırma bilgileri'], 1083: ['Print style', 'Yazdırma stili'], 1084: ['Macintosh NSPrintInfo', 'Macintosh NSPrintInfo'], 1085: ['Windows DEVMODE', 'Windows DEVMODE'],
  1086: ['Auto-save file path', 'Otomatik kayıt yolu', 'Path of the recovery copy; it can show folder and user names.', 'Kurtarma kopyasının yolu; klasör ve kullanıcı adlarını gösterebilir.'], 1087: ['Auto-save format', 'Otomatik kayıt biçimi'], 1088: ['Path selection state', 'Yol seçimi durumu'],
  2999: ['Clipping path name', 'Kırpma yolu adı'], 3000: ['Origin path info', 'Köken yol bilgisi'], 7000: ['ImageReady variables', 'ImageReady değişkenleri'], 7001: ['ImageReady data sets', 'ImageReady veri kümeleri'],
  7002: ['ImageReady default state', 'ImageReady varsayılan durumu'], 7003: ['ImageReady 7 rollover state', 'ImageReady 7 rollover durumu'], 7004: ['ImageReady rollover state', 'ImageReady rollover durumu'], 7005: ['ImageReady layer settings', 'ImageReady katman ayarları'], 7006: ['ImageReady version', 'ImageReady sürümü'],
  8000: ['Lightroom workflow', 'Lightroom iş akışı'], 10000: ['Print flags information', 'Yazdırma bayrakları bilgisi'],
};
/** Keys of the tagged blocks behind a layer record and at the end of the layer section. */
const KEYS: Record<string, Pair> = {
  luni: ['Unicode layer name', 'Unicode katman adı'], lyid: ['Layer ID', 'Katman kimliği'], lsct: ['Section divider', 'Grup ayırıcı'], lyvr: ['Layer version', 'Katman sürümü'], lnsr: ['Layer name source', 'Katman adının kaynağı'],
  lspf: ['Protection', 'Koruma'], lclr: ['Sheet colour', 'Katman etiketi rengi'], fxrp: ['Reference point', 'Referans noktası'], shmd: ['Metadata', 'Meta veri'], brst: ['Channel blending restrictions', 'Kanal karıştırma kısıtları'],
  clbl: ['Blend clipped layers as a group', 'Kırpılan katmanları grup olarak karıştır'], infx: ['Blend interior effects as a group', 'İç efektleri grup olarak karıştır'], knko: ['Knockout', 'Delme'], tsly: ['Transparency shapes layer', 'Saydamlık katmanı biçimler'],
  lmgm: ['Layer mask hides effects', 'Katman maskesi efektleri gizler'], vmgm: ['Vector mask hides effects', 'Vektör maskesi efektleri gizler'], lrFX: ['Layer effects (Photoshop 5)', 'Katman efektleri (Photoshop 5)'], lfx2: ['Layer effects', 'Katman efektleri'],
  tySh: ['Text layer (Photoshop 5)', 'Metin katmanı (Photoshop 5)'], TySh: ['Text layer', 'Metin katmanı'], Txt2: ['Text engine data', 'Metin motoru verisi'], vmsk: ['Vector mask', 'Vektör maskesi'], vsms: ['Vector mask', 'Vektör maskesi'], vstk: ['Vector stroke', 'Vektör konturu'], vscg: ['Vector stroke content', 'Vektör konturu içeriği'],
  vogk: ['Vector origination', 'Vektör kökeni'], pths: ['Unicode path names', 'Unicode yol adları'], anFX: ['Animation effects', 'Animasyon efektleri'], plLd: ['Placed layer (old)', 'Yerleştirilmiş katman (eski)'], SoLd: ['Smart object', 'Akıllı nesne'], SoLE: ['Smart object, linked', 'Akıllı nesne, bağlantılı'],
  lnkD: ['Embedded files', 'Gömülü dosyalar'], lnk2: ['Embedded files', 'Gömülü dosyalar'], lnk3: ['Embedded files', 'Gömülü dosyalar'], Patt: ['Patterns', 'Desenler'], Pat2: ['Patterns', 'Desenler'], Pat3: ['Patterns', 'Desenler'], Anno: ['Annotations', 'Notlar'], ffxi: ['Foreign effect ID', 'Yabancı efekt kimliği'], shpa: ['Pattern data', 'Desen verisi'],
  SoCo: ['Solid colour', 'Düz renk'], GdFl: ['Gradient fill', 'Degrade dolgu'], PtFl: ['Pattern fill', 'Desen dolgusu'], brit: ['Brightness/Contrast', 'Parlaklık/Kontrast'], CgEd: ['Content generator', 'İçerik üreteci'], levl: ['Levels', 'Düzeyler'], curv: ['Curves', 'Eğriler'],
  expA: ['Exposure', 'Pozlama'], vibA: ['Vibrance', 'Titreşim'], 'hue ': ['Hue/Saturation (Photoshop 4)', 'Ton/Doygunluk (Photoshop 4)'], hue2: ['Hue/Saturation', 'Ton/Doygunluk'], blnc: ['Colour balance', 'Renk dengesi'], blwh: ['Black and white', 'Siyah ve beyaz'], phfl: ['Photo filter', 'Fotoğraf filtresi'],
  mixr: ['Channel mixer', 'Kanal karıştırıcı'], clrL: ['Colour lookup', 'Renk arama'], nvrt: ['Invert', 'Ters çevir'], post: ['Posterize', 'Posterleştir'], thrs: ['Threshold', 'Eşik'], grdm: ['Gradient map', 'Degrade eşleme'], selc: ['Selective colour', 'Seçici renk'],
  Layr: ['Layers', 'Katmanlar'], Lr16: ['Layers, 16 bits per channel', 'Katmanlar, kanal başına 16 bit'], Lr32: ['Layers, 32 bits per channel', 'Katmanlar, kanal başına 32 bit'], Mtrn: ['Merged transparency', 'Birleşik saydamlık'], Mt16: ['Merged transparency, 16 bits', 'Birleşik saydamlık, 16 bit'], Mt32: ['Merged transparency, 32 bits', 'Birleşik saydamlık, 32 bit'],
  LMsk: ['User mask', 'Kullanıcı maskesi'], FMsk: ['Filter mask', 'Filtre maskesi'], FXid: ['Filter effects', 'Filtre efektleri'], FEid: ['Filter effects', 'Filtre efektleri'], sn2P: ['Aligned rendering', 'Hizalı çizim'], PxSc: ['Pixel source', 'Piksel kaynağı'], PxSD: ['Pixel source data', 'Piksel kaynağı verisi'], cinf: ['Compositor info', 'Birleştirici bilgisi'],
  artb: ['Artboard', 'Çalışma yüzeyi'], artd: ['Artboard data', 'Çalışma yüzeyi verisi'], abdd: ['Artboard data', 'Çalışma yüzeyi verisi'],
};
/** Tagged blocks whose length takes 8 bytes in a PSB. */
const WIDE = ['LMsk', 'Lr16', 'Lr32', 'Layr', 'Mt16', 'Mt32', 'Mtrn', 'Alph', 'FMsk', 'lnk2', 'FEid', 'FXid', 'PxSD'];
const FLAG_KEYS = ['clbl', 'infx', 'knko', 'tsly', 'lmgm', 'vmgm'];
const DESCRIBED = ['lfx2', 'SoCo', 'GdFl', 'PtFl', 'vstk', 'vscg', 'vogk', 'CgEd', 'vibA', 'blwh', 'anFX', 'pths', 'SoLd', 'SoLE', 'PxSc', 'cinf', 'artb', 'artd', 'abdd'];

const has = <V>(o: Record<string | number, V>, k: string | number): V | undefined => (Object.hasOwn(o, k) ? o[k] : undefined);
const clean = (s: string) => s.replace(/[\0-\x1f\x7f-\x9f]/g, '·');
const zero = (b: Uint8Array, a: number, z: number) => {
  while (a < z) if (b[a++]) return false;
  return true;
};

/** "8BPS" and version 1 (PSD) or 2 (PSB). */
export const psdMatch = (b: Uint8Array) => at(b, 0, '8BPS\0') && (b[5] === 1 || b[5] === 2);

interface Rect { top: number; left: number; bottom: number; right: number }
interface Block { o: number; key: string; /** Bytes of the length field. */ w: number; data: number; n: number; /** End with the padding. */ end: number }
interface Layer extends Rect { o: number; ch: { id: number; n: number }[]; extra: number; end: number; mask?: Rect; real?: Rect; name: string; /** Type of the lsct block. */ sect: number; group: string }

export function psd(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  const r = reader(b, false);
  const big = b[5] === 2;
  /** Reads that give 0 past the end; the fields there are clipped by the builder. */
  const u8 = (o: number) => b[o] ?? 0;
  const u16 = (o: number) => (o + 2 <= L ? r.u16(o) : 0);
  const u32 = (o: number) => (o + 4 <= L ? r.u32(o) : 0);
  const i32 = (o: number) => u32(o) | 0;
  const u64 = (o: number) => (o + 8 <= L ? Number(r.big(o)) : 0);
  const f64 = (o: number) => new DataView(b.buffer, b.byteOffset, L).getFloat64(o);
  const fixed = (o: number) => String(Math.round((i32(o) / 65536) * 1000) / 1000);
  const p2 = (x: Pair | undefined) => (x ? t(...x) : '?');
  const code = (o: number) => clean(r.str(o, 4));
  const wide = big ? 8 : 4;
  const long = (o: number, w: number) => (w === 8 ? u64(o) : u32(o));
  const cutNote = () => t('cut', 'yarım');
  let checks = CHECK_BYTES;
  let skipped = false;
  /** A field; one the file ends in is clipped by the builder, which reports the cut. */
  const add = (o: number, n: number, k: Kind, name: string, val: unknown = '', desc = '') => B.add(o, n, k, name, o + n > L && k !== 'dat' ? cutNote() : val, desc);
  const past = (z: number) => {
    if (z <= L) return;
    B.bad(true);
    B.short(L);
  };
  /** Bytes between the last structure of a part and the part's declared end. */
  const rest = (o: number, z: number, what: string) => {
    z = Math.min(z, L);
    if (o >= z) return;
    const blank = zero(b, o, z);
    B.add(o, z - o, 'dat', blank ? t('Padding', 'Dolgu') : what, by(z - o), blank ? t('Zero bytes that round the length up.', 'Uzunluğu yukarı yuvarlayan sıfır byte’lar.') : t('No structure fits these bytes: a length or a count in front of them is probably wrong.', 'Bu byte’lara hiçbir yapı uymuyor: önlerindeki bir uzunluk ya da sayı büyük olasılıkla yanlış.'));
    if (!blank) B.bad('error');
  };
  const pascal = (o: number, z: number) => clean(new TextDecoder('macintosh').decode(b.subarray(o + 1, Math.min(o + 1 + u8(o), z, L))));
  const unicode = (o: number, z: number) => {
    const n = Math.min(u32(o), 512, Math.floor((Math.min(z, L) - o - 4) / 2));
    return n > 0 ? clean(new TextDecoder('utf-16be').decode(b.subarray(o + 4, o + 4 + n * 2)).replace(/\0+$/, '')) : '';
  };

  const COUNTS = t('Compressed size of each row, so that a reader can jump to any of them.', 'Her satırın sıkıştırılmış boyutu; okuyucu böylece istediği satıra atlayabilir.');

  // ---- header
  B.group(t('File header', 'Dosya başlığı'));
  add(0, 4, 'sig', t('Signature', 'İmza'), clean(r.str(0, 4)), t('Always “8BPS”. Readers refuse the file when it differs.', 'Her zaman “8BPS”. Farklıysa okuyucular dosyayı reddeder.'));
  if (!at(b, 0, '8BPS')) B.bad('error');
  const ver = u16(4);
  add(4, 2, 'hdr', t('Version', 'Sürüm'), `${ver} · ${ver === 1 ? 'PSD' : ver === 2 ? 'PSB' : '?'}`, t('1 for PSD, 2 for PSB, the Large Document Format. In a PSB several lengths take 8 bytes instead of 4.', 'PSD için 1, büyük belge biçimi PSB için 2. PSB’de birçok uzunluk 4 yerine 8 byte tutar.'));
  if (ver !== 1 && ver !== 2) B.bad('error');
  add(6, 6, 'dat', t('Reserved', 'Ayrılmış'), '6 byte', t('Must be zero.', 'Sıfır olmalıdır.'));
  if (!zero(b, 6, Math.min(12, L))) B.bad('warn');
  const [nch, h, w, depth, mode] = [u16(12), u32(14), u32(18), u16(22), u16(24)];
  const most = big ? 300_000 : 30_000;
  const known = has(MODES, mode);
  const colours = has(CHANNELS, mode) ?? [];
  const chName = (i: number) => (colours[i] ? p2(colours[i]) : colours.length ? t(`Alpha ${i - colours.length + 1}`, `Alfa ${i - colours.length + 1}`) : t(`Channel ${i + 1}`, `Kanal ${i + 1}`));
  add(12, 2, 'hdr', t('Channels', 'Kanal sayısı'), nch, t('Colour channels and alpha channels of the merged image, from 1 to 56.', 'Birleşik görüntünün renk ve alfa kanallarının sayısı; 1 ile 56 arasında.'));
  if (nch < Math.max(1, colours.length) || nch > 56) B.bad('error');
  for (const [o, v, name] of [[14, h, t('Height', 'Yükseklik')], [18, w, t('Width', 'Genişlik')]] as const) {
    add(o, 4, 'hdr', name, `${v} px`, t(`From 1 to ${most.toLocaleString('en')} pixels in a ${big ? 'PSB' : 'PSD'}.`, `${big ? 'PSB' : 'PSD'} dosyasında 1 ile ${most.toLocaleString('tr')} piksel arasında.`));
    if (!v || v > most) B.bad('error');
  }
  add(22, 2, 'hdr', t('Bits per channel', 'Kanal başına bit'), `${depth} bit`, t('1, 8, 16 or 32. A bitmap has 1, floating-point (HDR) images have 32.', '1, 8, 16 ya da 32. Bitmap 1, kayan noktalı (HDR) görüntüler 32 bit kullanır.'));
  if (![1, 8, 16, 32].includes(depth) || (depth === 1) !== (mode === 0)) B.bad('error');
  add(24, 2, 'hdr', t('Colour mode', 'Renk modu'), `${mode} · ${p2(known)}`, t('What the channels mean.', 'Kanalların ne anlama geldiği.'));
  if (!known) B.bad('error');
  B.step(0, 6, t(`Check the signature “8BPS” and the version: ${ver} means ${big ? 'PSB, the large format' : 'PSD'}.`, `“8BPS” imzasını ve sürümü denetle: ${ver}, ${big ? 'büyük biçim PSB' : 'PSD'} demektir.`));
  if (L < 26) return B.short(L);
  B.step(12, 14, t(`Read the size and the colours: ${w} × ${h} pixels, ${nch} channels of ${depth} bits, ${p2(known)}.`, `Boyutu ve renkleri oku: ${w} × ${h} piksel, ${depth} bitlik ${nch} kanal, ${p2(known)}.`));
  const rowOf = (px: number) => Math.ceil((px * depth) / 8);

  /** The length field of a section. Returns where its data starts and its declared end, or null when the file ends first. */
  const section = (o: number, n: number, name: string, desc: string) => {
    if (o + n > L) {
      if (o < L) add(o, n, 'len', name, '', desc);
      B.short(L);
      return null;
    }
    const z = o + n + long(o, n);
    B.add(o, n, 'len', name, by(n === 8 ? r.big(o) : u32(o)), desc);
    past(z);
    return { a: o + n, z, e: Math.min(z, L) };
  };

  // ---- colour mode data
  B.group(t('Colour mode data', 'Renk modu verisi'));
  const cm = section(26, 4, t('Length of the colour mode data', 'Renk modu verisinin uzunluğu'), t('768 for indexed colour, the size of its settings for a duotone, 0 for all other modes.', 'Dizinli renkte 768, duotone’da ayarların boyutu, öteki modlarda 0.'));
  if (!cm) return;
  if (cm.z <= L && ((mode === 2 && cm.z - cm.a !== 768) || (cm.z > cm.a && mode !== 2 && mode !== 8 && depth !== 32))) B.bad('warn');
  if (mode === 2 && cm.z - cm.a === 768) CHANNELS[3]!.forEach((c, i) => B.add(cm.a + i * 256, 256, 'dat', t(`Colour table: ${c[0].toLowerCase()}`, `Renk tablosu: ${c[1].toLocaleLowerCase('tr')}`), '256 byte', i ? '' : t('First the red of all 256 colours, then the green, then the blue.', 'Önce 256 rengin kırmızısı, sonra yeşili, sonra mavisi.')));
  else if (cm.e > cm.a) B.add(cm.a, cm.z - cm.a, 'dat', mode === 8 ? t('Duotone settings', 'Duotone ayarları') : t('Colour mode data', 'Renk modu verisi'), by(cm.z - cm.a), mode === 8 ? t('The inks and their curves. The specification does not document them and lets readers treat the image as grey.', 'Mürekkepler ve eğrileri. Belirtim bunları açıklamaz; okuyucuların görüntüyü gri saymasına izin verir.') : '');
  if (cm.z > L) return;
  B.step(26, 4, cm.z === cm.a ? t('The colour mode data is empty, as in most files.', 'Renk modu verisi boş; çoğu dosyada böyledir.') : t(`Read ${bytes(t, cm.z - cm.a)} of colour mode data.`, `${bytes(t, cm.z - cm.a)} renk modu verisini oku.`));

  // ---- image resources
  B.group(t('Image resources', 'Görüntü kaynakları'));
  const ir = section(cm.z, 4, t('Length of the image resources', 'Görüntü kaynaklarının uzunluğu'), t('Bytes of all resource blocks together.', 'Bütün kaynak bloklarının toplam byte sayısı.'));
  if (!ir) return;
  let composite = true;
  let count = 0;
  let p = ir.a;
  let more = 0;
  while (p + 12 <= ir.e && /^(8BIM|MeSa|AgHg|PHUT|DCSR)/.test(r.str(p, 4))) {
    const np = u8(p + 6);
    const nameLen = (np + 2) & ~1;
    const q = p + 6 + nameLen;
    if (q + 4 > ir.e) break;
    const n = u32(q);
    const d = q + 4;
    const end = d + n + (n & 1);
    if (d + n > ir.z) {
      // the length leaves the section: show the block, then stop, because nothing says where the next one is
      if (count < MAX_RESOURCES) head();
      count++;
      p = d;
      if (ir.z <= L) B.bad('error');
      break;
    }
    if (count++ < MAX_RESOURCES) {
      const id = head();
      if (id === 1057 && n >= 5 && !u8(d + 4)) composite = false;
      if (n) resource(id, d, n);
      if (n & 1 && d + n < ir.e) B.add(d + n, 1, 'dat', t('Padding', 'Dolgu'), '1 byte', t('Makes the size even.', 'Boyutu çift yapar.'));
    } else more ||= p;
    p = Math.min(end, ir.z);
    function head() {
      const id = u16(p + 4);
      const res = has(RESOURCES, id);
      const name = res ? t(res[0], res[1]) : id >= 2000 && id <= 2997 ? t('Saved path', 'Kayıtlı yol') : id >= 4000 && id <= 4999 ? t('Plug-in data', 'Eklenti verisi') : t('Unknown resource', 'Bilinmeyen kaynak');
      B.group(t(`Resource ${id} · `, `Kaynak ${id} · `) + name);
      B.add(p, 4, 'sig', t('Signature', 'İmza'), code(p), count > 1 ? '' : t('“8BIM” starts every image resource block.', 'Her görüntü kaynağı bloğu “8BIM” ile başlar.'));
      B.add(p + 4, 2, 'hdr', t('Resource ID', 'Kaynak numarası'), `${id} · ${name}`, count > 1 ? '' : t('What the block holds. Readers skip numbers they do not know.', 'Bloğun ne taşıdığı. Okuyucular bilmedikleri numaraları atlar.'));
      B.add(p + 6, nameLen, 'str', t('Resource name', 'Kaynak adı'), np ? pascal(p + 6, ir!.e) : t('(no name)', '(adı yok)'), count > 1 ? '' : t('A length byte and the text, padded to an even size. Empty in most blocks: two zero bytes.', 'Bir uzunluk byte’ı ve metin; toplamı çift olacak biçimde doldurulur. Çoğu blokta boştur: iki sıfır byte’ı.'));
      B.add(q, 4, 'len', t('Data size', 'Veri boyutu'), by(n), count > 1 ? '' : t('Size of the data without the padding byte.', 'Verinin boyutu; dolgu byte’ı sayılmaz.'));
      return id;
    }
  }
  if (more) {
    B.group(t('More image resources', 'Diğer görüntü kaynakları'));
    B.add(more, p - more, 'dat', t('More image resources', 'Diğer görüntü kaynakları'), t(`${count - MAX_RESOURCES} blocks`, `${count - MAX_RESOURCES} blok`), t(`Only the first ${MAX_RESOURCES} blocks have fields of their own.`, `Yalnızca ilk ${MAX_RESOURCES} bloğun ayrı alanları var.`));
  }
  if (p < ir.e) {
    if (count) B.group(t('After the image resources', 'Görüntü kaynaklarından sonra'));
    if (ir.z > L) B.add(p, L - p, 'dat', t('Cut resource', 'Yarım kalmış kaynak'), by(L - p));
    else rest(p, ir.z, t('Unreadable resource data', 'Okunamayan kaynak verisi'));
  }
  if (ir.z > L) return;
  B.step(cm.z, 4, t(`Walk the image resources: ${count} ${count === 1 ? 'block' : 'blocks'} with resolution, profile, thumbnail and the like. A viewer may skip them all.`, `Görüntü kaynaklarını gez: çözünürlük, profil, küçük resim gibi bilgiler taşıyan ${count} blok. Bir görüntüleyici hepsini atlayabilir.`));

  // ---- layers
  let blocksLeft = MAX_BLOCKS;
  let layersLeft = MAX_LAYERS;
  B.group(t('Layer and mask information', 'Katman ve maske bilgisi'));
  const lm = section(ir.z, wide, t('Length of the layer section', 'Katman bölümünün uzunluğu'), t('Layers, masks and the blocks after them. 0 in a flat image. A reader that wants only the merged image jumps over this many bytes.', 'Katmanlar, maskeler ve onlardan sonraki bloklar. Düz görüntüde 0. Yalnızca birleşik görüntüyü isteyen okuyucu bu kadar byte atlar.'));
  if (!lm) return;
  B.step(ir.z, wide, lm.z === lm.a ? t('The layer section is empty: the image is flat.', 'Katman bölümü boş: görüntü düz.') : t(`Layer section: ${bytes(t, lm.z - lm.a)}. A viewer that only shows the picture skips it with this one number.`, `Katman bölümü: ${bytes(t, lm.z - lm.a)}. Yalnızca resmi gösteren bir görüntüleyici bu tek sayıyla onu atlar.`));
  if (lm.e > lm.a) {
    if (lm.z - lm.a < wide) {
      // no room for the next length: reading it would run into the merged image
      rest(lm.a, lm.z, t('Unreadable layer data', 'Okunamayan katman verisi'));
      return lm.z > L ? undefined : merged(lm.z);
    }
    const li = section(lm.a, wide, t('Length of the layer info', 'Katman bilgisinin uzunluğu'), t('Layer records and their pixels, rounded up to an even number. 0 when the layers are in a block Lr16 or Lr32 instead.', 'Katman kayıtları ve pikselleri; çift sayıya yuvarlanır. Katmanlar bir Lr16 ya da Lr32 bloğundaysa 0.'));
    if (!li) return;
    const fits = li.z <= lm.z;
    if (!fits) B.bad(li.z > L ? true : 'error');
    const z = Math.min(li.z, lm.z);
    if (z > li.a) layers(li.a, z);
    if (z < lm.e) {
      B.group(t('Global layer mask', 'Genel katman maskesi'));
      p = z;
      if (z + 4 <= lm.e) {
        const n = u32(z);
        const fit = z + 4 + n <= lm.z;
        B.add(z, 4, 'len', t('Length of the global layer mask', 'Genel katman maskesinin uzunluğu'), by(n), t('Colour of the mask overlay on screen; 0 when it is not stored.', 'Ekrandaki maske renginin ayarı; saklanmamışsa 0.'));
        p = z + 4;
        if (!fit) B.bad(z + 4 + n > L ? true : 'error');
        else if (n && n < 13) p = B.add(p, n, 'dat', t('Global layer mask', 'Genel katman maskesi'), by(n));
        else if (n) {
          add(p, 2, 'hdr', t('Overlay colour space', 'Kaplama renk uzayı'), u16(p));
          add(p + 2, 8, 'dat', t('Overlay colour', 'Kaplama rengi'), [2, 4, 6, 8].map((i) => u16(p + i)).join(', '), t('Four values of 16 bits.', '16 bitlik dört değer.'));
          add(p + 10, 2, 'hdr', t('Opacity', 'Opaklık'), `${u16(p + 10)}%`, t('0 is transparent, 100 is opaque.', '0 saydam, 100 opaktır.'));
          const kind = u8(p + 12);
          add(p + 12, 1, 'hdr', t('Kind', 'Tür'), `${kind} · ${p2(has({ 0: ['colour selected', 'renk seçilen alanı gösterir'], 1: ['colour protected', 'renk korunan alanı gösterir'], 128: ['value of each layer', 'her katmanın kendi değeri'] } as Record<number, Pair>, kind))}`);
          add(p + 13, n - 13, 'dat', t('Filler', 'Dolgu'), by(n - 13));
          p += n;
        }
        tagged(p, lm.z, t('Document block', 'Belge bloğu'), true);
      } else rest(z, lm.z, t('Unreadable layer data', 'Okunamayan katman verisi'));
    }
  }
  if (lm.z > L) return;

  merged(lm.z);

  if (skipped) B.partial(t(`The pixel checks stopped after ${CHECK_BYTES >> 20} MB.`, `Piksel denetimleri ${CHECK_BYTES >> 20} MB’tan sonra durdu.`));

  // ---- the parts

  /** Data of an image resource: a few have fields of their own, others a readable value. */
  function resource(id: number, d: number, n: number) {
    const res = has(RESOURCES, id);
    const name = res ? t(res[0], res[1]) : t('Resource data', 'Kaynak verisi');
    const desc = res?.[2] ? t(res[2], res[3]!) : '';
    if (d + n > L) return void B.add(d, n, 'dat', name, by(n), desc);
    if (id === 1005 && n >= 16) {
      const unit = (o: number) => `${u16(o)} · ${p2(has({ 1: ['pixels per inch', 'inç başına piksel'], 2: ['pixels per cm', 'cm başına piksel'] } as Record<number, Pair>, u16(o)))}`;
      const len = (o: number) => `${u16(o)} · ${p2(has({ 1: ['inches', 'inç'], 2: ['cm', 'cm'], 3: ['points', 'punto'], 4: ['picas', 'pika'], 5: ['columns', 'sütun'] } as Record<number, Pair>, u16(o)))}`;
      B.add(d, 4, 'hdr', t('Horizontal resolution', 'Yatay çözünürlük'), `${fixed(d)} ppi`, t('Pixels per inch as 16.16 fixed point: the upper 16 bits are the whole part.', 'İnç başına piksel, 16.16 sabit noktalı: üst 16 bit tam kısımdır.'));
      B.add(d + 4, 2, 'hdr', t('Unit shown', 'Gösterilen birim'), unit(d + 4));
      B.add(d + 6, 2, 'hdr', t('Unit of the width', 'Genişlik birimi'), len(d + 6));
      B.add(d + 8, 4, 'hdr', t('Vertical resolution', 'Dikey çözünürlük'), `${fixed(d + 8)} ppi`);
      B.add(d + 12, 2, 'hdr', t('Unit shown', 'Gösterilen birim'), unit(d + 12));
      B.add(d + 14, 2, 'hdr', t('Unit of the height', 'Yükseklik birimi'), len(d + 14));
      if (n > 16) B.add(d + 16, n - 16, 'dat', t('More data', 'Diğer veri'), by(n - 16));
      return;
    }
    if ((id === 1036 || id === 1033) && n >= 28) {
      const fmt = u32(d);
      B.add(d, 4, 'hdr', t('Thumbnail format', 'Küçük resim biçimi'), `${fmt} · ${fmt === 1 ? 'JPEG' : fmt === 0 ? t('raw RGB', 'ham RGB') : '?'}`);
      if (fmt > 1) B.bad('warn');
      B.add(d + 4, 4, 'hdr', t('Thumbnail width', 'Küçük resim genişliği'), `${u32(d + 4)} px`);
      B.add(d + 8, 4, 'hdr', t('Thumbnail height', 'Küçük resim yüksekliği'), `${u32(d + 8)} px`);
      B.add(d + 12, 4, 'len', t('Bytes per row', 'Satır başına byte'), u32(d + 12), t('Rounded up to a multiple of 4.', '4’ün katına yuvarlanır.'));
      B.add(d + 16, 4, 'len', t('Uncompressed size', 'Açılmış boyut'), by(u32(d + 16)));
      B.add(d + 20, 4, 'len', t('Compressed size', 'Sıkıştırılmış boyut'), by(u32(d + 20)));
      if (u32(d + 20) !== n - 28) B.bad('warn');
      B.add(d + 24, 2, 'hdr', t('Bits per pixel', 'Piksel başına bit'), u16(d + 24));
      B.add(d + 26, 2, 'hdr', t('Planes', 'Düzlem sayısı'), u16(d + 26));
      if (n > 28) B.add(d + 28, n - 28, 'dat', t('Thumbnail image', 'Küçük resim görüntüsü'), by(n - 28), id === 1036 ? t('A complete JPEG file.', 'Eksiksiz bir JPEG dosyası.') : t('A JPEG file with red and blue swapped.', 'Kırmızısı ile mavisi yer değiştirmiş bir JPEG dosyası.'));
      return;
    }
    if (id === 1057 && n >= 17) {
      const a = d + 5;
      const an = 4 + u32(a) * 2;
      const c = a + an;
      if (c + 4 <= d + n && c + 4 + u32(c) * 2 + 4 <= d + n) {
        const cn = 4 + u32(c) * 2;
        B.add(d, 4, 'hdr', t('Version', 'Sürüm'), u32(d));
        B.add(d + 4, 1, 'hdr', t('Real merged image', 'Gerçek birleşik görüntü'), u8(d + 4) ? t('1 · yes', '1 · var') : t('0 · no', '0 · yok'), t('Whether the last section holds the real picture. 0 when “Maximize Compatibility” was off: only programs that can combine the layers show the image then.', 'Son bölümde gerçek resmin olup olmadığı. “Uyumluluğu En Üst Düzeye Çıkar” kapalıysa 0’dır: o zaman resmi yalnızca katmanları birleştirebilen programlar gösterir.'));
        B.add(a, an, 'str', t('Writer', 'Yazan program'), unicode(a, c), t('Name of the program that wrote the file.', 'Dosyayı yazan programın adı.'));
        B.add(c, cn, 'str', t('Reader', 'Okuyan program'), unicode(c, d + n), t('Name of the program the file is meant for.', 'Dosyanın hedeflediği programın adı.'));
        B.add(c + cn, 4, 'hdr', t('File version', 'Dosya sürümü'), u32(c + cn));
        if (c + cn + 4 < d + n) B.add(c + cn + 4, d + n - c - cn - 4, 'dat', t('More data', 'Diğer veri'), by(d + n - c - cn - 4));
        return;
      }
    }
    if (id === 1032 && n >= 16) {
      const guides = u32(d + 12);
      B.add(d, 4, 'hdr', t('Version', 'Sürüm'), u32(d));
      B.add(d + 4, 8, 'hdr', t('Grid step', 'Izgara aralığı'), `${u32(d + 4)} × ${u32(d + 8)}`, t('Horizontal and vertical, in 1/32 of a pixel; 576 is 18 pixels.', 'Yatay ve dikey, pikselin 1/32’si olarak; 576, 18 pikseldir.'));
      B.add(d + 12, 4, 'len', t('Number of guides', 'Kılavuz sayısı'), guides);
      if (guides * 5 > n - 16) B.bad('error');
      if (n > 16) B.add(d + 16, n - 16, 'dat', t('Guides', 'Kılavuzlar'), by(n - 16), t('5 bytes each: the position, then the direction (0 vertical, 1 horizontal).', 'Her biri 5 byte: konum, ardından yön (0 dikey, 1 yatay).'));
      return;
    }
    const names = () => {
      const out: string[] = [];
      for (let q = d; q < d + n && out.length < 20; q += 1 + u8(q)) out.push(pascal(q, d + n));
      return out.join(', ');
    };
    const path = id >= 2000 && id <= 2997;
    let k: Kind = 'dat';
    let val = by(n);
    if (id === 1060 || id === 1035 || id === 7000) (k = 'str'), (val = clean(r.utf(d, Math.min(n, 200))).trim());
    else if (id === 1006) (k = 'str'), (val = names());
    else if (id === 1008 || id === 2999) (k = 'str'), (val = pascal(d, d + n) || t('(empty)', '(boş)'));
    else if (id === 1045 || id === 1051 || id === 1086 || id === 1087) (k = 'str'), (val = unicode(d, d + n) || t('(empty)', '(boş)'));
    else if (id === 1061) (k = 'chk'), (val = Array.from(b.subarray(d, d + Math.min(n, 16)), (x) => x.toString(16).padStart(2, '0')).join(''));
    else if (n === 4 && (id === 1037 || id === 1049)) (k = 'hdr'), (val = `${i32(d)}°`);
    else if (n === 4 && id === 1044) (k = 'hdr'), (val = String(u32(d)));
    else if (n === 2 && [1024, 1046, 1047].includes(id)) (k = 'hdr'), (val = String(u16(d)));
    else if (n === 1 && [1034, 1040, 1041, 1042].includes(id)) (k = 'hdr'), (val = u8(d) ? t('1 · yes', '1 · evet') : t('0 · no', '0 · hayır'));
    else if (n === 12 && id === 1064) (k = 'hdr'), (val = float(t, f64(d + 4)));
    else if (id === 1069 && n >= 2 && n === 2 + u16(d) * 4) (k = 'hdr'), (val = Array.from({ length: Math.min(20, u16(d)) }, (_, i) => u32(d + 2 + i * 4)).join(', ') || t('(none)', '(yok)'));
    else if (path || id === 1025) val = `${Math.floor(n / 26)} × 26 byte`;
    B.add(d, n, k, path ? t('Path records', 'Yol kayıtları') : name, val, path || id === 1025 ? t('Records of 26 bytes: points of the curve as fractions of the image size.', '26 byte’lık kayıtlar: eğrinin noktaları, görüntü boyutunun kesri olarak.') : desc);
    if (id === 1039 && !at(b, d + 36, 'acsp')) B.bad('warn');
    if ((path || id === 1025) && n % 26) B.bad('warn');
  }

  /** The tagged block at `o`, or null when none that fits is there. */
  function block(o: number, z: number): Block | null {
    if (o + 12 > Math.min(z, L) || (!at(b, o, '8BIM') && !at(b, o, '8B64'))) return null;
    const key = r.str(o + 4, 4);
    const w8 = big && (b[o + 3] === 0x34 || WIDE.includes(key)) ? 8 : 4;
    const data = o + 8 + w8;
    if (data > Math.min(z, L)) return null;
    const n = long(o + 8, w8);
    let end = data + n;
    // lengths are rounded to 2 in a layer, but Photoshop aligns the blocks of the document to 4 without counting that
    if (end <= z) for (let i = 0; i < 3 && end < z && b[end] === 0; i++) end++;
    return { o, key, w: w8, data, n, end };
  }

  /** The tagged blocks in [o, z). */
  function tagged(o: number, z: number, group: string, own: boolean) {
    const e = Math.min(z, L);
    let first = true;
    while (o < e) {
      const x = block(o, z);
      if (!x) break;
      if (blocksLeft-- <= 0) {
        let n = 0;
        let q = o;
        for (let y: Block | null = x; y && y.data + y.n <= z; y = block(q, z)) n++, (q = y.end);
        if (q > o) B.add(o, q - o, 'dat', t('More tagged blocks', 'Diğer etiketli bloklar'), t(`${n} blocks`, `${n} blok`), t(`Only the first ${MAX_BLOCKS.toLocaleString('en')} blocks of a file have fields of their own.`, `Bir dosyanın yalnızca ilk ${MAX_BLOCKS.toLocaleString('tr')} bloğunun ayrı alanları var.`));
        o = q;
        break;
      }
      const name = has(KEYS, x.key);
      if (own) B.group(`${group} ${clean(x.key).trim()} · ${name ? t(...name) : t('not in the specification', 'belirtimde yok')}`);
      B.add(x.o, 4, 'sig', t('Block signature', 'Blok imzası'), code(x.o), first ? t('“8BIM” starts every tagged block; “8B64” one with an 8-byte length.', 'Her etiketli blok “8BIM” ile, 8 byte’lık uzunluğu olan blok “8B64” ile başlar.') : '');
      B.add(x.o + 4, 4, 'hdr', t('Block key', 'Blok anahtarı'), `${clean(x.key)} · ${name ? t(...name) : t('not in the specification', 'belirtimde yok')}`, first ? t('Four characters that say what the block holds. Readers skip the ones they do not know.', 'Bloğun ne taşıdığını söyleyen dört karakter. Okuyucular bilmediklerini atlar.') : '');
      B.add(x.o + 8, x.w, 'len', t('Block length', 'Blok uzunluğu'), by(x.w === 8 ? r.big(x.o + 8) : x.n), first ? t('Bytes of data after this field.', 'Bu alandan sonraki verinin byte sayısı.') : '');
      first = false;
      if (x.data + x.n > z) {
        B.bad(x.data + x.n > L ? true : 'error');
        if (x.data + x.n > L) B.short(L);
        o = x.data;
        break;
      }
      if (x.n) content(x, name ? t(...name) : t('Block data', 'Blok verisi'), own);
      if (x.end > x.data + x.n && x.data + x.n < L) B.add(x.data + x.n, x.end - x.data - x.n, 'dat', t('Padding', 'Dolgu'), by(x.end - x.data - x.n));
      o = x.end;
    }
    if (o < e) rest(o, z, t('Unreadable block data', 'Okunamayan blok verisi'));
  }

  /** Data of a tagged block, never empty. */
  function content({ key, data: d, n }: Block, name: string, own: boolean) {
    if (d + n > L) {
      B.add(d, n, 'dat', name, by(n));
      return B.short(L);
    }
    // only at the end of the section: a layer inside a layer would nest without end
    if (own && (key === 'Lr16' || key === 'Lr32' || key === 'Layr')) return layers(d, d + n);
    if (key === 'luni' && n >= 4) {
      const units = u32(d);
      B.add(d, n, 'str', name, unicode(d, d + n) || t('(empty)', '(boş)'), t('The number of 16-bit characters, then the name in UTF-16. This is the name people see.', '16 bitlik karakter sayısı, ardından UTF-16 ile yazılmış ad. Kullanıcının gördüğü ad budur.'));
      if (4 + units * 2 > n) B.bad('error');
      return;
    }
    if (key === 'lsct' && n >= 4) {
      const v = u32(d);
      const kind: Record<number, Pair> = { 0: ['an ordinary layer', 'sıradan katman'], 1: ['open group', 'açık grup'], 2: ['closed group', 'kapalı grup'], 3: ['bottom of a group, hidden', 'bir grubun alt sınırı, gizli'] };
      B.add(d, 4, 'hdr', t('Divider type', 'Ayırıcı türü'), `${v} · ${p2(has(kind, v))}`, t('A group is two extra layers: a hidden one below its members (3) and the group itself above them (1 or 2).', 'Bir grup iki ek katmandır: üyelerinin altındaki gizli katman (3) ve üstündeki grubun kendisi (1 ya da 2).'));
      if (v > 3) B.bad('error');
      if (n >= 12) {
        B.add(d + 4, 4, 'sig', t('Signature', 'İmza'), code(d + 4));
        blend(d + 8, t('Blend mode of the group', 'Grubun karıştırma modu'));
      }
      if (n >= 16) B.add(d + 12, 4, 'hdr', t('Subtype', 'Alt tür'), `${u32(d + 12)} · ${p2(has({ 0: ['normal', 'normal'], 1: ['scene group', 'sahne grubu'] } as Record<number, Pair>, u32(d + 12)))}`);
      const o = d + (n >= 16 ? 16 : n >= 12 ? 12 : 4);
      if (o < d + n) B.add(o, d + n - o, 'dat', t('More data', 'Diğer veri'), by(d + n - o));
      return;
    }
    if (key === 'lspf' && n === 4) {
      const v = u32(d);
      const names = [t('transparency', 'saydamlık'), t('image pixels', 'görüntü pikselleri'), t('position', 'konum')];
      B.add(d, 4, 'hdr', name, v ? `${hx(v)} · ${names.filter((_, i) => v & (1 << i)).join(', ')}` : t('0 · nothing locked', '0 · kilitli bir şey yok'), t('What is locked in the layer.', 'Katmanda neyin kilitli olduğu.'));
      return B.bits(names.map((x, i) => ({ at: i, name: x })), false);
    }
    if (FLAG_KEYS.includes(key) && n === 4) return void B.add(d, 4, 'hdr', name, u8(d) ? t('1 · yes', '1 · evet') : t('0 · no', '0 · hayır'));
    if (key === 'fxrp' && n === 16) return void B.add(d, 16, 'hdr', name, `${float(t, f64(d))}, ${float(t, f64(d + 8))}`);
    if (key === 'lnsr' && n === 4) return void B.add(d, 4, 'hdr', name, code(d));
    if (n === 4 && (key === 'lyid' || key === 'lyvr' || key === 'sn2P')) return void B.add(d, 4, 'hdr', name, u32(d), key === 'lyid' ? t('Number of the layer in this document; it stays when the layer is renamed or moved.', 'Katmanın bu belgedeki numarası; katman yeniden adlandırılsa ya da taşınsa da değişmez.') : '');
    if (n === 8 && key === 'lclr') return void B.add(d, 8, 'hdr', name, u16(d), t('Colour of the label in the layers panel. Only the first of the four values is used; 0 is none.', 'Katmanlar panelindeki etiketin rengi. Dört değerden yalnızca ilki kullanılır; 0, renk yok demektir.'));
    B.add(d, n, 'dat', name, by(n), DESCRIBED.includes(key) ? t(...DESCRIPTOR) : key.startsWith('lnk') ? t('Files of smart objects, stored whole.', 'Akıllı nesnelerin bütün olarak saklanan dosyaları.') : key === 'TySh' ? t('Position, text and style of the letters. The pixels are stored too, for programs without the font.', 'Harflerin konumu, metni ve stili. Yazı tipi olmayan programlar için pikselleri de saklanır.') : '');
  }

  function blend(o: number, name: string) {
    const key = r.str(o, 4);
    B.add(o, 4, 'hdr', name, `${clean(key)} · ${p2(has(BLEND, key))}`, t('How the layer is mixed with what is below it.', 'Katmanın altındakilerle nasıl karıştırıldığı.'));
    if (!has(BLEND, key)) B.bad('warn');
  }

  /** Reads the layer record at `o` without adding fields; null when it does not end by `z`. */
  function record(o: number, z: number): Layer | null {
    const e = Math.min(z, L);
    if (o + 18 > e) return null;
    const n = u16(o + 16);
    const c = o + 18;
    const each = 2 + wide;
    if (n > MAX_CHANNELS || c + n * each + 16 > e) return null;
    const ch = Array.from({ length: n }, (_, i) => ({ id: (u16(c + i * each) << 16) >> 16, n: long(c + i * each + 2, wide) }));
    const extra = c + n * each + 16;
    const end = extra + u32(extra - 4);
    if (end > e) return null;
    const rect = (q: number): Rect => ({ top: i32(q), left: i32(q + 4), bottom: i32(q + 8), right: i32(q + 12) });
    const x: Layer = { o, ...rect(o), ch, extra, end, name: '', sect: 0, group: '' };
    const m = extra + 4 + u32(extra);
    if (m > end) return x;
    if (m - extra >= 22) x.mask = rect(extra + 4);
    if (m - extra >= 40) x.real = rect(m - 16);
    const g = m + 4 + u32(m);
    if (m + 4 > end || g >= end) return x;
    x.name = pascal(g, end);
    for (let y = block(g + ((u8(g) + 4) & ~3), end); y && y.data + y.n <= end; y = block(y.end, end)) {
      if (y.key === 'luni') x.name = unicode(y.data, y.data + y.n) || x.name;
      else if (y.key === 'lsct' && y.n >= 4) x.sect = u32(y.data);
    }
    return x;
  }

  /** Layer count, layer records and their pixels in [o, z). */
  function layers(o: number, z: number) {
    const e = Math.min(z, L);
    B.group(t('Layers', 'Katmanlar'));
    if (o + 2 > e) return rest(o, z, t('Unreadable layer data', 'Okunamayan katman verisi'));
    const raw = (u16(o) << 16) >> 16;
    const n = Math.abs(raw);
    B.add(o, 2, 'len', t('Layer count', 'Katman sayısı'), raw < 0 ? t(`${raw} · ${n} layers, first alpha is the transparency`, `${raw} · ${n} katman, ilk alfa saydamlıktır`) : raw, t('Groups count twice. A negative number means that the first alpha channel of the merged image is its transparency.', 'Gruplar iki kez sayılır. Negatif sayı, birleşik görüntünün ilk alfa kanalının saydamlık olduğunu söyler.'));
    const list: Layer[] = [];
    let q = o + 2;
    while (list.length < n) {
      const x = record(q, z);
      if (!x) break;
      list.push(x);
      q = x.end;
    }
    const whole = list.length === n;
    if (!whole) B.bad(z > L ? true : 'error');
    // from the top layer down, a group comes before its members and the hidden divider after them
    const open: string[] = [];
    let odd = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const x = list[i]!;
      if (x.sect === 3) odd ||= open.pop() === undefined;
      x.group = open.at(-1) ?? '';
      if (x.sect === 1 || x.sect === 2) open.push(x.name || '?');
    }
    if (whole && (odd || open.length)) B.bad('warn');
    if (list.length) {
      const x = list[0]!;
      B.step(o, 2, t(`Read the layer count, ${n}. The records follow from the bottom layer to the top one.`, `Katman sayısını oku: ${n}. Kayıtlar en alttaki katmandan en üsttekine doğru gelir.`));
      B.step(x.o, x.end - x.o, t(`The record of the bottom layer “${short(x.name)}”: place, channels, blend mode and name, but no pixels.`, `En alttaki “${short(x.name)}” katmanının kaydı: yeri, kanalları, karıştırma modu ve adı; pikseller burada değil.`));
    }
    const title = (x: Layer, i: number) => t(`Layer ${i + 1} · `, `Katman ${i + 1} · `) + (short(x.name) || '?') + (x.group ? t(` (in ${short(x.group)})`, ` (${short(x.group)} içinde)`) : '');
    const shown = Math.min(list.length, layersLeft);
    layersLeft -= shown;
    list.slice(0, shown).forEach((x, i) => layer(x, title(x, i), i === 0));
    if (list.length > shown) {
      B.group(t('More layers', 'Diğer katmanlar'));
      B.add(list[shown]!.o, q - list[shown]!.o, 'dat', t('More layer records', 'Diğer katman kayıtları'), t(`${list.length - shown} layers`, `${list.length - shown} katman`), t(`Only the first ${MAX_LAYERS} layers of a file have fields of their own.`, `Bir dosyanın yalnızca ilk ${MAX_LAYERS} katmanının ayrı alanları var.`));
    }
    if (!whole) {
      B.group(t('Unreadable layers', 'Okunamayan katmanlar'));
      if (q < e) B.add(q, e - q, 'dat', t('Unreadable layer data', 'Okunamayan katman verisi'), by(e - q), t('A layer record that is not whole, or whose counts do not fit. The pixels after it cannot be found.', 'Bütün olmayan ya da sayıları tutmayan bir katman kaydı. Ondan sonraki pikseller bulunamaz.'));
      if (q < e && z <= L) B.bad('error');
      return;
    }
    if (list[0] && q < e) B.step(q, 2, t('The pixels of all layers follow, channel by channel, in the same order.', 'Bütün katmanların pikselleri aynı sırayla, kanal kanal gelir.'));
    // a mark for the first layer whose pixels are only counted
    let tail = 0;
    let bad = 0;
    for (const [i, x] of list.entries()) {
      if (i < shown) B.group(t('Pixels · ', 'Pikseller · ') + title(x, i));
      else tail ||= q;
      for (const c of x.ch) {
        const over = q + c.n > z;
        if (i < shown) {
          const m = c.id === -2 ? x.mask : c.id === -3 ? x.real : x;
          if (over || q + c.n > L) {
            if (q < e) {
              B.add(q, over ? z - q : c.n, 'dat', channel(c.id), t(`${c.n} byte declared`, `${c.n} byte bildirilmiş`), t('The channel is longer than what is left.', 'Kanal, kalan yerden daha uzun.'));
              B.bad(q + c.n > L ? true : 'error');
            }
            if (q + c.n > L) B.short(L);
            return;
          }
          if (c.n) pixels(q, c.n, channel(c.id), m);
        } else if (over) {
          bad = i + 1;
          break;
        }
        q += c.n;
      }
      if (bad) break;
    }
    if (tail) {
      B.group(t('More layers', 'Diğer katmanlar'));
      B.add(tail, bad ? z - tail : q - tail, 'dat', t('More layer pixels', 'Diğer katman pikselleri'), bad ? t(`layer ${bad} is longer than what is left`, `${bad}. katman kalan yerden daha uzun`) : by(q - tail));
      if (bad) return B.bad('error');
    }
    B.group(t('After the layers', 'Katmanlardan sonra'));
    rest(q, z, t('Unreadable layer data', 'Okunamayan katman verisi'));
  }

  function short(s: string) {
    return s.length > 40 ? s.slice(0, 40) + '…' : s;
  }

  function channel(id: number) {
    return id === -1 ? t('Transparency', 'Saydamlık') : id === -2 ? t('Layer mask', 'Katman maskesi') : id === -3 ? t('Real user mask', 'Gerçek kullanıcı maskesi') : id < 0 ? t(`Channel ${id}`, `Kanal ${id}`) : chName(id);
  }

  /** Fields of one layer record that `record` found whole. */
  function layer(x: Layer, title: string, first: boolean) {
    const once = (en: string, tr: string) => (first ? t(en, tr) : '');
    B.group(title);
    const side = (q: number, name: string, v: number, desc = '') => B.add(q, 4, 'hdr', name, v, desc);
    side(x.o, t('Top', 'Üst'), x.top, once('Edges of the layer in pixels, from the top left corner of the image. A layer may be smaller than the image or reach past it.', 'Katmanın kenarları; görüntünün sol üst köşesinden piksel olarak. Katman görüntüden küçük olabilir ya da dışına taşabilir.'));
    side(x.o + 4, t('Left', 'Sol'), x.left);
    side(x.o + 8, t('Bottom', 'Alt'), x.bottom);
    if (x.bottom < x.top) B.bad('error');
    side(x.o + 12, t('Right', 'Sağ'), x.right);
    if (x.right < x.left) B.bad('error');
    let q = x.o + 16;
    B.add(q, 2, 'len', t('Channels', 'Kanal sayısı'), x.ch.length, once('Each channel then gives its number and the length of its pixels.', 'Ardından her kanal numarasını ve piksellerinin uzunluğunu verir.'));
    q += 2;
    for (const c of x.ch) {
      B.add(q, 2, 'hdr', t('Channel ID', 'Kanal numarası'), `${c.id} · ${channel(c.id)}`, c === x.ch[0] ? once('0, 1, 2 are the colours, -1 the transparency, -2 the layer mask, -3 the mask made of a user mask and a vector mask.', '0, 1, 2 renkler, -1 saydamlık, -2 katman maskesi, -3 kullanıcı ve vektör maskesinden oluşan maskedir.') : '');
      if (c.id < -3 || c.id > 55) B.bad('warn');
      B.add(q + 2, wide, 'len', t('Channel data length', 'Kanal verisinin uzunluğu'), by(wide === 8 ? r.big(q + 2) : c.n), c === x.ch[0] ? once('With the two bytes of the compression.', 'Sıkıştırmanın iki byte’ı dahil.') : '');
      q += 2 + wide;
    }
    B.add(q, 4, 'sig', t('Blend mode signature', 'Karıştırma modu imzası'), code(q), once('Always “8BIM”.', 'Her zaman “8BIM”.'));
    if (!at(b, q, '8BIM')) B.bad('error');
    blend(q + 4, t('Blend mode', 'Karıştırma modu'));
    B.add(q + 8, 1, 'hdr', t('Opacity', 'Opaklık'), `${u8(q + 8)} · ${Math.round(u8(q + 8) / 2.55)}%`, once('0 is transparent, 255 opaque.', '0 saydam, 255 opaktır.'));
    B.add(q + 9, 1, 'hdr', t('Clipping', 'Kırpma'), `${u8(q + 9)} · ${p2(has({ 0: ['base', 'taban'], 1: ['clipped to the layer below', 'alttaki katmana kırpılır'] } as Record<number, Pair>, u8(q + 9)))}`);
    if (u8(q + 9) > 1) B.bad('warn');
    const fl = u8(q + 10);
    B.add(q + 10, 1, 'hdr', t('Flags', 'Bayraklar'), `${hx(fl)} · ${fl & 2 ? t('hidden', 'gizli') : t('visible', 'görünür')}${fl & 1 ? t(', transparency locked', ', saydamlık kilitli') : ''}`, once('Bit 1 is set in hidden layers. The specification calls the bit “visible”, but files are written the other way round.', 'Bit 1 gizli katmanlarda 1’dir. Belirtim bu bite “visible” (görünür) der, ama dosyalar bunun tersine yazılır.'));
    B.bits([
      { at: 0, name: t('Transparency protected', 'Saydamlık korunur') },
      { at: 1, name: t('Hidden', 'Gizli') },
      { at: 2, name: t('Obsolete', 'Kullanım dışı') },
      { at: 3, name: t('Bit 4 is valid', 'Bit 4 geçerli'), desc: t('Set since Photoshop 5.0.', 'Photoshop 5.0’dan beri 1.') },
      { at: 4, name: t('Pixels do not matter', 'Pikseller önemsiz'), desc: t('The pixel data does not change the look of the document.', 'Piksel verisi belgenin görünümünü değiştirmez.') },
    ]);
    B.add(q + 11, 1, 'dat', t('Filler', 'Dolgu'), '1 byte');
    B.add(q + 12, 4, 'len', t('Length of the extra data', 'Ek verinin uzunluğu'), by(x.end - x.extra), once('Mask, blending ranges, name and tagged blocks of this layer.', 'Bu katmanın maskesi, karıştırma aralıkları, adı ve etiketli blokları.'));
    if (x.extra === x.end) return;
    const bad = (o: number) => rest(o, x.end, t('Unreadable extra data', 'Okunamayan ek veri'));
    q = x.extra;
    if (q + 4 > x.end) return bad(q);
    const mn = u32(q);
    B.add(q, 4, 'len', t('Length of the mask data', 'Maske verisinin uzunluğu'), by(mn), once('0 when the layer has no mask.', 'Katmanın maskesi yoksa 0.'));
    q += 4;
    if (q + mn > x.end) return B.bad('error'), bad(q);
    if (mn >= 18) {
      const m = x.mask!;
      B.add(q, 16, 'hdr', t('Mask rectangle', 'Maske dikdörtgeni'), t(`top ${m.top}, left ${m.left}, bottom ${m.bottom}, right ${m.right}`, `üst ${m.top}, sol ${m.left}, alt ${m.bottom}, sağ ${m.right}`));
      B.add(q + 16, 1, 'hdr', t('Default colour of the mask', 'Maskenin varsayılan rengi'), u8(q + 16), t('Value outside the rectangle: 0 hides, 255 shows.', 'Dikdörtgenin dışındaki değer: 0 gizler, 255 gösterir.'));
      B.add(q + 17, 1, 'hdr', t('Mask flags', 'Maske bayrakları'), hx(u8(q + 17)));
      B.bits([
        { at: 0, name: t('Position relative to layer', 'Konum katmana göre') },
        { at: 1, name: t('Mask disabled', 'Maske kapalı') },
        { at: 2, name: t('Invert when blending (obsolete)', 'Karıştırırken ters çevir (kullanım dışı)') },
        { at: 3, name: t('Made from other data', 'Başka veriden üretilmiş') },
        { at: 4, name: t('Has parameters', 'Parametreleri var') },
      ]);
      if (mn > 18) B.add(q + 18, mn - 18, 'dat', mn === 20 ? t('Padding', 'Dolgu') : t('Mask parameters and real mask', 'Maske parametreleri ve gerçek maske'), by(mn - 18));
    } else if (mn) B.add(q, mn, 'dat', t('Mask data', 'Maske verisi'), by(mn));
    q += mn;
    if (q + 4 > x.end) return bad(q);
    const rn = u32(q);
    B.add(q, 4, 'len', t('Length of the blending ranges', 'Karıştırma aralıklarının uzunluğu'), by(rn));
    q += 4;
    if (q + rn > x.end) return B.bad('error'), bad(q);
    if (rn) B.add(q, rn, 'dat', t('Blending ranges', 'Karıştırma aralıkları'), `${Math.floor(rn / 8)} × 8 byte`, once('For the grey value and each channel: which brightness of this layer and of the one below is shown. 00 00 FF FF is the whole range.', 'Gri değer ve her kanal için: bu katmanın ve alttakinin hangi parlaklıklarının gösterileceği. 00 00 FF FF bütün aralıktır.'));
    q += rn;
    if (q >= x.end) return;
    const name = Math.min((u8(q) + 4) & ~3, x.end - q);
    B.add(q, name, 'str', t('Layer name', 'Katman adı'), pascal(q, x.end) || t('(empty)', '(boş)'), once('A length byte and at most 255 bytes of text, padded to a multiple of 4. The block luni holds the full name.', 'Bir uzunluk byte’ı ve en çok 255 byte metin; 4’ün katına doldurulur. Tam ad luni bloğundadır.'));
    if (u8(q) + 1 > x.end - q) B.bad('error');
    tagged(q + name, x.end, '', false);
  }

  /** Bytes a PackBits row gives, or -1 when its last run is cut. */
  function unpacked(a: number, z: number) {
    let n = 0;
    while (a < z) {
      const c = b[a++]!;
      if (c < 128) (n += c + 1), (a += c + 1);
      else if (c > 128) (n += 257 - c), a++;
    }
    return a > z ? -1 : n;
  }

  /** Checks the rows of RLE data whose byte counts are at `tab` and whose data runs from `a` to at most `z`. */
  function rows(tab: number, n: number, cw: number, a: number, z: number, want: number) {
    let lo = Infinity;
    let hi = 0;
    let wrong = 0;
    let q = a;
    const checked = z - a <= checks && z <= L;
    if (checked) checks -= z - a;
    else if (z <= L) skipped = true;
    for (let i = 0; i < n; i++) {
      const c = cw === 4 ? u32(tab + i * 4) : u16(tab + i * 2);
      if (c < lo) lo = c;
      if (c > hi) hi = c;
      if (checked && !wrong && (q + c > z || unpacked(q, q + c) !== want)) wrong = i + 1;
      q += c;
    }
    return { end: q, wrong, range: n ? (lo === hi ? String(lo) : `${lo}–${hi}`) : '0' };
  }

  /** Says whether ZIP data gives the `want` bytes it should; '' when all is well. ImageMagick writes a stream for each `plane`, of which the first is checked. */
  function zip(a: number, z: number, want: number, plane = want) {
    if (want > checks || z - a > checks) {
      skipped = true;
      return '';
    }
    checks -= want + z - a;
    const x = inflate(b, a, z, 'zlib', want + 1);
    // the Adler-32 of the data closes the stream; up to three bytes after it may be alignment
    const sum = x && adler32(x.out);
    if (!x || (!x.err && (x.out.length === want ? [4, 5, 6, 7].some((i) => u32(z - i) === sum) : x.out.length === plane))) return '';
    if (x.out.length === want) return t(' · checksum MISMATCH', ' · sağlama UYUŞMUYOR');
    return x.err ? t(' · damaged ZIP data', ' · bozuk ZIP verisi') : t(` · unpacks to ${x.out.length} bytes, not ${want}`, ` · açılınca ${want} yerine ${x.out.length} byte veriyor`);
  }

  function method(o: number) {
    const c = u16(o);
    B.add(o, 2, 'hdr', t('Compression', 'Sıkıştırma'), `${c} · ${p2(has(COMPRESSION, c))}`, t('0 raw, 1 RLE (PackBits, each row on its own), 2 ZIP, 3 ZIP of the differences between neighbours.', '0 ham, 1 RLE (PackBits; her satır ayrı), 2 ZIP, 3 komşu değerlerin farklarının ZIP’i.'));
    if (c > 3) B.bad('error');
    return c;
  }


  /** Pixels of one channel of a layer: `n` bytes at `o`, all in the file, for the rectangle `m` when it is known. */
  function pixels(o: number, n: number, name: string, m?: Rect) {
    if (n < 2) return void (B.add(o, n, 'dat', name, by(n)), B.bad('error'));
    const c = method(o);
    const a = o + 2;
    const z = o + n;
    if (a === z) return;
    const mh = m ? Math.max(0, m.bottom - m.top) : 0;
    const row = m ? rowOf(Math.max(0, m.right - m.left)) : 0;
    const cw = big ? 4 : 2;
    if (c === 1 && m && mh * cw <= z - a) {
      const d = a + mh * cw;
      const x = rows(a, mh, cw, d, z, row);
      if (mh) B.add(a, mh * cw, 'len', name + t(': row sizes', ': satır boyutları'), `${mh} × ${cw} byte · ${x.range}`, COUNTS);
      // a few spare bytes at the end are alignment
      const off = x.end > z || z - x.end > 3;
      if (d < z) B.add(d, z - d, 'dat', name, by(z - d) + (x.wrong && row ? t(` · row ${x.wrong} does not unpack to ${row} bytes`, ` · ${x.wrong}. satır açılınca ${row} byte vermiyor`) : off ? t(` · the rows add up to ${x.end - d}`, ` · satırların toplamı ${x.end - d}`) : ''));
      if ((x.wrong && row) || off) B.bad('error');
      return;
    }
    const want = mh * row;
    const wrong = !m || c > 3 ? '' : c === 0 ? (z - a < want || z - a > want + 3 ? t(` · ${want} expected`, ` · ${want} bekleniyordu`) : '') : c === 1 ? t(' · too short for its row sizes', ' · satır boyutlarına bile yetmiyor') : zip(a, z, want);
    B.add(a, z - a, 'dat', name, by(z - a) + wrong);
    if (wrong) B.bad('error');
  }

  /** The merged image, the last section. */
  function merged(o: number) {
    B.group(t('Merged image', 'Birleşik görüntü'));
    if (o + 2 > L) {
      if (o < L) add(o, 2, 'hdr', t('Compression', 'Sıkıştırma'));
      return B.short(L);
    }
    const c = method(o);
    const note = composite ? '' : t('The version info says that this is not the real picture: the file was saved without “Maximize Compatibility”.', 'Sürüm bilgisi bunun gerçek resim olmadığını söylüyor: dosya “Uyumluluğu En Üst Düzeye Çıkar” kapalıyken kaydedilmiş.');
    B.step(o, 2, t(`The merged image, ${c === 0 ? 'uncompressed' : c === 1 ? 'packed with PackBits' : 'packed with ZIP'}: first all rows of one channel, then the next channel.`, `${c === 0 ? 'Sıkıştırılmamış' : c === 1 ? 'PackBits ile sıkıştırılmış' : 'ZIP ile sıkıştırılmış'} birleşik görüntü: önce bir kanalın bütün satırları, sonra öteki kanal.`));
    const row = rowOf(w);
    const n = Math.min(nch, 56);
    let q = o + 2;
    const first = t('All rows of one channel from top to bottom, then those of the next channel.', 'Bir kanalın yukarıdan aşağıya bütün satırları, ardından öteki kanalınkiler.');
    const desc = (i: number) => (i ? '' : first + (note && ' ' + note));
    if (c === 0) {
      for (let i = 0; i < n && q < L; i++) q = B.add(q, row * h, 'dat', chName(i), by(BigInt(row * h)), desc(i));
      if (q > L || o + 2 + row * h * n > L) return B.short(L);
      if (depth === 8 && n === 1 && (mode === 1 || mode === 8)) B.raster?.({ w, h, o: o + 2, stride: w, bpp: 8, top: true, enc: 'grey' });
    } else if (c === 1) {
      const cw = big ? 4 : 2;
      const tab = q;
      const d = tab + h * n * cw;
      if (d > L) {
        if (q < L) B.add(q, h * n * cw, 'len', t('Row sizes', 'Satır boyutları'), by(h * n * cw), COUNTS);
        return B.short(L);
      }
      const out: [number, number, string][] = [];
      let bad = false;
      q = d;
      for (let i = 0; i < n; i++) {
        const tb = tab + i * h * cw;
        // the end of this channel is known only from its row sizes, so they are summed first
        let z = q;
        for (let k = 0; k < h; k++) z += cw === 4 ? u32(tb + k * 4) : u16(tb + k * 2);
        const x = rows(tb, h, cw, q, z, row);
        B.add(tb, h * cw, 'len', chName(i) + t(': row sizes', ': satır boyutları'), `${h} × ${cw} byte · ${x.range}`, i ? '' : COUNTS);
        out.push([q, z, x.wrong ? t(` · row ${x.wrong} does not unpack to ${row} bytes`, ` · ${x.wrong}. satır açılınca ${row} byte vermiyor`) : '']);
        q = z;
      }
      out.forEach(([a, z, wrong], i) => {
        if (a >= L) return;
        B.add(a, z - a, 'dat', chName(i), by(z - a) + wrong, desc(i));
        if (wrong) B.bad('error'), (bad = true);
      });
      if (q > L) return B.short(L);
      if (bad) return tailOf(q);
    } else {
      if (q >= L) return B.short(L);
      const wrong = c > 3 ? '' : zip(q, L, row * h * n, row * h);
      B.add(q, L - q, 'dat', t('Pixels of all channels', 'Bütün kanalların pikselleri'), by(L - q) + wrong, desc(0));
      if (wrong) B.bad('error');
      return;
    }
    tailOf(q);
  }

  function tailOf(q: number) {
    if (q >= L) return;
    const blank = zero(b, q, L);
    B.group(t('After the image', 'Görüntüden sonra'));
    B.add(q, L - q, 'dat', blank ? t('Padding', 'Dolgu') : t('Trailing data', 'Sondaki veri'), by(L - q), t('Bytes after the last row of the merged image; the format has no use for them.', 'Birleşik görüntünün son satırından sonraki byte’lar; biçimde bir işlevleri yoktur.'));
    if (!blank) B.bad('warn');
    B.trailing();
  }
}
