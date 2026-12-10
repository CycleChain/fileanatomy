import { by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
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
});

const CONTAINERS = new Set(['moov', 'trak', 'edts', 'mdia', 'minf', 'dinf', 'stbl', 'udta', 'mvex', 'moof', 'traf', 'mfra', 'ilst', 'sinf', 'schi']);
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
        s([...head, ['ts', 4, 'hdr', t('Timescale', 'Zaman ölçeği'), (x) => x + ' Hz', t('Time units per second for this track’s media.', 'Bu izin medyası için saniyedeki zaman birimi.')], ['du', w, 'hdr', t('Duration', 'Süre')], ['lg', 2, 'hdr', t('Language', 'Dil'), lang, t('ISO 639-2/T code packed as three 5-bit letters.', 'Üç adet 5 bitlik harfe paketlenmiş ISO 639-2/T kodu.')], ['pd', 2, 'hdr', t('Pre-defined', 'Önceden tanımlı')]]);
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
}
