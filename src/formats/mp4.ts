import { at, by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Builder, Spec } from '../core/model';

const boxDesc = (t: T): Record<string, string> => ({
  ftyp: t('File type: the major brand and the brands this file is compatible with.', 'Dosya türü: ana marka ve dosyanın uyumlu olduğu markalar.'),
  moov: t('Movie: all metadata (tracks, timing, sample tables). Players need it before playback.', 'Film: tüm meta veri (izler, zamanlama, örnek tabloları). Oynatıcı oynatmadan önce buna ihtiyaç duyar.'),
  mvhd: t('Movie header: timescale, duration and creation time of the whole presentation.', 'Film başlığı: tüm sunumun zaman ölçeği, süresi ve oluşturulma zamanı.'),
  trak: t('Track: one stream of video, audio, subtitles or hints.', 'İz: tek bir video, ses, altyazı ya da ipucu akışı.'),
  tkhd: t('Track header: track ID, duration, dimensions.', 'İz başlığı: iz kimliği, süre, boyutlar.'),
  edts: t('Edit container.', 'Düzenleme kapsayıcısı.'),
  elst: t('Edit list: maps the presentation timeline onto the media timeline.', 'Düzenleme listesi: sunum zaman çizelgesini medya zaman çizelgesine eşler.'),
  mdia: t('Media: everything about the track’s media data.', 'Medya: izin medya verisine dair her şey.'),
  mdhd: t('Media header: the track’s own timescale, duration and language.', 'Medya başlığı: izin kendi zaman ölçeği, süresi ve dili.'),
  hdlr: t('Handler: the kind of media (vide, soun, meta…).', 'İşleyici: medyanın türü (vide, soun, meta…).'),
  minf: t('Media information.', 'Medya bilgisi.'),
  vmhd: t('Video media header.', 'Video medya başlığı.'),
  smhd: t('Sound media header.', 'Ses medya başlığı.'),
  dinf: t('Data information: where the media data lives.', 'Veri bilgisi: medya verisinin nerede olduğu.'),
  dref: t('Data reference table.', 'Veri başvuru tablosu.'),
  'url ': t('Data reference URL; flag 1 means “in this file”.', 'Veri başvuru URL’si; bayrak 1 “bu dosyada” demektir.'),
  stbl: t('Sample table: timing, sizes and file offsets of every sample.', 'Örnek tablosu: her örneğin zamanlaması, boyutu ve dosya ofseti.'),
  stsd: t('Sample descriptions: codec and its setup.', 'Örnek tanımları: codec ve ayarları.'),
  stts: t('Decoding time to sample: runs of (count, duration).', 'Çözme zamanından örneğe: (sayı, süre) dizileri.'),
  ctts: t('Composition offsets: display time minus decoding time.', 'Kompozisyon ofsetleri: gösterim zamanı eksi çözme zamanı.'),
  stss: t('Sync samples: which samples are key frames.', 'Eşitleme örnekleri: hangi örneklerin anahtar kare olduğu.'),
  stsc: t('Sample to chunk: how samples are grouped into chunks.', 'Örnekten parçaya: örneklerin parçalara nasıl gruplandığı.'),
  stsz: t('Sample sizes.', 'Örnek boyutları.'),
  stco: t('Chunk offsets (32-bit): where each chunk starts in the file.', 'Parça ofsetleri (32-bit): her parçanın dosyada başladığı yer.'),
  co64: t('Chunk offsets (64-bit).', 'Parça ofsetleri (64-bit).'),
  sgpd: t('Sample group descriptions.', 'Örnek grubu tanımları.'),
  sbgp: t('Sample to group mapping.', 'Örnekten gruba eşleme.'),
  avc1: t('H.264/AVC visual sample entry.', 'H.264/AVC görsel örnek kaydı.'),
  hvc1: t('H.265/HEVC visual sample entry.', 'H.265/HEVC görsel örnek kaydı.'),
  av01: t('AV1 visual sample entry.', 'AV1 görsel örnek kaydı.'),
  mp4a: t('MPEG-4 audio (AAC) sample entry.', 'MPEG-4 ses (AAC) örnek kaydı.'),
  avcC: t('AVC decoder configuration: profile, level, SPS and PPS.', 'AVC çözücü yapılandırması: profil, seviye, SPS ve PPS.'),
  hvcC: t('HEVC decoder configuration.', 'HEVC çözücü yapılandırması.'),
  esds: t('Elementary stream descriptor (MPEG-4 Systems).', 'Temel akış tanımlayıcı (MPEG-4 Systems).'),
  pasp: t('Pixel aspect ratio.', 'Piksel en-boy oranı.'),
  btrt: t('Bit rate: buffer size, maximum and average bit rate.', 'Bit hızı: tampon boyutu, en yüksek ve ortalama bit hızı.'),
  colr: t('Colour information.', 'Renk bilgisi.'),
  udta: t('User data: free-form metadata.', 'Kullanıcı verisi: serbest biçimli meta veri.'),
  meta: t('Metadata container.', 'Meta veri kapsayıcısı.'),
  ilst: t('iTunes-style metadata item list.', 'iTunes tarzı meta veri öğe listesi.'),
  mvex: t('Movie extends: the file is fragmented.', 'Film uzantısı: dosya parçalıdır (fragmented).'),
  moof: t('Movie fragment: metadata for the next run of samples.', 'Film parçası: sonraki örnek dizisinin meta verisi.'),
  traf: t('Track fragment.', 'İz parçası.'),
  mfra: t('Movie fragment random access.', 'Film parçası rastgele erişim tablosu.'),
  mdat: t('Media data: the encoded samples (frames, audio packets) the sample tables point into.', 'Medya verisi: örnek tablolarının işaret ettiği kodlanmış örnekler (kareler, ses paketleri).'),
  free: t('Free space: padding a writer can reuse; readers skip it.', 'Boş alan: yazıcının yeniden kullanabileceği dolgu; okuyucular atlar.'),
  skip: t('Free space: padding a writer can reuse; readers skip it.', 'Boş alan: yazıcının yeniden kullanabileceği dolgu; okuyucular atlar.'),
  uuid: t('Vendor box identified by a 16-byte UUID.', '16 byte’lık UUID ile tanımlanan üretici kutusu.'),
  wide: t('QuickTime placeholder: 8 bytes kept so mdat can grow a 64-bit size in place.', 'QuickTime yer tutucusu: mdat’ın yerinde 64 bit boyuta büyüyebilmesi için ayrılan 8 byte.'),
  pnot: t('QuickTime preview pointer.', 'QuickTime önizleme işaretçisi.'),
  pitm: t('Primary item: the ID of the image a viewer shows.', 'Birincil öğe: görüntüleyicinin gösterdiği görselin kimliği.'),
  iinf: t('Item information: one infe box per item (image, Exif, XMP...).', 'Öğe bilgisi: her öğe (görsel, Exif, XMP...) için bir infe kutusu.'),
  infe: t('Item info entry: item ID, type (av01, grid, Exif, mime) and name.', 'Öğe bilgi kaydı: öğe kimliği, türü (av01, grid, Exif, mime) ve adı.'),
  iloc: t('Item locations: where each item’s bytes are, as extents in the file or in idat.', 'Öğe konumları: her öğenin byte’larının dosyada ya da idat’ta nerede olduğu.'),
  iref: t('Item references: thumbnails, alpha planes, grid tiles and metadata linked to images.', 'Öğe başvuruları: görsellere bağlı küçük resimler, alfa düzlemleri, grid parçaları ve meta veri.'),
  iprp: t('Item properties: the property container and the item-to-property links.', 'Öğe özellikleri: özellik kapsayıcısı ve öğe-özellik bağlantıları.'),
  ipco: t('Item property container: ispe, pixi, av1C, colr and other properties, referenced by index.', 'Öğe özellik kapsayıcısı: dizinle başvurulan ispe, pixi, av1C, colr ve diğer özellikler.'),
  ipma: t('Item property associations: which properties (1-based indexes into ipco) apply to each item.', 'Öğe özellik ilişkileri: her öğeye hangi özelliklerin (ipco’ya 1’den başlayan dizinler) uygulandığı.'),
  ispe: t('Image spatial extents: width and height of the image.', 'Görsel boyutları: görselin genişliği ve yüksekliği.'),
  pixi: t('Pixel information: channel count and bits per channel.', 'Piksel bilgisi: kanal sayısı ve kanal başına bit.'),
  av1C: t('AV1 codec configuration: profile, level, bit depth, chroma subsampling.', 'AV1 codec yapılandırması: profil, seviye, bit derinliği, renk alt örneklemesi.'),
  idat: t('Item data stored inside the meta box, for small items.', 'Küçük öğeler için meta kutusunun içinde saklanan öğe verisi.'),
  irot: t('Image rotation in steps of 90° anticlockwise.', 'Saat yönünün tersine 90° adımlarla görsel döndürme.'),
  auxC: t('Auxiliary type, such as an alpha plane URN.', 'Yardımcı tür; örneğin bir alfa düzlemi URN’si.'),
});

/** A box at 0 is ftyp: its major brand, then compatible brands up to the box end. */
function brands(b: Uint8Array) {
  if (b.length < 16 || !at(b, 4, 'ftyp')) return [];
  const n = Math.min(((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0, b.length, 8 + 4 + 4 + 4 * 64);
  const out = [String.fromCharCode(...b.subarray(8, 12))];
  for (let o = 16; o + 4 <= n; o += 4) out.push(String.fromCharCode(...b.subarray(o, o + 4)));
  return out;
}
/** AVIF: ftyp with the avif (still) or avis (sequence) brand. */
export const avifMatch = (b: Uint8Array) => brands(b).some((x) => x === 'avif' || x === 'avis');
/** QuickTime: major brand "qt  ", or an old file with no ftyp that starts with a QuickTime atom. */
export const movMatch = (b: Uint8Array) =>
  at(b, 4, 'ftyp') ? at(b, 8, 'qt  ') : b.length >= 8 && ['moov', 'wide', 'free', 'skip', 'pnot', 'mdat'].some((s) => at(b, 4, s)) && ((b[0]! << 24) | (b[1]! << 16) | (b[2]! << 8) | b[3]!) >>> 0 >= 8;

const CONTAINERS = new Set(['iprp', 'ipco', 'moov', 'trak', 'edts', 'mdia', 'minf', 'dinf', 'stbl', 'udta', 'mvex', 'moof', 'traf', 'mfra', 'ilst', 'sinf', 'schi']);
const VISUAL = new Set(['avc1', 'avc3', 'hvc1', 'hev1', 'av01', 'vp09', 'mp4v', 'encv']);
const AUDIO = new Set(['mp4a', 'Opus', 'fLaC', 'ac-3', 'ec-3', 'alac', 'enca']);
// Full boxes whose body is an entry count and a table: [bytes per entry in version 0, in version 1].
const TABLES: Record<string, [number, number]> = { stts: [8, 8], ctts: [8, 8], stss: [4, 4], stco: [4, 4], co64: [8, 8], stsc: [12, 12], elst: [12, 20] };

const MAX_BOXES = 50_000;
const MAX_DEPTH = 16;
const MAX_BRANDS = 64;
const MAC_EPOCH = 2082844800;
// names are cut to 160 chars for display anyway; decoding a huge box body would only waste time
const MAX_NAME = 512;

const fix16 = (x: Int) => (Number(x) / 65536).toFixed(4).replace(/\.?0+$/, '');
const fix8 = (x: Int) => (Number(x) / 256).toFixed(2).replace(/\.?0+$/, '');
const s8_8 = (x: Int) => fix8((Number(x) << 16) >> 16);

export function mp4(b: Uint8Array, B: Builder) {
  const { t } = B;
  const D = boxDesc(t);
  const r = reader(b, false);
  let boxes = 0;
  const time = (x: Int) => {
    const s = Number(x);
    if (!s) return t('0 · not set', '0 · ayarlanmamış');
    const d = new Date((s - MAC_EPOCH) * 1000);
    return s + ' · ' + (isNaN(d.getTime()) ? '?' : d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
  };
  const timeDesc = t('Seconds since 1904-01-01 00:00 UTC (the classic Mac epoch).', '1904-01-01 00:00 UTC’den (klasik Mac başlangıcı) bu yana geçen saniye.');
  const lang = (x: Int) => {
    const v = Number(x);
    return hx(v) + ' · ' + String.fromCharCode(((v >> 10) & 31) + 0x60, ((v >> 5) & 31) + 0x60, (v & 31) + 0x60);
  };

  /** Version and flags of a FullBox; returns the version. */
  const full = (p: number) => {
    if (p + 4 > b.length) return -1;
    B.add(p, 1, 'hdr', t('Version', 'Sürüm'), b[p], t('FullBox version; version 1 usually widens times and durations to 64 bits.', 'FullBox sürümü; sürüm 1 genelde zaman ve süreleri 64 bite genişletir.'));
    B.add(p + 1, 3, 'hdr', t('Flags', 'Bayraklar'), hx((b[p + 1]! << 16) | (b[p + 2]! << 8) | b[p + 3]!));
    return b[p]!;
  };

  /** Decodes the body [p, z) of a box; whatever stays unread becomes one data field. */
  const body = (type: string, p: number, z: number, depth: number, path: string) => {
    let q = p;
    const W = (v: number) => (v === 1 ? 8 : 4);
    const fits = (n: number) => q + n <= z;
    // callers check fits() first, so seq never reads past the box end
    const s = (spec: Spec) => {
      const v = seq(r, B, q, spec);
      q = v._end;
      return v;
    };
    if (type === 'ftyp' || type === 'styp') {
      if (fits(8)) {
        B.add(q, 4, 'str', t('Major brand', 'Ana marka'), r.str(q, 4), t('The specification this file is best read with, e.g. isom, mp42, M4A, qt.', 'Dosyanın en iyi okunduğu spesifikasyon, ör. isom, mp42, M4A, qt.'));
        B.add(q + 4, 4, 'hdr', t('Minor version', 'Alt sürüm'), hx(r.u32(q + 4)));
        q += 8;
        const list: string[] = [];
        for (let i = 0; i < MAX_BRANDS && fits(4); i++, q += 4) list.push(r.str(q, 4));
        if (list.length) B.add(q - list.length * 4, list.length * 4, 'str', t('Compatible brands', 'Uyumlu markalar'), list.join(', '), t('Four-character brands; a reader that supports any one of them can play the file.', 'Dört karakterli markalar; bunlardan birini destekleyen okuyucu dosyayı oynatabilir.'));
      }
    } else if ((type === 'mvhd' || type === 'tkhd' || type === 'mdhd') && fits(4)) {
      const v = full(q);
      // ISO/IEC 14496-12 §8.3.2 track header flags
      if (type === 'tkhd')
        B.bits([
          { at: 0, name: 'track_enabled', desc: t('The track is enabled; a disabled track is ignored by players.', 'İz etkin; devre dışı izi oynatıcılar yok sayar.') },
          { at: 1, name: 'track_in_movie', desc: t('The track is used in the presentation.', 'İz sunumda kullanılır.') },
          { at: 2, name: 'track_in_preview', desc: t('The track is used when previewing.', 'İz önizlemede kullanılır.') },
          { at: 3, name: 'track_size_is_aspect_ratio', desc: t('Width and height give only an aspect ratio, not a size.', 'Genişlik ve yükseklik boyut değil yalnızca en-boy oranı verir.') },
        ], false);
      q += 4;
      const w = W(v);
      const head: Spec = [
        ['ct', w, 'hdr', t('Creation time', 'Oluşturulma zamanı'), time, timeDesc],
        ['mt', w, 'hdr', t('Modification time', 'Değişiklik zamanı'), time, timeDesc],
      ];
      if (type === 'tkhd') {
        if (!fits(w * 3 + 68)) return finish(q, z, type);
        s([...head, ['id', 4, 'hdr', t('Track ID', 'İz kimliği'), undefined, t('Unique, non-zero number of this track.', 'Bu izin benzersiz, sıfır olmayan numarası.')], ['r0', 4, 'hdr', t('Reserved', 'Ayrılmış')], ['du', w, 'hdr', t('Duration', 'Süre'), undefined, t('In the movie timescale (mvhd).', 'Film zaman ölçeği (mvhd) cinsinden.')]]);
        q = B.add(q, 8, 'hdr', t('Reserved', 'Ayrılmış'), '8 byte');
        s([
          ['ly', 2, 'hdr', t('Layer', 'Katman'), undefined, t('Front-to-back order; lower is closer to the viewer.', 'Önden arkaya sıra; küçük değer izleyiciye daha yakındır.')],
          ['ag', 2, 'hdr', t('Alternate group', 'Alternatif grup')],
          ['vo', 2, 'hdr', t('Volume', 'Ses düzeyi'), fix8, t('8.8 fixed point; 1 for audio tracks, 0 otherwise.', '8.8 sabit noktalı; ses izlerinde 1, diğerlerinde 0.')],
          ['r1', 2, 'hdr', t('Reserved', 'Ayrılmış')],
        ]);
        q = B.add(q, 36, 'hdr', t('Matrix', 'Matris'), '3×3', t('Transformation matrix for the video (rotation, scaling).', 'Video için dönüşüm matrisi (döndürme, ölçekleme).'));
        s([
          ['w', 4, 'hdr', t('Width', 'Genişlik'), (x) => fix16(x) + ' px', t('16.16 fixed point presentation width.', '16.16 sabit noktalı gösterim genişliği.')],
          ['h', 4, 'hdr', t('Height', 'Yükseklik'), (x) => fix16(x) + ' px', t('16.16 fixed point presentation height.', '16.16 sabit noktalı gösterim yüksekliği.')],
        ]);
      } else if (type === 'mvhd') {
        if (!fits(w * 3 + 4 + 4 + 2 + 10 + 36 + 24 + 4)) return finish(q, z, type);
        s([...head, ['ts', 4, 'hdr', t('Timescale', 'Zaman ölçeği'), (x) => x + ' Hz', t('Time units per second for the movie.', 'Film için saniyedeki zaman birimi.')], ['du', w, 'hdr', t('Duration', 'Süre'), undefined, t('Length of the longest track, in the timescale above.', 'En uzun izin süresi, yukarıdaki zaman ölçeği cinsinden.')], ['rt', 4, 'hdr', t('Preferred rate', 'Tercih edilen hız'), fix16, t('16.16 fixed point; 1 is normal speed.', '16.16 sabit noktalı; 1 normal hızdır.')], ['vo', 2, 'hdr', t('Preferred volume', 'Tercih edilen ses düzeyi'), fix8, t('8.8 fixed point; 1 is full volume.', '8.8 sabit noktalı; 1 tam ses düzeyidir.')]]);
        q = B.add(q, 10, 'hdr', t('Reserved', 'Ayrılmış'), '10 byte');
        q = B.add(q, 36, 'hdr', t('Matrix', 'Matris'), '3×3', t('Transformation matrix for the video (rotation, scaling).', 'Video için dönüşüm matrisi (döndürme, ölçekleme).'));
        q = B.add(q, 24, 'hdr', t('Pre-defined', 'Önceden tanımlı'), '24 byte', t('Zeroed in ISO files; QuickTime preview and poster times.', 'ISO dosyalarında sıfır; QuickTime önizleme ve poster zamanları.'));
        s([['nt', 4, 'hdr', t('Next track ID', 'Sonraki iz kimliği'), undefined, t('A value larger than every track ID in use.', 'Kullanılan tüm iz kimliklerinden büyük bir değer.')]]);
      } else {
        if (!fits(w * 3 + 8)) return finish(q, z, type);
        s([...head, ['ts', 4, 'hdr', t('Timescale', 'Zaman ölçeği'), (x) => x + ' Hz', t('Time units per second for this track’s media.', 'Bu izin medyası için saniyedeki zaman birimi.')], ['du', w, 'hdr', t('Duration', 'Süre')], ['lg', 2, 'hdr', t('Language', 'Dil'), lang, t('ISO 639-2/T code packed as three 5-bit letters.', 'Üç adet 5 bitlik harfe paketlenmiş ISO 639-2/T kodu.')]]);
        const letter = t('A letter as its code minus 0x60 (1 = a). QuickTime values below 0x400 are Macintosh language codes instead.', 'Kodu eksi 0x60 olarak bir harf (1 = a). QuickTime’da 0x400’ün altındaki değerler bunun yerine Macintosh dil kodudur.');
        B.bits([
          { at: 15, name: t('Pad', 'Dolgu'), desc: t('Always 0.', 'Her zaman 0.') },
          { at: 10, w: 5, name: t('First letter', 'Birinci harf'), desc: letter },
          { at: 5, w: 5, name: t('Second letter', 'İkinci harf'), desc: letter },
          { at: 0, w: 5, name: t('Third letter', 'Üçüncü harf'), desc: letter },
        ], false);
        s([['pd', 2, 'hdr', t('Pre-defined', 'Önceden tanımlı')]]);
      }
    } else if (type === 'hdlr' && fits(24)) {
      full(q);
      q += 4;
      s([['pd', 4, 'hdr', t('Pre-defined', 'Önceden tanımlı')]]);
      B.add(q, 4, 'str', t('Handler type', 'İşleyici türü'), r.str(q, 4), t('vide video, soun audio, subt subtitles, meta metadata, hint hints.', 'vide video, soun ses, subt altyazı, meta meta veri, hint ipucu.'));
      q = B.add(q + 4, 12, 'hdr', t('Reserved', 'Ayrılmış'), '12 byte');
      if (q < z) q = B.add(q, z - q, 'str', t('Name', 'Ad'), r.utf(q, Math.min(z - q, MAX_NAME)).replace(/\0+$/, ''), t('Human-readable, null-terminated track name.', 'İnsan tarafından okunabilir, null ile biten iz adı.'));
    } else if (type === 'vmhd' && fits(12)) {
      full(q);
      q += 4;
      s([['gm', 2, 'hdr', t('Graphics mode', 'Grafik modu'), (x) => x + (x ? '' : t(' · copy', ' · kopyala')), t('How the video is composed over what lies below; 0 copies it as is.', 'Videonun alttaki görüntünün üzerine nasıl bindirildiği; 0 olduğu gibi kopyalar.')]]);
      q = B.add(q, 6, 'hdr', t('Opcolor', 'İşlem rengi'), 'RGB', t('Red, green, blue (16 bits each) used by some graphics modes.', 'Bazı grafik modlarının kullandığı kırmızı, yeşil, mavi (her biri 16 bit).'));
    } else if (type === 'smhd' && fits(8)) {
      full(q);
      q += 4;
      s([['bl', 2, 'hdr', t('Balance', 'Denge'), s8_8, t('8.8 fixed point stereo balance; 0 is centre, -1 full left.', '8.8 sabit noktalı stereo denge; 0 orta, -1 tamamen sol.')], ['rs', 2, 'hdr', t('Reserved', 'Ayrılmış')]]);
    } else if (type === 'url ' && fits(4)) {
      full(q);
      B.bits([{ at: 0, name: t('Self-contained', 'Kendi içinde'), desc: t('The media data is in this file; no URL string follows.', 'Medya verisi bu dosyada; ardından URL dizgesi gelmez.') }], false);
      q += 4;
      if (q < z) q = B.add(q, z - q, 'str', 'URL', r.utf(q, Math.min(z - q, MAX_NAME)));
    } else if (type === 'stsz' && fits(12)) {
      full(q);
      q += 4;
      const v = s([
        ['sz', 4, 'len', t('Sample size', 'Örnek boyutu'), (x) => (x ? by(x) : t('0 · sizes in table', '0 · boyutlar tabloda')), t('Non-zero when every sample has the same size.', 'Tüm örnekler aynı boyuttaysa sıfırdan farklıdır.')],
        ['n', 4, 'len', t('Sample count', 'Örnek sayısı')],
      ]);
      if (!Number(v.sz) && q < z) q = table(q, z, Number(v.n), 4);
    } else if (type in TABLES && fits(8)) {
      const v = full(q);
      q += 4;
      const n = r.u32(q);
      q = B.add(q, 4, 'len', t('Entry count', 'Kayıt sayısı'), n);
      q = table(q, z, n, TABLES[type]![v === 1 ? 1 : 0], type);
    } else if ((type === 'dref' || type === 'stsd') && fits(8)) {
      full(q);
      q += 4;
      q = B.add(q, 4, 'len', t('Entry count', 'Kayıt sayısı'), r.u32(q));
      walk(q, z, depth + 1, path);
      return;
    } else if (type === 'meta' && fits(4)) {
      // QuickTime writes meta without version/flags; ISO always has them, and then the next 4 bytes are a child size, not a type
      if (r.u32(q) === 0) {
        full(q);
        q += 4;
      }
      walk(q, z, depth + 1, path);
      return;
    } else if (VISUAL.has(type) && fits(78)) {
      q = B.add(q, 6, 'hdr', t('Reserved', 'Ayrılmış'), '6 byte');
      s([
        ['dr', 2, 'hdr', t('Data reference index', 'Veri başvuru indeksi'), undefined, t('1-based index into dref.', 'dref içinde 1’den başlayan indeks.')],
      ]);
      q = B.add(q, 16, 'hdr', t('Pre-defined / reserved', 'Önceden tanımlı / ayrılmış'), '16 byte');
      s([
        ['w', 2, 'hdr', t('Width', 'Genişlik'), (x) => x + ' px', t('Coded width in pixels.', 'Piksel cinsinden kodlanmış genişlik.')],
        ['h', 2, 'hdr', t('Height', 'Yükseklik'), (x) => x + ' px', t('Coded height in pixels.', 'Piksel cinsinden kodlanmış yükseklik.')],
        ['hr', 4, 'hdr', t('Horizontal resolution', 'Yatay çözünürlük'), (x) => fix16(x) + ' dpi'],
        ['vr', 4, 'hdr', t('Vertical resolution', 'Dikey çözünürlük'), (x) => fix16(x) + ' dpi'],
        ['rs', 4, 'hdr', t('Reserved', 'Ayrılmış')],
        ['fc', 2, 'hdr', t('Frame count', 'Kare sayısı'), undefined, t('Frames per sample; 1 for normal video.', 'Örnek başına kare; normal videoda 1.')],
      ]);
      const L = Math.min(b[q]!, 31);
      B.add(q, 32, 'str', t('Compressor name', 'Sıkıştırıcı adı'), r.str(q + 1, L), t('Pascal string: one length byte, then up to 31 characters, padded to 32 bytes.', 'Pascal dizgesi: bir uzunluk byte’ı, ardından en fazla 31 karakter; 32 byte’a doldurulur.'));
      q += 32;
      s([
        ['dp', 2, 'hdr', t('Depth', 'Derinlik'), (x) => hx(x) + (x === 0x18 ? t(' · colour, no alpha', ' · renkli, alfasız') : ''), undefined],
        ['pd', 2, 'hdr', t('Pre-defined', 'Önceden tanımlı'), hx],
      ]);
      walk(q, z, depth + 1, path);
      return;
    } else if (AUDIO.has(type) && fits(28)) {
      q = B.add(q, 6, 'hdr', t('Reserved', 'Ayrılmış'), '6 byte');
      s([
        ['dr', 2, 'hdr', t('Data reference index', 'Veri başvuru indeksi'), undefined, t('1-based index into dref.', 'dref içinde 1’den başlayan indeks.')],
        ['rs', 8, 'hdr', t('Reserved', 'Ayrılmış'), () => '8 byte', t('Zero in ISO files; QuickTime puts the sound description version (0, 1 or 2), revision and vendor here.', 'ISO dosyalarında sıfır; QuickTime buraya ses tanımı sürümünü (0, 1 ya da 2), revizyonu ve üreticiyi yazar.')],
        ['ch', 2, 'hdr', t('Channel count', 'Kanal sayısı')],
        ['ss', 2, 'hdr', t('Sample size', 'Örnek boyutu'), (x) => x + ' bit'],
        ['pd', 4, 'hdr', t('Pre-defined / reserved', 'Önceden tanımlı / ayrılmış'), hx],
        ['sr', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => (Number(x) >>> 16) + ' Hz', t('16.16 fixed point; the integer part is the rate.', '16.16 sabit noktalı; tam sayı kısmı hızdır.')],
      ]);
      // QuickTime sound descriptions version 1 and 2 (first 2 of the 8 reserved bytes) carry 16 or 36 more bytes before the child boxes
      const qt = r.u16(q - 20);
      const extra = qt === 1 ? 16 : qt === 2 ? 36 : 0;
      if (extra && fits(extra)) q = B.add(q, extra, 'hdr', t('QuickTime sound fields', 'QuickTime ses alanları'), by(extra), t('Version 1 adds samples per packet and bytes per packet, frame and sample; version 2 adds a 64-bit float rate and the channel and format details.', 'Sürüm 1 paket başına örnek ile paket, kare ve örnek başına byte’ı ekler; sürüm 2 64 bit kayan noktalı hız ile kanal ve biçim ayrıntılarını ekler.'));
      walk(q, z, depth + 1, path);
      return;
    } else if (type === 'avcC' && fits(6)) {
      s([
        ['cv', 1, 'hdr', t('Configuration version', 'Yapılandırma sürümü')],
        ['pr', 1, 'hdr', t('Profile', 'Profil'), (x) => x + ({ 66: ' · Baseline', 77: ' · Main', 100: ' · High' }[Number(x)] ?? '')],
        ['pc', 1, 'hdr', t('Profile compatibility', 'Profil uyumluluğu'), hx],
        ['lv', 1, 'hdr', t('Level', 'Seviye'), (x) => (Number(x) / 10).toString()],
        ['ls', 1, 'hdr', t('NAL length size', 'NAL uzunluk boyutu'), (x) => by((Number(x) & 3) + 1), t('Size of the length prefix before each NAL unit in mdat.', 'mdat içinde her NAL biriminden önceki uzunluk önekinin boyutu.')],
      ]);
      if (q < z) q = B.add(q, z - q, 'dat', t('Parameter sets', 'Parametre kümeleri'), by(z - q), t('Sequence (SPS) and picture (PPS) parameter sets, each with a 16-bit length.', 'Dizi (SPS) ve resim (PPS) parametre kümeleri; her biri 16 bit uzunlukla.'));
    } else if (type === 'pasp' && fits(8)) {
      s([['h', 4, 'hdr', t('Horizontal spacing', 'Yatay aralık')], ['v', 4, 'hdr', t('Vertical spacing', 'Dikey aralık')]]);
    } else if (type === 'btrt' && fits(12)) {
      s([['bs', 4, 'len', t('Buffer size', 'Tampon boyutu'), by], ['mx', 4, 'hdr', t('Maximum bit rate', 'En yüksek bit hızı'), (x) => x + ' bit/s'], ['av', 4, 'hdr', t('Average bit rate', 'Ortalama bit hızı'), (x) => x + ' bit/s']]);
    } else if (type === 'pitm' && fits(4)) {
      const v = full(q);
      q += 4;
      if (fits(v ? 4 : 2)) q = B.add(q, v ? 4 : 2, 'hdr', t('Item ID', 'Öğe kimliği'), v ? r.u32(q) : r.u16(q));
    } else if (type === 'iinf' && fits(4)) {
      const v = full(q);
      q += 4;
      if (fits(v ? 4 : 2)) q = B.add(q, v ? 4 : 2, 'len', t('Entry count', 'Kayıt sayısı'), v ? r.u32(q) : r.u16(q));
      walk(q, z, depth + 1, path);
      return;
    } else if (type === 'iref' && fits(4)) {
      full(q);
      walk(q + 4, z, depth + 1, path);
      return;
    } else if (type === 'infe' && fits(4)) {
      const v = full(q);
      q += 4;
      if (v >= 2 && fits(v === 3 ? 10 : 8)) {
        q = B.add(q, v === 3 ? 4 : 2, 'hdr', t('Item ID', 'Öğe kimliği'), v === 3 ? r.u32(q) : r.u16(q));
        q = B.add(q, 2, 'hdr', t('Protection index', 'Koruma indeksi'), r.u16(q), t('0 when the item is not encrypted.', 'Öğe şifreli değilse 0.'));
        const it = r.str(q, 4);
        q = B.add(q, 4, 'sig', t('Item type', 'Öğe türü'), it, t('av01 an AV1 image, grid a tiled image, Exif metadata, mime a typed blob such as XMP.', 'av01 AV1 görseli, grid parçalı görsel, Exif meta verisi, mime XMP gibi türü belli bir veri.'));
        let e = q;
        while (e < z && b[e]) e++;
        if (e < z) q = B.add(q, e + 1 - q, 'str', t('Item name', 'Öğe adı'), r.utf(q, Math.min(e - q, MAX_NAME)));
        if (it === 'mime' && q < z) {
          e = q;
          while (e < z && b[e]) e++;
          q = B.add(q, Math.min(e + 1, z) - q, 'str', t('Content type', 'İçerik türü'), r.utf(q, Math.min(e - q, MAX_NAME)));
        }
      }
    } else if (type === 'iloc' && fits(8)) {
      const v = full(q);
      q += 4;
      const os = b[q]! >> 4, ls = b[q]! & 15, bs = b[q + 1]! >> 4, is = v ? b[q + 1]! & 15 : 0;
      q = B.add(q, 2, 'hdr', t('Field sizes', 'Alan boyutları'), `offset ${os}, length ${ls}, base offset ${bs}${v ? `, index ${is}` : ''}`, t('Byte widths of the offset, length, base offset and extent index fields that follow (0, 4 or 8).', 'Ardından gelen offset, length, base offset ve extent index alanlarının byte genişlikleri (0, 4 ya da 8).'));
      B.bits([
        { at: 12, w: 4, name: 'offset_size', desc: t('Bytes of each extent offset.', 'Her parça konumunun byte sayısı.') },
        { at: 8, w: 4, name: 'length_size', desc: t('Bytes of each extent length.', 'Her parça uzunluğunun byte sayısı.') },
        { at: 4, w: 4, name: 'base_offset_size', desc: t('Bytes of each item’s base offset.', 'Her öğenin temel konumunun byte sayısı.') },
        ...(v ? [{ at: 0, w: 4, name: 'index_size', desc: t('Bytes of each extent index (versions 1 and 2); reserved in version 0.', 'Her parça dizininin byte sayısı (sürüm 1 ve 2); sürüm 0’da ayrılmış.') }] : []),
      ], false);
      const iw = v === 2 ? 4 : 2;
      if (!fits(iw)) return finish(q, z, type);
      const n = iw === 4 ? r.u32(q) : r.u16(q);
      q = B.add(q, iw, 'len', t('Item count', 'Öğe sayısı'), n);
      const num = (o: number, w: number) => (w === 8 ? Number(r.big(o)) : w === 4 ? r.u32(o) : w === 2 ? r.u16(o) : 0);
      for (let i = 0; i < Math.min(n, 1000); i++) {
        const start = q;
        const head = iw + (v ? 2 : 0) + 2 + bs + 2;
        if (!fits(head)) break;
        const id = num(q, iw);
        const cm = v ? r.u16(q + iw) & 15 : 0;
        let e = q + iw + (v ? 2 : 0) + 2;
        const base = num(e, bs);
        e += bs;
        const ec = r.u16(e);
        e += 2;
        const ext: string[] = [];
        let past = false;
        for (let k = 0; k < ec && e + is + os + ls <= z; k++) {
          e += is;
          const off = num(e, os), len = num(e + os, ls);
          e += os + ls;
          if (k < 3) ext.push(`${hx(base + off)}+${len}`);
          // file-offset extents (method 0) must lie inside the file
          past ||= cm === 0 && base + off + len > b.length;
        }
        q = Math.min(e, z);
        B.add(start, q - start, 'hdr', t('Item location', 'Öğe konumu'), t(`item ${id}${cm === 1 ? ' in idat' : ''}: ${ec} extent${ec === 1 ? '' : 's'} ${ext.join(', ')}`, `öğe ${id}${cm === 1 ? ' idat içinde' : ''}: ${ec} parça ${ext.join(', ')}`), i ? '' : t('Item ID, construction method (0 file offset, 1 idat), base offset, then offset and length of each extent.', 'Öğe kimliği, yapım yöntemi (0 dosya konumu, 1 idat), temel konum, ardından her parçanın konumu ve uzunluğu.'));
        if (past) B.bad(true);
      }
    } else if (type === 'ispe' && fits(12)) {
      full(q);
      q += 4;
      s([['w', 4, 'len', t('Width', 'Genişlik'), (x) => x + ' px'], ['h', 4, 'len', t('Height', 'Yükseklik'), (x) => x + ' px']]);
    } else if (type === 'pixi' && fits(5)) {
      full(q);
      q += 4;
      const n = b[q]!;
      q = B.add(q, 1, 'hdr', t('Channels', 'Kanallar'), n);
      if (fits(n)) q = B.add(q, n, 'hdr', t('Bits per channel', 'Kanal başına bit'), Array.from(b.subarray(q, q + n)).join(', '));
    } else if (type === 'av1C' && fits(4)) {
      const [b0, b1, b2] = [b[q]!, b[q + 1]!, b[q + 2]!];
      q = B.add(q, 1, 'hdr', t('Marker and version', 'İşaret ve sürüm'), `${b0 >> 7}, ${b0 & 127}`);
      B.bits([
        { at: 7, name: 'marker', desc: t('Always 1.', 'Her zaman 1.') },
        { at: 0, w: 7, name: 'version', desc: t('Always 1.', 'Her zaman 1.') },
      ]);
      q = B.add(q, 1, 'hdr', t('Profile and level', 'Profil ve seviye'), `profile ${b1 >> 5} (${['Main', 'High', 'Professional'][b1 >> 5] ?? '?'}), level ${b1 & 31}`);
      B.bits([
        { at: 5, w: 3, name: 'seq_profile', desc: t('AV1 profile: which bit depths and chroma formats are allowed.', 'AV1 profili: izin verilen bit derinlikleri ve renk biçimleri.'), vals: { 0: 'Main', 1: 'High', 2: 'Professional' } },
        { at: 0, w: 5, name: 'seq_level_idx_0', desc: t('AV1 level of the first operating point.', 'İlk çalışma noktasının AV1 seviyesi.') },
      ]);
      q = B.add(q, 1, 'hdr', t('Tier, depth, chroma', 'Katman, derinlik, renk'), `tier ${b2 >> 7}, ${b2 & 0x40 ? (b2 & 0x20 ? 12 : 10) : 8} bit${b2 & 0x10 ? ', monochrome' : ''}, subsampling ${(b2 >> 3) & 1}${(b2 >> 2) & 1}`);
      B.bits([
        { at: 7, name: 'seq_tier_0', desc: t('High tier for the first operating point.', 'İlk çalışma noktası için yüksek katman.') },
        { at: 6, name: 'high_bitdepth', desc: t('10 bits per sample, or 12 with twelve_bit.', 'Örnek başına 10 bit; twelve_bit ile 12.') },
        { at: 5, name: 'twelve_bit', desc: t('12 bits per sample (Professional profile).', 'Örnek başına 12 bit (Professional profil).') },
        { at: 4, name: 'monochrome', desc: t('Luma only, no chroma planes.', 'Yalnızca parlaklık; renk düzlemi yok.') },
        { at: 3, name: 'chroma_subsampling_x', desc: t('Chroma is halved horizontally.', 'Renk yatayda yarıya iner.') },
        { at: 2, name: 'chroma_subsampling_y', desc: t('Chroma is halved vertically.', 'Renk dikeyde yarıya iner.') },
        { at: 0, w: 2, name: 'chroma_sample_position', vals: { 0: t('unknown', 'bilinmiyor'), 1: t('vertical', 'dikey'), 2: t('colocated', 'eş konumlu') } },
      ]);
      q = B.add(q, 1, 'hdr', t('Initial presentation delay', 'İlk sunum gecikmesi'), b[q]! & 0x10 ? (b[q]! & 15) + 1 : t('not present', 'yok'));
      // bits 7–5 are reserved
      B.bits([
        { at: 4, name: 'initial_presentation_delay_present' },
        { at: 0, w: 4, name: 'initial_presentation_delay_minus_one' },
      ]);
      if (q < z) q = B.add(q, z - q, 'dat', t('Config OBUs', 'Yapılandırma OBU’ları'), by(z - q), t('The AV1 sequence header OBU.', 'AV1 dizi başlığı OBU’su.'));
    } else if (type === 'ipma' && fits(8)) {
      const v = full(q);
      const fl = r.u32(q) & 1;
      q += 4;
      const n = r.u32(q);
      q = B.add(q, 4, 'len', t('Entry count', 'Kayıt sayısı'), n);
      for (let i = 0; i < Math.min(n, 1000) && fits(v ? 5 : 3); i++) {
        const start = q;
        const id = v ? r.u32(q) : r.u16(q);
        q += v ? 4 : 2;
        const c = b[q++]!;
        const props: string[] = [];
        for (let k = 0; k < c && fits(fl ? 2 : 1); k++) {
          const x = fl ? r.u16(q) : b[q]!;
          props.push(String(x & (fl ? 0x7fff : 0x7f)) + (x & (fl ? 0x8000 : 0x80) ? '!' : ''));
          q += fl ? 2 : 1;
        }
        B.add(start, q - start, 'hdr', t('Association', 'İlişki'), t(`item ${id} → ${props.join(', ')}`, `öğe ${id} → ${props.join(', ')}`), i ? '' : t('Item ID and its property indexes; ! marks an essential property a reader must understand.', 'Öğe kimliği ve özellik dizinleri; ! okuyucunun anlaması gereken zorunlu özelliği işaretler.'));
      }
    } else if (type === 'colr' && fits(4)) {
      const ct = r.str(q, 4);
      q = B.add(q, 4, 'sig', t('Colour type', 'Renk türü'), ct, t('nclx: coded colour primaries, transfer and matrix (CICP); prof or rICC: an ICC profile follows.', 'nclx: kodlanmış renk birincilleri, aktarım ve matris (CICP); prof ya da rICC: ardından bir ICC profili gelir.'));
      if (ct === 'nclx' && fits(7)) {
        s([
          ['cp', 2, 'hdr', t('Colour primaries', 'Renk birincilleri'), (x) => x + ({ 1: ' · BT.709/sRGB', 9: ' · BT.2020', 12: ' · Display P3' }[Number(x)] ?? '')],
          ['tc', 2, 'hdr', t('Transfer characteristics', 'Aktarım özellikleri'), (x) => x + ({ 1: ' · BT.709', 13: ' · sRGB', 16: ' · PQ', 18: ' · HLG' }[Number(x)] ?? '')],
          ['mc', 2, 'hdr', t('Matrix coefficients', 'Matris katsayıları'), (x) => x + ({ 0: ' · identity (RGB)', 1: ' · BT.709', 6: ' · BT.601', 9: ' · BT.2020' }[Number(x)] ?? '')],
        ]);
        q = B.add(q, 1, 'hdr', t('Full range', 'Tam aralık'), b[q]! >> 7 ? t('yes', 'evet') : t('no', 'hayır'));
      }
    } else if (type === 'irot' && fits(1)) {
      q = B.add(q, 1, 'hdr', t('Angle', 'Açı'), ((b[q]! & 3) * 90) + '°');
    } else if (CONTAINERS.has(type)) {
      walk(q, z, depth + 1, path);
      return;
    }
    finish(q, z, type);
  };

  const finish = (q: number, z: number, type: string) => {
    if (q >= z) return;
    const big = type === 'mdat';
    const free = type === 'free' || type === 'skip';
    B.add(q, z - q, 'dat', big ? t('Media data', 'Medya verisi') : free ? t('Free space', 'Boş alan') : t('Box data', 'Kutu verisi'), by(z - q), big ? D.mdat! : free ? D.free! : t('Body of this box; this site does not decode it field by field.', 'Bu kutunun gövdesi; bu site alan alan çözmüyor.'));
  };

  /** Table body: one field however many entries; a few entries are decoded for the value. */
  const table = (q: number, z: number, n: number, w: number, type = 'stsz') => {
    const L = Math.min(n * w, z - q);
    if (L <= 0) return q;
    const show: string[] = [];
    for (let i = 0; i < Math.min(n, 4) && (i + 1) * w <= L; i++) {
      const e = q + i * w;
      if (type === 'stts' || type === 'ctts') show.push(`${r.u32(e)}×${r.u32(e + 4)}`);
      // media_time is signed; -1 marks an empty edit
      else if (type === 'elst') show.push(`${w === 20 ? r.big(e) : r.u32(e)}@${w === 20 ? BigInt.asIntN(64, r.big(e + 8)) : r.u32(e + 4) | 0}`);
      else if (type === 'stsc') show.push(`${r.u32(e)}:${r.u32(e + 4)}`);
      else if (type === 'co64') show.push(hx(r.big(e)));
      else if (type === 'stco') show.push(hx(r.u32(e)));
      else show.push(String(r.u32(e)));
    }
    const short = n * w > z - q;
    B.add(q, L, 'dat', t('Entries', 'Kayıtlar'), n + (n === 1 ? t(' entry', ' kayıt') : t(' entries', ' kayıt')) + (show.length ? ' · ' + show.join(', ') + (n > show.length ? ' …' : '') : '') + (short ? t(' · TRUNCATED', ' · KESİK') : ''), D[type] ?? '');
    return q + L;
  };

  // shortcut: fragment boxes (moof/traf/trun) and mdat samples are shown as data blocks, not per sample; upgrade when fragmented MP4 samples are common
  /** Walks sibling boxes in [p, z). */
  const walk = (p: number, z: number, depth: number, parent: string) => {
    while (p + 8 <= z && boxes < MAX_BOXES && depth < MAX_DEPTH) {
      boxes++;
      let size = r.u32(p);
      const type = r.str(p + 4, 4);
      const cut = size > z - p ? t(' · TRUNCATED', ' · KESİK') : '';
      const path = parent ? parent + ' › ' + type : type;
      B.group(t(`${path} box`, `${path} kutusu`));
      B.add(p, 4, 'len', t('Box size', 'Kutu boyutu'), size === 1 ? t('1 · 64-bit size follows', '1 · 64 bit boyut izliyor') : size === 0 ? t('0 · to end of file', '0 · dosya sonuna kadar') : by(size) + cut, t('Size of the whole box, header included (big-endian).', 'Başlık dahil tüm kutunun boyutu (big-endian).'));
      if (cut) B.bad(p + size > b.length);
      B.add(p + 4, 4, 'hdr', t('Box type', 'Kutu türü'), type, D[type] ?? t('A box type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan kutu türü.'));
      let h = 8;
      if (size === 1) {
        if (p + 16 > z) {
          B.add(p + 8, z - p - 8, 'len', t('Large size', 'Büyük boyut'), t('TRUNCATED', 'KESİK'), t('64-bit box size, cut by the end of the file or parent box.', 'Dosyanın ya da üst kutunun sonunda kesilmiş 64 bit kutu boyutu.'));
          return;
        }
        const big = r.big(p + 8);
        size = big > BigInt(z - p) ? z - p + 1 : Number(big);
        B.add(p + 8, 8, 'len', t('Large size', 'Büyük boyut'), by(big) + (big > BigInt(z - p) ? t(' · TRUNCATED', ' · KESİK') : ''), t('64-bit box size, used when the box exceeds 4 GiB.', '64 bit kutu boyutu; kutu 4 GiB’ı aştığında kullanılır.'));
        h = 16;
      } else if (size === 0) size = z - p;
      if (size < h) {
        B.add(p + h, z - p - h, 'dat', t('Invalid box', 'Geçersiz kutu'), t('size smaller than its header', 'boyut başlığından küçük'), t('The size field cannot be right, so the rest of this level is not read.', 'Boyut alanı doğru olamaz; bu seviyenin geri kalanı okunmuyor.'));
        return;
      }
      const end = Math.min(p + size, z);
      if (type === 'uuid' && p + h + 16 <= end) {
        B.add(p + h, 16, 'hdr', t('Extended type', 'Genişletilmiş tür'), Array.from(b.subarray(p + h, p + h + 16), (x) => x.toString(16).padStart(2, '0')).join(''));
        h += 16;
      }
      body(type, p + h, end, depth, path);
      p = end;
    }
    if (p < z) {
      B.group(t(`${parent || 'file'} remainder`, `${parent || 'dosya'} kalan kısım`));
      B.add(p, z - p, 'dat', t('Not listed', 'Listelenmedi'), by(z - p), t('Bytes after the box limit, depth limit or a box too short to have a header.', 'Kutu sınırı, derinlik sınırı ya da başlığa yetmeyecek kadar kısa bir kutudan sonraki byte’lar.'));
    }
  };

  walk(0, b.length, 0, '');
  tour(b, B);
}

/** Top-level boxes before moov the read-order tour names one by one before it sums up the rest. */
const TOUR_RUN = 5;
/** Tracks the tour reads down to their first sample; the rest are summed up. */
const TOUR_TRAKS = 2;

// toLocaleString builds a formatter on every call, which costs more than the whole box walk
const EN = new Intl.NumberFormat('en');
const TR = new Intl.NumberFormat('tr');

/** A box header: `n` is the size it declares (the rest of its parent for size 0, -1 when the 64-bit size is cut off); `z` is where reading inside it must stop. */
interface Box {
  p: number;
  h: number;
  n: number;
  raw: number;
  type: string;
  z: number;
}

/** Records how a player walks the file: top-level boxes up to moov, each track’s tables down to its first sample, then the first fragment. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const num = (x: number) => t(EN.format(x), TR.format(x)).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))); return t(s, s.replace('.', ',')); };
  const secs = (du: number, ts: number) => `${num(du)} / ${num(ts)} ${Number((du / ts).toPrecision(4)) === du / ts ? '=' : '≈'} ${real(du / ts)} ${t('s', 'saniye')}`;
  /** `w` bytes (1, 4 or 8) at o as a number, or undefined when they do not all lie before z. */
  const get = (o: number, w: number, z: number) => (o + w > z ? undefined : w === 8 ? Number(r.big(o)) : w === 4 ? r.u32(o) : b[o]!);
  const box = (p: number, z: number): Box => {
    const raw = r.u32(p);
    const h = raw === 1 ? 16 : 8;
    const n = raw === 1 ? get(p + 8, 8, z) ?? -1 : raw === 0 ? z - p : raw;
    return { p, h, n, raw, type: r.str(p + 4, 4), z: n < h ? p : Math.min(p + n, z) };
  };
  /** Offset `o` into the body of x, past its 8- or 16-byte header. */
  const fld = (x: Box, o: number) => x.p + x.h + o;
  const list = (p: number, z: number) => {
    const out: Box[] = [];
    while (p + 8 <= z && out.length < MAX_BOXES) {
      const x = box(p, z);
      out.push(x);
      if (x.n < x.h) break;
      p += x.n;
    }
    return out;
  };
  const kids = (x?: Box) => (x ? list(x.p + x.h, x.z) : []);
  const find = (x: Box | undefined, type: string) => kids(x).find((k) => k.type === type);
  const label = (x: Box) => (/^[ -~]{4}$/.test(x.type) ? x.type : hx(r.u32(x.p + 4)));
  const plural = (n: number, en: string, ens = en + 's') => t(`${num(n)} ${n === 1 ? en : ens}`, num(n));
  /** Where the walk goes after a box: its offset plus its size. */
  const next = (x: Box) => {
    if (x.n < x.h) return x.n < 0
      ? t(`Its size field is 1, but the 64-bit size after the type is cut off by the end of the file at ${hx(len)}, and the walk cannot go on.`, `Boyut alanı 1, ama türden sonraki 64 bitlik boyut ${hx(len)} konumundaki dosya sonunda kesiliyor; okuma süremez.`)
      : t(`It claims ${size(t, x.n)}, less than its own ${x.h}-byte header: the size is wrong, and the walk cannot go on.`, `${size(t, x.n)} olduğunu söylüyor; bu, kendi ${x.h} byte’lık başlığından az: boyut yanlış, okuma süremez.`);
    const e = x.p + x.n;
    const sum = `${hx(x.p)} + ${num(x.n)} = ${hx(e)}`;
    const how = x.raw === 1 ? t('Its size field is 1, so the real size is the 64-bit number after the type. ', 'Boyut alanı 1; gerçek boyut türden sonraki 64 bitlik sayıdır. ')
      : x.raw === 0 ? t('Its size field is 0: the box runs to the end of the file. ', 'Boyut alanı 0: kutu dosyanın sonuna kadar sürer. ') : '';
    return how + (e > len
      ? t(`Next box: ${sum}, past the end of the file at ${hx(len)}: the file was cut short or the size is wrong.`, `Sonraki kutu: ${sum}; dosya ise ${hx(len)} konumunda bitiyor: ya dosya yarıda kesilmiş ya da boyut yanlış.`)
      : t(`Next box: ${sum}${e === len ? ', the end of the file' : ''}.`, `Sonraki kutu: ${sum}${e === len ? ', dosyanın sonu' : ''}.`));
  };
  const mdatAt = (o: number) => {
    const m = top.find((x) => x.type === 'mdat' && x.n >= x.h && o >= x.p + x.h && o < x.p + x.n);
    return m ? t(`, inside the mdat at ${hx(m.p)}`, `; ${hx(m.p)} konumundaki mdat kutusunun içinde`) : t(', outside every mdat box', '; hiçbir mdat kutusunun içinde değil');
  };

  const top = list(0, len);
  if (!top.length) {
    if (len) B.step(0, len, t(`The file is ${size(t, len)} long, too short for one 8-byte box header: there is nothing to read.`, `Dosya ${size(t, len)} uzunluğunda; 8 byte’lık tek bir kutu başlığına bile yetmiyor: okunacak bir şey yok.`));
    return;
  }
  const mi = top.findIndex((x) => x.type === 'moov' && x.n >= x.h);
  // a HEIF image (AVIF) keeps its items in meta and has no tracks: a player’s walk to moov does not describe it
  if (mi < 0 && top.some((x) => x.type === 'meta')) return;
  const moov = top[mi];
  const pre = mi < 0 ? top : top.slice(0, mi);
  const mdatBytes = pre.reduce((s, x) => s + (x.type === 'mdat' && x.n > 0 ? x.n : 0), 0);

  for (const [i, x] of pre.entries()) {
    if (i === TOUR_RUN && pre.length > TOUR_RUN + 1) {
      const k = pre.length - TOUR_RUN - 1;
      const to = pre.at(-1)!.p;
      B.step(x.p, to - x.p, t(`Skip ${plural(k, 'more box', 'more boxes')} the same way, up to ${hx(to)}.`, `Aynı şekilde ${num(k)} kutu daha atla; ${hx(to)} konumuna kadar.`));
    }
    if (i >= TOUR_RUN && i < pre.length - 1) continue;
    const at = t(`At ${hx(x.p)}: ${label(x)}, ${size(t, Math.max(x.n, 0))}.`, `${hx(x.p)} konumunda ${label(x)} kutusu, ${size(t, Math.max(x.n, 0))}.`);
    if (i === 0 && x.type === 'ftyp') {
      const q = fld(x, 0);
      const brands: string[] = [];
      for (let o = q + 8; o + 4 <= x.z && brands.length < MAX_BRANDS; o += 4) brands.push(r.str(o, 4).trimEnd());
      const major = get(q, 4, x.z) === undefined ? '' : r.str(q, 4).trimEnd();
      B.step(0, Math.max(x.z, 8), t(
        `Read the first box: a 4-byte big-endian size, then the type ftyp. Every box starts this way. ${major ? `Major brand ${major}${brands.length ? `, compatible with ${brands.join(', ')}` : x.p + x.n > len ? ', and the file ends before any compatible brand' : ', no compatible brands'}.` : 'It is too short to hold a major brand.'} `,
        `İlk kutuyu oku: 4 byte’lık big-endian boyut, ardından tür: ftyp. Her kutu böyle başlar. ${major ? `Ana marka ${major}${brands.length ? `; uyumlu markalar ${brands.join(', ')}` : x.p + x.n > len ? '; dosya, uyumlu markalardan önce bitiyor' : '; uyumlu marka yok'}.` : 'Ana markayı taşıyamayacak kadar kısa.'} `,
      ) + next(x));
    } else if (i === 0) {
      B.step(0, x.h, t(`The first box is ${label(x)}, not ftyp, so the file names no brands; a reader goes on box by box. Each box starts with a 4-byte big-endian size and a 4-byte type. `, `İlk kutu ftyp değil, ${label(x)}; dosya hiçbir marka bildirmiyor, okuyucu kutu kutu ilerler. Her kutu 4 byte’lık big-endian boyut ve 4 byte’lık türle başlar. `) + next(x));
    } else if (x.n < x.h) B.step(x.p, x.h, `${at} ${next(x)}`);
    else if (x.type === 'mdat') {
      B.step(x.p, x.h, at + t(' A player cannot use media before it has read moov, so it skips mdat by its size. ', ' Oynatıcı moov’u okumadan medyayı kullanamaz; mdat kutusunu boyutuna bakarak atlar. ') + next(x));
    } else if (x.type === 'moof') {
      B.step(x.p, x.h, at + t(' A movie fragment: its samples can only be played with the tracks a moov box sets up, so the walk goes on. ', ' Bir film parçası: örnekleri ancak bir moov kutusunun kurduğu izlerle oynatılabilir; okuma sürer. ') + next(x));
    } else B.step(x.p, x.h, at + t(' A player has no use for it before moov and skips it. ', ' Oynatıcının moov’dan önce buna ihtiyacı yok; atlar. ') + next(x));
  }

  if (!moov) {
    const last = top.at(-1)!;
    const frag = top.some((x) => x.type === 'moof');
    if (top.length >= MAX_BOXES) {
      B.step(last.p, last.h, t(`This tour stops after ${num(MAX_BOXES)} boxes without finding moov; a player goes on box by box looking for it.`, `Bu tur ${num(MAX_BOXES)} kutudan sonra moov kutusunu bulamadan durur; oynatıcı onu aramak için kutu kutu ilerler.`));
      return;
    }
    B.step(last.p, last.h, t('The walk ends without a moov box.', 'Okuma bir moov kutusu bulamadan biter.')
      + (frag
        ? t(' There are moof fragments, so this is a media segment: a player needs the initialization segment (ftyp and moov) from elsewhere to play it.', ' Dosyada moof parçaları var; bu bir medya bölümü: oynatıcı onu oynatmak için başlatma bölümünü (ftyp ve moov) başka bir yerden almalı.')
        : t(' Without moov a player has no tracks, timing or sample offsets, and cannot play the file.', ' moov olmadan oynatıcının izleri, zamanlaması ve örnek ofsetleri yoktur; dosyayı oynatamaz.')));
    if (!frag) return;
  }

  const trex = new Map<number, number>();
  if (moov) {
    const inner = kids(moov);
    const traks = inner.filter((x) => x.type === 'trak');
    const mvex = inner.find((x) => x.type === 'mvex');
    B.step(moov.p, moov.h, t(`At ${hx(moov.p)}: moov, ${size(t, moov.n)}. A player reads it before any media: it holds the tracks and their sample tables, here ${plural(traks.length, 'track')}${inner.length >= MAX_BOXES ? t(` in the first ${num(MAX_BOXES)} boxes this tour reads`, '') : ''}.`, `${hx(moov.p)} konumunda moov kutusu, ${size(t, moov.n)}. Oynatıcı onu medyadan önce okur: izleri ve örnek tablolarını taşır; burada ${inner.length >= MAX_BOXES ? `bu turun okuduğu ilk ${num(MAX_BOXES)} kutuda ` : ''}${num(traks.length)} iz var.`)
      + (moov.p + moov.n > len ? t(` It runs past the end of the file at ${hx(len)}: the file was cut short, and what lies past it is missing.`, ` Kutu ${hx(len)} konumundaki dosya sonunu aşıyor: dosya yarıda kesilmiş, ötesindeki kısım yok.`) : '')
      + (mdatBytes ? t(` moov comes after mdat here, so a player that gets the file in order from the start, as a plain download does, must get those ${size(t, mdatBytes)} of media before it can start. That is why a “faststart” pass moves moov to the front.`, ` Burada moov, mdat’tan sonra geliyor; dosyayı baştan sırayla alan bir oynatıcı, düz bir indirmede olduğu gibi, başlayabilmek için önce o ${size(t, mdatBytes)} medyayı almak zorunda. “faststart” işleminin moov’u başa taşımasının nedeni budur.`) : ''));

    const mvhd = inner.find((x) => x.type === 'mvhd');
    const q = mvhd ? fld(mvhd, 0) : 0;
    const w = mvhd && get(q, 1, mvhd.z) === 1 ? 8 : 4;
    const ts = mvhd && get(q + 4 + 2 * w, 4, mvhd.z);
    const du = mvhd && get(q + 8 + 2 * w, w, mvhd.z);
    const long = (du: number, ts: number, w: number) => du === (w === 8 ? 2 ** 64 : 0xffffffff)
      ? t('all ones, which means unknown', 'tüm bitleri 1; bu “bilinmiyor” demektir')
      : !du ? t(`0: moov does not give the length${mvex ? '; the fragments carry it' : ''}`, `0: moov uzunluğu vermiyor${mvex ? '; uzunluk film parçalarındadır' : ''}`)
      : !ts ? t(`${num(du)}, which a timescale of 0 cannot turn into seconds`, `${num(du)}; zaman ölçeği 0 olduğu için saniyeye çevrilemez`)
      : t(`${num(du)}, so ${secs(du, ts)}`, `${num(du)}; yani ${secs(du, ts)}`);
    if (mvhd && ts !== undefined && du !== undefined) B.step(mvhd.p, mvhd.z - mvhd.p, t(`mvhd: the movie timescale is ${num(ts)} units per second, and the duration is ${long(du, ts, w)}.`, `mvhd: film zaman ölçeği saniyede ${num(ts)} birim; süre ${long(du, ts, w)}.`));
    else B.step(mvhd?.p ?? moov.p, 8, t('moov has no complete mvhd: the movie timescale and duration are missing.', 'moov içinde eksiksiz bir mvhd yok: film zaman ölçeği ve süresi eksik.'));

    for (const [k, trak] of traks.slice(0, TOUR_TRAKS).entries()) {
      const nth = t(`Track ${k + 1} of ${num(traks.length)}`, `İz ${k + 1}/${num(traks.length)}`);
      const tkhd = find(trak, 'tkhd');
      const mdia = find(trak, 'mdia');
      const minf = find(mdia, 'minf');
      const stbl = find(minf, 'stbl');
      const tq = tkhd ? fld(tkhd, 0) : 0;
      const tw = tkhd && get(tq, 1, tkhd.z) === 1 ? 8 : 4;
      const id = tkhd && get(tq + 4 + 2 * tw, 4, tkhd.z);
      const wd = tkhd && get(tq + 64 + 3 * tw, 4, tkhd.z);
      const ht = tkhd && get(tq + 68 + 3 * tw, 4, tkhd.z);
      const dims = wd && ht ? t(`, ${fix16(wd)} × ${fix16(ht)} pixels`, `, boyut ${fix16(wd)} × ${fix16(ht)} piksel`) : '';
      if (id !== undefined) B.step(tkhd!.p, tkhd!.z - tkhd!.p, t(`${nth}, at ${hx(trak.p)}: tkhd gives track ID ${id}${dims}.`, `${nth}, ${hx(trak.p)} konumunda: tkhd kutusuna göre iz kimliği ${id}${dims}.`));
      else B.step(trak.p, 8, t(`${nth}, at ${hx(trak.p)}, has no complete tkhd.`, `${nth}, ${hx(trak.p)} konumunda; eksiksiz bir tkhd kutusu yok.`));

      const mdhd = find(mdia, 'mdhd');
      const mq = mdhd ? fld(mdhd, 0) : 0;
      const mw = mdhd && get(mq, 1, mdhd.z) === 1 ? 8 : 4;
      const mts = mdhd && get(mq + 4 + 2 * mw, 4, mdhd.z);
      const mdu = mdhd && get(mq + 8 + 2 * mw, mw, mdhd.z);
      if (mdhd && mts !== undefined && mdu !== undefined) B.step(mdhd.p, mdhd.z - mdhd.p, t(`mdhd: the track’s own timescale is ${num(mts)} units per second, and its duration is ${long(mdu, mts, mw)}.`, `mdhd: izin kendi zaman ölçeği saniyede ${num(mts)} birim; süresi ${long(mdu, mts, mw)}.`));
      const hdlr = find(mdia, 'hdlr');
      if (hdlr && fld(hdlr, 12) <= hdlr.z) {
        const ht = r.str(fld(hdlr, 8), 4);
        const kind = ht === 'vide' ? t(', a video track', '; yani bir video izi') : ht === 'soun' ? t(', a sound track', '; yani bir ses izi') : '';
        B.step(hdlr.p, hdlr.z - hdlr.p, t(`hdlr: handler type ${ht}${kind}.`, `hdlr: işleyici türü ${ht}${kind}.`));
      }
      if (!stbl) {
        B.step(trak.p, 8, trak.p + trak.n > len
          ? t(`The file ends at ${hx(len)}, inside this track and before its sample table: its samples cannot be found.`, `Dosya ${hx(len)} konumunda, bu izin içinde ve örnek tablosundan önce bitiyor: örnekleri bulunamaz.`)
          : t('This track has no mdia › minf › stbl path to a sample table: its samples cannot be found.', 'Bu izde örnek tablosuna giden mdia › minf › stbl yolu yok: örnekleri bulunamaz.'));
        continue;
      }
      const sk = kids(stbl);
      const stsd = sk.find((x) => x.type === 'stsd');
      if (stsd) {
        const n = get(fld(stsd, 4), 4, stsd.z);
        const e = n && get(fld(stsd, 8), 4, stsd.z) !== undefined && fld(stsd, 16) <= stsd.z ? box(fld(stsd, 8), stsd.z) : undefined;
        B.step(stsd.p, stsd.z - stsd.p, n === undefined ? t('stsd ends before its entry count: the codec is unknown.', 'stsd kutusu, kayıt sayısından önce bitiyor: codec bilinmiyor.')
          : e ? t(`stsd: ${plural(n!, 'sample description')}; the first entry is ${label(e)}, the four-character code of the codec.`, `stsd: ${num(n!)} örnek tanımı; ilk kayıt ${label(e)}, codec’in dört karakterli kodu.`)
          : t(`stsd: ${plural(n, 'sample description')}, and no first entry to read: the codec is unknown.`, `stsd: ${num(n)} örnek tanımı; okunacak ilk kayıt yok: codec bilinmiyor.`));
      }
      const stsc = sk.find((x) => x.type === 'stsc');
      const stsz = sk.find((x) => x.type === 'stsz');
      const stco = sk.find((x) => x.type === 'stco' || x.type === 'co64');
      const lack = [stsc ? '' : 'stsc', stsz ? '' : 'stsz', stco ? '' : 'stco / co64'].filter(Boolean);
      if (!stsc || !stsz || !stco) {
        B.step(stbl.p, 8, stbl.p + stbl.n > len
          ? t(`The file ends at ${hx(len)}, inside stbl and before its ${lack.join(', ')}: the first sample cannot be found.`, `Dosya ${hx(len)} konumunda, stbl içinde ve ${lack.join(', ')} kutularından önce bitiyor: ilk örnek bulunamaz.`)
          : t(`stbl has no ${lack.join(', ')}: the first sample cannot be found.`, `stbl içinde ${lack.join(', ')} yok: ilk örnek bulunamaz.`));
        continue;
      }
      const empty = mvex ? t(', as expected when the samples come in fragments', '. Örnekler film parçalarında geldiğinde beklenen budur') : '';
      const cn = get(fld(stsc, 4), 4, stsc.z);
      const fc = cn ? get(fld(stsc, 8), 4, stsc.z) : undefined;
      const spc = cn ? get(fld(stsc, 12), 4, stsc.z) : undefined;
      const mapped = fc === 1 && !!spc;
      B.step(stsc.p, stsc.z - stsc.p, cn === undefined ? t('stsc ends before its entry count.', 'stsc kutusu, kayıt sayısından önce bitiyor.')
        : !cn ? t(`stsc: no entries, so no sample is mapped to a chunk${empty}.`, `stsc: kayıt yok; hiçbir örnek bir parçaya eşlenmiyor${empty}.`)
        : fc === undefined || spc === undefined ? t(`stsc: ${plural(cn, 'entry', 'entries')}, but the table is cut off before the first one.`, `stsc: ${num(cn)} kayıt, ama tablo ilk kayıttan önce kesiliyor.`)
        : fc !== 1 ? t(`stsc: the first entry starts at chunk ${num(fc)}, not 1, so chunk 1 has no samples mapped: the table is wrong.`, `stsc: ilk kayıt 1. parçadan değil ${num(fc)}. parçadan başlıyor; 1. parçaya örnek eşlenmiyor: tablo yanlış.`)
        : t(`stsc: ${plural(cn, 'entry', 'entries')}; the first says chunk 1 holds ${plural(spc, 'sample')}${spc ? ', so the first sample opens chunk 1' : ''}.`, `stsc: ${num(cn)} kayıt; ilki 1. parçada ${num(spc)} örnek olduğunu söyler${spc ? '; yani ilk örnek 1. parçanın başındadır' : ''}.`));
      const ss = get(fld(stsz, 4), 4, stsz.z);
      const sn = get(fld(stsz, 8), 4, stsz.z);
      const s0 = ss ? ss : sn ? get(fld(stsz, 12), 4, stsz.z) : undefined;
      B.step(stsz.p, stsz.z - stsz.p, sn === undefined ? t('stsz ends before its sample count.', 'stsz kutusu, örnek sayısından önce bitiyor.')
        : !sn ? t(`stsz: 0 samples in this table${empty}.`, `stsz: bu tabloda 0 örnek${empty}.`)
        : ss ? t(`stsz: ${plural(sn, 'sample')}, every one ${size(t, ss)}.`, `stsz: ${num(sn)} örnek; her biri ${size(t, ss)}.`)
        : s0 === undefined ? t(`stsz: ${plural(sn, 'sample')}, but the table is cut off before the first size.`, `stsz: ${num(sn)} örnek, ama tablo ilk boyuttan önce kesiliyor.`)
        : t(`stsz: ${plural(sn, 'sample')}; the first is ${size(t, s0)}.`, `stsz: ${num(sn)} örnek; ilki ${size(t, s0)}.`));
      const ow = stco.type === 'co64' ? 8 : 4;
      const on = get(fld(stco, 4), 4, stco.z);
      const off = on ? get(fld(stco, 8), ow, stco.z) : undefined;
      const kind = ow === 8 ? t('64-bit chunk offset', '64 bitlik parça ofseti') : t('chunk offset', 'parça ofseti');
      B.step(stco.p, stco.z - stco.p, on === undefined ? t(`${stco.type} ends before its entry count.`, `${stco.type} kutusu, kayıt sayısından önce bitiyor.`)
        : !on ? t(`${stco.type}: no chunk offsets, so there is no chunk to jump to${empty}.`, `${stco.type}: parça ofseti yok; atlanacak bir parça da yok${empty}.`)
        : off === undefined ? t(`${stco.type}: ${plural(on, kind)}, but the table is cut off before the first one.`, `${stco.type}: ${num(on)} ${kind}, ama tablo ilk kayıttan önce kesiliyor.`)
        : t(`${stco.type}: ${plural(on, kind)}; chunk 1 starts at ${hx(off)}${off >= len ? `, past the end of the file at ${hx(len)}: the media is missing` : ''}.`, `${stco.type}: ${num(on)} ${kind}; 1. parça ${hx(off)} konumunda başlar${off >= len ? `; dosya ise ${hx(len)} konumunda bitiyor: medya eksik` : ''}.`));
      if (mapped && sn && s0 !== undefined && off !== undefined && off < len) B.step(off, s0, t(
        `Jump to ${hx(off)}: the first sample, ${size(t, s0)}${mdatAt(off)}.${off + s0 > len ? ` The file ends at ${hx(len)}, before the sample does.` : ''} Decoding starts here; the tables above place every later sample the same way.`,
        `${hx(off)} konumuna atla: ilk örnek, ${size(t, s0)}${mdatAt(off)}.${off + s0 > len ? ` Dosya, örnek bitmeden ${hx(len)} konumunda bitiyor.` : ''} Çözme buradan başlar; yukarıdaki tablolar sonraki her örneği de aynı şekilde yerleştirir.`,
      ));
    }
    if (traks.length > TOUR_TRAKS) {
      const p = traks[TOUR_TRAKS]!.p;
      const k = traks.length - TOUR_TRAKS;
      const z = traks.at(-1)!.z;
      B.step(p, z - p, t(`${plural(k, 'more track')} from ${hx(p)} to ${hx(z)}: a player reads each the same way, down to its first sample.`, `${hx(p)} ile ${hx(z)} arasında ${num(k)} iz daha var: oynatıcı her birini ilk örneğine kadar aynı şekilde okur.`));
    }
    if (mvex) {
      const tx = kids(mvex).filter((x) => x.type === 'trex');
      for (const x of tx) {
        const id = get(fld(x, 4), 4, x.z);
        const ds = get(fld(x, 16), 4, x.z);
        if (id !== undefined && ds !== undefined && !trex.has(id)) trex.set(id, ds);
      }
      const later = top.some((x) => x.type === 'moof' && x.p > moov.p);
      B.step(mvex.p, mvex.h, t(`mvex: the file is fragmented. Samples come in moof boxes after moov, and ${plural(tx.length, 'trex box', 'trex boxes')} set${tx.length === 1 ? 's' : ''} each track’s defaults.${later ? '' : ' But no moof box follows in this file.'}`, `mvex: dosya parçalı. Örnekler moov’dan sonraki moof kutularında, film parçaları hâlinde gelir; ${num(tx.length)} trex kutusu her izin varsayılanlarını belirler.${later ? '' : ' Ama bu dosyada ardından moof kutusu gelmiyor.'}`));
    }
  }

  const fi = top.findIndex((x) => x.type === 'moof' && x.n >= x.h && x.p > (moov?.p ?? -1));
  const moof = top[fi];
  if (!moof) return;
  const skipped = fi - mi - 1;
  B.step(moof.p, moof.h, (moov
    ? t(`Go on after moov${skipped ? `, past ${plural(skipped, 'box', 'boxes')}` : ''}: at ${hx(moof.p)}, moof, ${size(t, moof.n)}, the first fragment.`, `moov’dan sonra ilerle${skipped ? ` (${num(skipped)} kutuyu geçerek)` : ''}: ${hx(moof.p)} konumunda moof kutusu, ${size(t, moof.n)}; ilk film parçası.`)
    : t(`Given that initialization segment, read the first fragment: at ${hx(moof.p)}, moof, ${size(t, moof.n)}.`, `O başlatma bölümüyle ilk film parçasını oku: ${hx(moof.p)} konumunda moof kutusu, ${size(t, moof.n)}.`))
    + t(' It holds a traf per track, with a tfhd and a trun.', ' Her iz için tfhd ve trun içeren bir traf taşır.'));
  const traf = find(moof, 'traf');
  const tfhd = find(traf, 'tfhd');
  const trun = find(traf, 'trun');
  const ff = tfhd && get(fld(tfhd, 0), 4, tfhd.z);
  const id = tfhd && get(fld(tfhd, 4), 4, tfhd.z);
  if (!tfhd || !trun || ff === undefined || id === undefined) {
    B.step(moof.p, moof.h, t('The fragment has no complete traf with tfhd and trun: its samples cannot be found.', 'Film parçasında tfhd ve trun içeren eksiksiz bir traf yok: örnekleri bulunamaz.'));
  } else {
    const f = ff & 0xffffff;
    let o = fld(tfhd, 8);
    const bdo = f & 1 ? get(o, 8, tfhd.z) : undefined;
    o += (f & 1 ? 8 : 0) + (f & 2 ? 4 : 0) + (f & 8 ? 4 : 0);
    const dsz = f & 0x10 ? get(o, 4, tfhd.z) : undefined;
    const base = f & 1 ? bdo : moof.p;
    B.step(tfhd.p, tfhd.z - tfhd.p, t(`tfhd: track ID ${id}, flags ${hx(f)}. `, `tfhd: iz kimliği ${id}, bayraklar ${hx(f)}. `) + (f & 1
      ? bdo === undefined ? t('Flag 0x1 announces a base data offset, but it is cut off.', '0x1 bayrağı bir temel veri ofseti bildiriyor, ama ofset kesik.') : t(`Flag 0x1: sample offsets count from the base data offset ${hx(bdo)}.`, `0x1 bayrağı: örnek ofsetleri ${hx(bdo)} temel veri ofsetinden sayılır.`)
      : f & 0x20000 ? t(`Flag 0x20000 (default-base-is-moof): sample offsets count from the start of this moof, ${hx(moof.p)}.`, `0x20000 bayrağı (default-base-is-moof): örnek ofsetleri bu moof kutusunun başından, ${hx(moof.p)} konumundan sayılır.`)
      : t(`No base data offset: in the first track fragment, sample offsets count from the start of this moof, ${hx(moof.p)}.`, `Temel veri ofseti yok: ilk iz parçasında örnek ofsetleri bu moof kutusunun başından, ${hx(moof.p)} konumundan sayılır.`))
      + (dsz !== undefined ? t(` Default sample size: ${size(t, dsz)}.`, ` Varsayılan örnek boyutu: ${size(t, dsz)}.`) : ''));
    const rf = get(fld(trun, 0), 4, trun.z);
    const rn = get(fld(trun, 4), 4, trun.z);
    if (rf === undefined || rn === undefined) B.step(trun.p, 8, t('trun is cut off before its sample count.', 'trun, örnek sayısından önce kesiliyor.'));
    else {
      let e = fld(trun, 8);
      const raw = rf & 1 ? get(e, 4, trun.z) : 0;
      const dof = raw === undefined ? undefined : raw | 0;
      e += (rf & 1 ? 4 : 0) + (rf & 4 ? 4 : 0) + (rf & 0x100 ? 4 : 0);
      const own = rf & 0x200 ? get(e, 4, trun.z) : undefined;
      const tx = trex.get(id);
      const s0 = own ?? dsz ?? tx;
      const from = own !== undefined ? t('from trun', 'trun’dan') : dsz !== undefined ? t('the tfhd default', 'tfhd varsayılanı') : t('the trex default', 'trex varsayılanı');
      const at = base !== undefined && dof !== undefined ? base + dof : undefined;
      const sum = at === undefined ? '' : `${hx(base!)} ${dof! < 0 ? '−' : '+'} ${num(Math.abs(dof!))}`;
      const inside = at !== undefined && at >= 0 && at < len;
      B.step(trun.p, trun.z - trun.p, t(`trun: ${plural(rn, 'sample')}`, `trun: ${num(rn)} örnek`)
        + (rf & 1 ? dof === undefined ? t(', but its data offset is cut off.', ', ama veri ofseti kesik.') : t(`, data offset ${num(dof)} (flag 0x1).`, `, veri ofseti ${num(dof)} (0x1 bayrağı).`) : t('; no data offset, so the data starts at the base.', '; veri ofseti yok, yani veri temelden başlar.'))
        + (!rn ? t(' There is nothing to read in this run.', ' Bu dizide okunacak bir şey yok.')
          : (s0 === undefined ? t(' Neither trun, tfhd nor trex gives the size of the first sample.', ' İlk örneğin boyutunu ne trun, ne tfhd ne de trex veriyor.') : t(` The first sample is ${size(t, s0)} (${from}).`, ` İlk örnek ${size(t, s0)} (${from}).`))
            + (at !== undefined && !inside ? t(` ${sum} = ${at < 0 ? num(at) : hx(at)} lies outside the file, which ends at ${hx(len)}.`, ` ${sum} = ${at < 0 ? num(at) : hx(at)} dosyanın dışında kalıyor; dosya ${hx(len)} konumunda bitiyor.`) : '')));
      if (rn && inside) B.step(at!, s0 || 1, t(
        `Jump to ${sum} = ${hx(at!)}: the first sample of the fragment${s0 === undefined ? '' : `, ${size(t, s0)}`}${mdatAt(at!)}.${s0 !== undefined && at! + s0 > len ? ` The file ends at ${hx(len)}, before the sample does.` : ''}`,
        `${sum} = ${hx(at!)} konumuna atla: film parçasının ilk örneği${s0 === undefined ? '' : `, ${size(t, s0)}`}${mdatAt(at!)}.${s0 !== undefined && at! + s0 > len ? ` Dosya, örnek bitmeden ${hx(len)} konumunda bitiyor.` : ''}`,
      ));
    }
  }
  const rest = top.slice(fi + 1);
  if (rest.length) {
    const kinds = new Map<string, number>();
    for (const x of rest) kinds.set(label(x), (kinds.get(label(x)) ?? 0) + 1);
    const list = [...kinds].slice(0, 4).map(([k, n]) => `${num(n)} ${k}`).join(', ') + (kinds.size > 4 ? ', …' : '');
    const more = kinds.get('moof') ?? 0;
    const p = rest[0]!.p;
    const last = rest.at(-1)!;
    const z = Math.min(last.n < last.h ? last.p + last.h : last.p + last.n, len);
    B.step(p, z - p, t(`After this moof come ${plural(rest.length, 'box', 'boxes')} up to ${hx(z)}: ${list}. `, `Bu moof kutusundan sonra ${hx(z)} konumuna kadar ${num(rest.length)} kutu gelir: ${list}. `)
      + (more ? t(`A player reads each further moof the same way, with its own tfhd and trun.`, `Oynatıcı sonraki her moof kutusunu kendi tfhd ve trun kutularıyla aynı şekilde okur.`) : t('No further moof follows: the file holds one fragment.', 'Başka moof kutusu gelmiyor: dosyada tek film parçası var.'))
      + (last.n < last.h || last.p + last.n > len ? t(` The last box, at ${hx(last.p)}, does not end inside the file.`, ` ${hx(last.p)} konumundaki son kutu dosyanın içinde bitmiyor.`) : ''));
  }
}
