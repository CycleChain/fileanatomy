import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size as bytesOf, type Builder, type Kind } from '../core/model';
import { md5 } from './pe-traits';

const HDR = 128;
/** Tag table entries mapped; a damaged count cannot make millions of fields. */
const MAX_TAGS = 1_000;
/** Profiles larger than this are not hashed for the profile ID check. */
const MD5_MAX = 8 << 20;
/** Tag data elements the tour follows one by one; the rest are summed up in one step. */
const TOUR_TAGS = 20;

const fx = (x: number) => (x / 65536).toFixed(4);

const CLASS: Record<string, [string, string]> = {
  scnr: ['input', 'giriş'],
  mntr: ['display', 'ekran'],
  prtr: ['output', 'çıkış'],
  link: ['device link', 'aygıt bağlantısı'],
  spac: ['colour space', 'renk uzayı'],
  abst: ['abstract', 'soyut'],
  nmcl: ['named colour', 'adlandırılmış renk'],
};
const INTENT: [string, string][] = [
  ['perceptual', 'algısal'],
  ['media-relative colorimetric', 'ortama göreli kolorimetrik'],
  ['saturation', 'doygunluk'],
  ['ICC-absolute colorimetric', 'ICC mutlak kolorimetrik'],
];
const PLATFORM: Record<string, string> = { APPL: 'Apple', MSFT: 'Microsoft', 'SGI ': 'Silicon Graphics', SUNW: 'Sun Microsystems' };
const TAGS: Record<string, [string, string]> = {
  desc: ['Profile description', 'Profil açıklaması'],
  cprt: ['Copyright', 'Telif hakkı'],
  wtpt: ['Media white point', 'Ortam beyaz noktası'],
  bkpt: ['Media black point', 'Ortam siyah noktası'],
  chad: ['Chromatic adaptation', 'Renksel uyarlama'],
  lumi: ['Luminance', 'Parlaklık'],
  tech: ['Technology', 'Teknoloji'],
  meas: ['Measurement', 'Ölçüm'],
  view: ['Viewing conditions', 'Görüntüleme koşulları'],
  vued: ['Viewing conditions description', 'Görüntüleme koşulları açıklaması'],
  dmnd: ['Device manufacturer description', 'Aygıt üreticisi açıklaması'],
  dmdd: ['Device model description', 'Aygıt modeli açıklaması'],
  chrm: ['Chromaticity', 'Kromatiklik'],
  cicp: ['Coding-independent code points', 'Kodlamadan bağımsız kod noktaları'],
  gamt: ['Gamut', 'Gam'],
  calt: ['Calibration date and time', 'Kalibrasyon tarihi ve saati'],
  targ: ['Characterization target', 'Karakterizasyon hedefi'],
  ciis: ['Colorimetric intent image state', 'Kolorimetrik amaç görüntü durumu'],
  rXYZ: ['Red colorant', 'Kırmızı renklendirici'],
  gXYZ: ['Green colorant', 'Yeşil renklendirici'],
  bXYZ: ['Blue colorant', 'Mavi renklendirici'],
  rTRC: ['Red tone curve', 'Kırmızı ton eğrisi'],
  gTRC: ['Green tone curve', 'Yeşil ton eğrisi'],
  bTRC: ['Blue tone curve', 'Mavi ton eğrisi'],
  kTRC: ['Grey tone curve', 'Gri ton eğrisi'],
  A2B0: ['Device to PCS, perceptual', 'Aygıttan PCS’ye, algısal'],
  A2B1: ['Device to PCS, colorimetric', 'Aygıttan PCS’ye, kolorimetrik'],
  A2B2: ['Device to PCS, saturation', 'Aygıttan PCS’ye, doygunluk'],
  B2A0: ['PCS to device, perceptual', 'PCS’den aygıta, algısal'],
  B2A1: ['PCS to device, colorimetric', 'PCS’den aygıta, kolorimetrik'],
  B2A2: ['PCS to device, saturation', 'PCS’den aygıta, doygunluk'],
  ncl2: ['Named colours', 'Adlandırılmış renkler'],
  clrt: ['Colorant table', 'Renklendirici tablosu'],
};
const TYPES: Record<string, string> = {
  'XYZ ': 'XYZType',
  curv: 'curveType',
  para: 'parametricCurveType',
  mluc: 'multiLocalizedUnicodeType',
  desc: 'textDescriptionType',
  text: 'textType',
  sf32: 's15Fixed16ArrayType',
  'sig ': 'signatureType',
  dtim: 'dateTimeType',
  'mAB ': 'lutAToBType',
  'mBA ': 'lutBToAType',
  mft1: 'lut8Type',
  mft2: 'lut16Type',
  meas: 'measurementType',
  view: 'viewingConditionsType',
  chrm: 'chromaticityType',
  cicp: 'cicpType',
  ncl2: 'namedColor2Type',
  clrt: 'colorantTableType',
};
/** Parameters of each parametric curve function type. */
const PARA: [number, string, string][] = [
  [1, 'Y = X^g', 'Y = X^g'],
  [3, 'CIE 122-1966', 'CIE 122-1966'],
  [4, 'IEC 61966-3', 'IEC 61966-3'],
  [5, 'sRGB-style: linear segment, then power', 'sRGB tarzı: doğrusal kesim, ardından üs'],
  [7, 'sRGB-style with offsets', 'kaymalı sRGB tarzı'],
];

/** 'acsp' at offset 36, a profile size that holds the header and a tag count, and a known major version. */
export function iccMatch(b: Uint8Array) {
  if (b.length < HDR + 4 || !at(b, 36, 'acsp')) return false;
  const size = reader(b, false).u32(0);
  return size >= HDR + 4 && b[8]! >= 1 && b[8]! <= 5;
}

export function icc(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const fits = (o: number, n: number) => o + n <= b.length;
  const u32 = (o: number) => (fits(o, 4) ? r.u32(o) : 0);
  const s32 = (o: number) => u32(o) | 0;
  const u16 = (o: number) => (fits(o, 2) ? r.u16(o) : 0);
  const printable = (s: string) => s.replace(/[^\x20-\x7e]/g, '.');
  const cc = (o: number) => (u32(o) === 0 ? t('none', 'yok') : printable(r.str(o, 4)));
  const xyz = (o: number) => `X ${fx(s32(o))}, Y ${fx(s32(o + 4))}, Z ${fx(s32(o + 8))}`;
  const tagName = (s: string) => (TAGS[s] ? t(...TAGS[s]) : t('private or unknown tag', 'özel ya da bilinmeyen etiket'));
  const typeName = (s: string) => (TYPES[s] ? `${s.trim()} (${TYPES[s]})` : printable(s.trim()) || '-');

  // header: every field is added with its full size; the builder clips the last one when the file is cut
  B.group(t('Header', 'Başlık'));
  const size = u32(0);
  const cls = r.str(12, 4);
  const intent = u32(64);
  const head: [number, Kind, string, () => string, string?][] = [
    [4, 'len', t('Profile size', 'Profil boyutu'), () => by(size), t('Total bytes of the profile, header included.', 'Başlık dahil profilin toplam byte sayısı.')],
    [4, 'hdr', t('Preferred CMM', 'Tercih edilen CMM'), () => cc(4), t('Signature of the colour management module the creator prefers; 0 when none.', 'Profili yazanın tercih ettiği renk yönetimi modülünün imzası; yoksa 0.')],
    [4, 'hdr', t('Version', 'Sürüm'), () => `${b[8]}.${b[9]! >> 4}.${b[9]! & 15}`, t('Byte 8 is the major version, the high and low halves of byte 9 the minor and bug-fix versions; bytes 10-11 are zero.', '8. byte ana sürüm, 9. byte’ın üst ve alt yarıları alt sürüm ve hata düzeltme sürümüdür; 10-11. byte’lar sıfırdır.')],
    [4, 'hdr', t('Device class', 'Aygıt sınıfı'), () => (CLASS[cls] ? `${cls} (${t(...CLASS[cls])})` : printable(cls)), t('What the profile describes: input (scnr), display (mntr), output (prtr), device link, colour space, abstract or named colour.', 'Profilin neyi tanımladığı: giriş (scnr), ekran (mntr), çıkış (prtr), aygıt bağlantısı, renk uzayı, soyut ya da adlandırılmış renk.')],
    [4, 'hdr', t('Colour space', 'Renk uzayı'), () => printable(r.str(16, 4).trim()), t('The data colour space on the device side, such as RGB, CMYK, GRAY or Lab.', 'Aygıt tarafındaki veri renk uzayı; örneğin RGB, CMYK, GRAY ya da Lab.')],
    [4, 'hdr', t('Profile connection space', 'Profil bağlantı uzayı'), () => printable(r.str(20, 4).trim()), t('The PCS every profile converts to and from: XYZ or Lab under a D50 illuminant.', 'Her profilin dönüştürdüğü ortak uzay (PCS): D50 aydınlatıcı altında XYZ ya da Lab.')],
    [12, 'hdr', t('Creation date', 'Oluşturma tarihi'), () => {
      const d = [0, 1, 2, 3, 4, 5].map((i) => String(u16(24 + i * 2)).padStart(2, '0'));
      return `${d[0]}-${d[1]}-${d[2]} ${d[3]}:${d[4]}:${d[5]}`;
    }, t('Year, month, day, hour, minute and second as six big-endian 16-bit values, in UTC.', 'Yıl, ay, gün, saat, dakika ve saniye: UTC olarak altı big-endian 16 bitlik değer.')],
    [4, 'sig', t('Profile signature', 'Profil imzası'), () => printable(r.str(36, 4)), t('Always "acsp" at offset 36; it is how a file is recognised as an ICC profile.', '36. ofsette her zaman "acsp"; bir dosyanın ICC profili olduğu buradan anlaşılır.')],
    [4, 'hdr', t('Primary platform', 'Birincil platform'), () => { const p = r.str(40, 4); return PLATFORM[p] ? `${p} (${PLATFORM[p]})` : cc(40); }, t('The platform the profile was made for: APPL, MSFT, SGI or SUNW; 0 when none.', 'Profilin hazırlandığı platform: APPL, MSFT, SGI ya da SUNW; yoksa 0.')],
    [4, 'hdr', t('Profile flags', 'Profil bayrakları'), () => hx(u32(44)), t('Bit 0: embedded in a file. Bit 1: cannot be used apart from the embedded colour data. Bits 16-31 belong to the CMM vendor.', 'Bit 0: bir dosyaya gömülü. Bit 1: gömülü renk verisinden ayrı kullanılamaz. 16-31. bitler CMM üreticisine aittir.')],
    [4, 'hdr', t('Device manufacturer', 'Aygıt üreticisi'), () => cc(48)],
    [4, 'hdr', t('Device model', 'Aygıt modeli'), () => cc(52)],
    [8, 'hdr', t('Device attributes', 'Aygıt öznitelikleri'), () => {
      const a = u32(60);
      return `${hx(a)}: ${[a & 1 ? t('transparency', 'saydam') : t('reflective', 'yansıtıcı'), a & 2 ? t('matte', 'mat') : t('glossy', 'parlak'), a & 4 ? t('negative', 'negatif') : t('positive', 'pozitif'), a & 8 ? t('black and white', 'siyah beyaz') : t('colour', 'renkli')].join(', ')}`;
    }, t('Media of the device: bits 0-3 of a 64-bit value; the high 32 bits belong to the vendor.', 'Aygıtın ortamı: 64 bitlik değerin 0-3. bitleri; üst 32 bit üreticiye aittir.')],
    [4, 'hdr', t('Rendering intent', 'Görüntü oluşturma amacı'), () => (INTENT[intent] ? `${intent} (${t(...INTENT[intent]!)})` : String(intent)), t('The intent used when this profile is combined with another: 0 perceptual, 1 media-relative colorimetric, 2 saturation, 3 ICC-absolute colorimetric.', 'Bu profil başka biriyle birleştirilirken kullanılan amaç: 0 algısal, 1 ortama göreli kolorimetrik, 2 doygunluk, 3 ICC mutlak kolorimetrik.')],
    [12, 'hdr', t('PCS illuminant', 'PCS aydınlatıcısı'), () => xyz(68), t('XYZ of the PCS white as three s15Fixed16 numbers; D50 is X 0.9642, Y 1.0000, Z 0.8249.', 'PCS beyazının XYZ değeri, üç s15Fixed16 sayı; D50 için X 0.9642, Y 1.0000, Z 0.8249.')],
    [4, 'hdr', t('Profile creator', 'Profili oluşturan'), () => cc(80)],
  ];
  let p = 0;
  const bitsAt: Record<number, Parameters<Builder['bits']>[0]> = {
    44: [
      { at: 0, name: t('Embedded', 'Gömülü'), desc: t('The profile is embedded in a file.', 'Profil bir dosyaya gömülüdür.') },
      { at: 1, name: t('Not independent', 'Bağımsız değil'), desc: t('The profile cannot be used apart from the embedded colour data.', 'Profil gömülü renk verisinden ayrı kullanılamaz.') },
    ],
    56: [
      { at: 0, name: t('Transparency', 'Saydamlık'), desc: t('Set: transparency media; clear: reflective.', 'Açık: saydam ortam; kapalı: yansıtıcı.') },
      { at: 1, name: t('Matte', 'Mat'), desc: t('Set: matte; clear: glossy.', 'Açık: mat; kapalı: parlak.') },
      { at: 2, name: t('Negative', 'Negatif'), desc: t('Set: negative media polarity; clear: positive.', 'Açık: negatif ortam kutbu; kapalı: pozitif.') },
      { at: 3, name: t('Black and white', 'Siyah beyaz'), desc: t('Set: black and white media; clear: colour.', 'Açık: siyah beyaz ortam; kapalı: renkli.') },
    ],
  };
  for (const [n, k, name, val, desc] of head) {
    if (p >= b.length) break;
    B.add(p, n, k, name, fits(p, n) ? val() : '', desc);
    if (bitsAt[p]) B.bits(bitsAt[p]!, false);
    p += n;
  }

  // profile ID: MD5 of the whole profile with the flags, rendering intent and ID itself set to zero
  const idHex = Array.from(b.subarray(84, 100), (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  let idVal = t('not computed (all zero)', 'hesaplanmamış (tümü sıfır)');
  let idBad = false;
  let got = '';
  if (fits(84, 16) && /[^0]/.test(idHex)) {
    if (size > b.length || size < HDR || size > MD5_MAX) idVal = `${idHex} · ${t('not checked', 'denetlenmedi')}`;
    else {
      const c = b.slice(0, size);
      c.fill(0, 44, 48).fill(0, 64, 68).fill(0, 84, 100);
      let s = '';
      for (let i = 0; i < c.length; i += 8192) s += String.fromCharCode(...c.subarray(i, i + 8192));
      got = md5(s).toUpperCase();
      idBad = got !== idHex;
      idVal = idBad ? `${idHex} · ${t(`does not match (computed ${got})`, `eşleşmiyor (hesaplanan ${got})`)}` : `${idHex} · ${t('valid', 'geçerli')}`;
    }
  }
  B.add(84, 16, 'chk', t('Profile ID', 'Profil kimliği'), idVal, t('MD5 of the whole profile with the flags, the rendering intent and this field set to zero; all zero when it was not computed (always in version 2).', 'Bayraklar, görüntü oluşturma amacı ve bu alan sıfırlanmış olarak tüm profilin MD5 özeti; hesaplanmadıysa tümü sıfır (sürüm 2’de her zaman).'));
  if (idBad) B.bad();
  tour();
  B.add(100, 28, 'hdr', t('Reserved', 'Ayrılmış'), t('28 zero bytes', '28 sıfır byte'), t('Reserved for future versions; must be zero.', 'Gelecek sürümlere ayrılmıştır; sıfır olmalıdır.'));
  if (b.length < HDR + 4) {
    if (b.length > HDR) B.add(HDR, 4, 'len', t('Tag count', 'Etiket sayısı'));
    return B.short(b.length);
  }

  // the profile ends at its declared size; bytes after it are appended data
  const end = size >= HDR + 4 && size <= b.length ? size : b.length;
  if (size > b.length) B.short(b.length);

  B.group(t('Tag table', 'Etiket tablosu'));
  const count = u32(HDR);
  B.add(HDR, 4, 'len', t('Tag count', 'Etiket sayısı'), count, t('Number of 12-byte entries that follow: signature, offset, size.', 'Ardından gelen 12 byte’lık girdi sayısı: imza, ofset, boyut.'));
  const n = Math.min(count, MAX_TAGS, Math.floor((end - HDR - 4) / 12) + 1);
  const tableEnd = Math.min(HDR + 4 + count * 12, end);
  const regions: { o: number; n: number; sigs: string[] }[] = [];
  for (let i = 0; i < n; i++) {
    const e = HDR + 4 + i * 12;
    if (e >= end) break;
    const sig = r.str(e, 4);
    const [o, len] = [u32(e + 4), u32(e + 8)];
    const shared = regions.find((x) => x.o === o && x.n === len);
    B.add(e, 4, 'hdr', t('Tag signature', 'Etiket imzası'), `${printable(sig)} (${tagName(sig)})`, t('Which tag this entry is; the tag’s data type is named by the first 4 bytes of its data.', 'Bu girdinin hangi etiket olduğu; verinin türünü, verisinin ilk 4 byte’ı adlandırır.'));
    B.add(e + 4, 4, 'len', t('Tag data offset', 'Etiket verisi ofseti'), hx(o) + (shared ? ' · ' + t(`shared with ${shared.sigs[0]}`, `${shared.sigs[0]} ile paylaşılıyor`) : ''), t('From the start of the profile; several tags may point at the same data.', 'Profilin başından; birden çok etiket aynı veriyi gösterebilir.'));
    // data must sit after the tag table, inside the profile, and overlap another tag only by sharing it exactly
    const clash = !shared && len > 0 && regions.some((x) => o < x.o + x.n && x.o < o + len);
    if (o + len > b.length) B.bad(true);
    else if ((o < tableEnd && len) || o + len > end || clash) B.bad();
    B.add(e + 8, 4, 'len', t('Tag data size', 'Etiket verisi boyutu'), by(len));
    if (shared) shared.sigs.push(printable(sig));
    else if (o >= tableEnd && o < end && len) regions.push({ o, n: Math.min(len, end - o), sigs: [printable(sig)] });
  }
  p = HDR + 4 + n * 12;
  if (n < count && p < tableEnd) {
    B.add(p, tableEnd - p, 'dat', t('More tag entries', 'Diğer etiket girdileri'), t(`${count - n} entries`, `${count - n} girdi`), t(`Only the first ${MAX_TAGS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_TAGS} girdi tek tek gösterilir.`));
    p = tableEnd;
  }
  if (count * 12 + HDR + 4 > end) B.short(end);

  const fill = (a: number, z: number) => {
    if (a >= z) return;
    const zero = b.subarray(a, z).every((x) => x === 0);
    if (zero && z - a < 4) B.add(a, z - a, 'dat', t('Padding', 'Dolgu'), by(z - a), t('Zero bytes that align the next tag data to 4 bytes.', 'Sonraki etiket verisini 4 byte’a hizalayan sıfır byte’lar.'));
    else B.add(a, z - a, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(z - a), t('Bytes inside the profile that no tag table entry points to.', 'Profilin içinde hiçbir etiket girdisinin göstermediği byte’lar.'));
  };

  // tags may overlap: each one runs up to the start of the next, and `far` is the furthest end so far, that of the tag `cover`
  let far = p;
  let cover = '';
  const rest = (z: number) => {
    const m = Math.min(far, z);
    if (m > p) {
      B.group(cover);
      p = B.add(p, m - p, 'dat', t('Tag data', 'Etiket verisi'), by(m - p), t('The rest of this tag’s data, after another tag that lies inside it.', 'Bu etiketin verisinin, içinde duran başka bir etiketten sonraki kalanı.'));
    }
    fill(p, z);
  };
  regions.sort((x, y) => x.o - y.o || x.n - y.n);
  for (const [i, g] of regions.entries()) {
    rest(g.o);
    const name = g.sigs.length > 1 ? `${g.sigs.join(', ')} · ${tagName(g.sigs[0]!)} ${t('(shared)', '(paylaşılan)')}` : `${g.sigs[0]} · ${tagName(g.sigs[0]!)}`;
    B.group(name);
    p = tagData(g.o, Math.min(g.o + g.n, regions[i + 1]?.o ?? end));
    if (g.o + g.n > far) [far, cover] = [g.o + g.n, name];
  }
  rest(end);
  if (end < b.length) {
    B.group(t('Appended data', 'Eklenmiş veri'));
    B.add(end, b.length - end, 'dat', t('Data after the profile', 'Profilden sonraki veri'), by(b.length - end), t('Bytes past the profile size in the header.', 'Başlıktaki profil boyutundan sonraki byte’lar.'));
    B.trailing();
  }

  /** Maps one tag's data element in [a, z) and returns z. */
  function tagData(a: number, z: number) {
    let q = a;
    const put = (len: number, k: Kind, name: string, val: unknown = '', desc = '') => {
      const m = Math.min(len, z - q);
      if (m > 0) q = B.add(q, m, k, name, val, desc);
    };
    const type = r.str(a, 4);
    put(4, 'hdr', t('Type signature', 'Tür imzası'), typeName(type), t('Names how the bytes after it are laid out.', 'Ardından gelen byte’ların nasıl dizildiğini adlandırır.'));
    put(4, 'hdr', t('Reserved', 'Ayrılmış'), hx(u32(a + 4)), t('Must be zero.', 'Sıfır olmalıdır.'));
    const body = q;
    const strAt = (o: number, len: number) => printable(r.str(o, Math.min(len, z - o)).replace(/\0[\s\S]*$/, ''));
    const utf16 = (o: number, len: number) => new TextDecoder('utf-16be').decode(b.subarray(o, Math.min(o + len, z))).replace(/\0+$/, '');
    switch (type) {
      case 'XYZ ':
        for (let i = 0; i < 64 && q < z; i++) put(12, 'dat', t('XYZ value', 'XYZ değeri'), xyz(q), t('Three s15Fixed16 numbers: a signed 16-bit integer part and a 16-bit fraction each.', 'Üç s15Fixed16 sayı: her biri işaretli 16 bitlik tam kısım ve 16 bitlik kesir.'));
        break;
      case 'curv': {
        const c = u32(q);
        put(4, 'len', t('Entry count', 'Girdi sayısı'), c, t('0: identity; 1: one gamma value; more: a table of evenly spaced 16-bit samples.', '0: birim eğri; 1: tek gama değeri; fazlası: eşit aralıklı 16 bitlik örnek tablosu.'));
        if (c === 1) put(2, 'dat', t('Gamma', 'Gama'), (u16(q) / 256).toFixed(2), t('u8Fixed8 number: the curve is Y = X^gamma.', 'u8Fixed8 sayı: eğri Y = X^gama.'));
        else if (c > 1) put(c * 2, 'dat', t('Curve points', 'Eğri noktaları'), t(`${c} × 16-bit`, `${c} × 16 bit`), t('Output values from 0 to 65535 for inputs spread evenly from 0 to 1.', '0 ile 1 arasına eşit dağılmış girdiler için 0-65535 arası çıktı değerleri.'));
        break;
      }
      case 'para': {
        const f = u16(q);
        const spec = PARA[f];
        put(2, 'hdr', t('Function type', 'Fonksiyon türü'), spec ? `${f} (${t(spec[1], spec[2])})` : String(f), t('0 to 4: how many of the parameters g, a, b, c, d, e, f follow and how they combine.', '0-4: g, a, b, c, d, e, f parametrelerinden kaçının geldiği ve nasıl birleştiği.'));
        put(2, 'hdr', t('Reserved', 'Ayrılmış'), hx(u16(q)));
        const k = Math.min(spec?.[0] ?? Math.floor((z - q) / 4), Math.floor((z - q) / 4));
        put(k * 4, 'dat', t('Parameters', 'Parametreler'), Array.from({ length: k }, (_, i) => `${'gabcdef'[i]} ${fx(s32(q + i * 4))}`).join(', '), t('s15Fixed16 numbers in the order g, a, b, c, d, e, f.', 'g, a, b, c, d, e, f sırasında s15Fixed16 sayılar.'));
        break;
      }
      case 'mluc': {
        const [nrec, rsize] = [u32(q), u32(q + 4)];
        put(4, 'len', t('Record count', 'Kayıt sayısı'), nrec, t('One record per language and country.', 'Her dil ve ülke için bir kayıt.'));
        put(4, 'len', t('Record size', 'Kayıt boyutu'), by(rsize), t('Always 12.', 'Her zaman 12.'));
        const texts: [number, number][] = [];
        for (let i = 0; i < Math.min(nrec, 100) && q < z && rsize >= 12; i++) {
          const [lang, len, off] = [r.str(q, 2), u32(q + 4), u32(q + 8)];
          put(rsize, 'hdr', t('Name record', 'Ad kaydı'), `${printable(lang)}-${printable(r.str(q + 2, 2))}, ${by(len)} ${t('at', 'konum')} ${hx(off)}`, t('ISO 639 language and ISO 3166 country code, then the length and offset of a UTF-16BE string from the start of the tag.', 'ISO 639 dil ve ISO 3166 ülke kodu, ardından etiketin başından UTF-16BE dizesinin uzunluğu ve ofseti.'));
          if (len) texts.push([a + off, len]);
        }
        for (const [o, len] of texts.sort((x, y) => x[0] - y[0])) {
          if (o < q || o >= z) continue;
          if (o > q) put(o - q, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(o - q));
          put(len, 'str', t('Text', 'Metin'), utf16(o, len), t('UTF-16 big-endian text, not zero-terminated.', 'Sıfırla bitmeyen UTF-16 big-endian metin.'));
        }
        break;
      }
      case 'desc': {
        const n1 = u32(q);
        put(4, 'len', t('ASCII length', 'ASCII uzunluğu'), by(n1), t('Bytes of the 7-bit ASCII description, its zero byte included.', 'Sıfır byte dahil 7 bit ASCII açıklamanın byte sayısı.'));
        put(n1, 'str', t('ASCII description', 'ASCII açıklama'), strAt(q, n1));
        put(4, 'hdr', t('Unicode language', 'Unicode dili'), hx(u32(q)));
        const n2 = u32(q);
        put(4, 'len', t('Unicode length', 'Unicode uzunluğu'), t(`${n2} characters`, `${n2} karakter`));
        put(n2 * 2, 'str', t('Unicode description', 'Unicode açıklama'), utf16(q, n2 * 2));
        put(2, 'hdr', t('ScriptCode code', 'ScriptCode kodu'), u16(q));
        put(1, 'len', t('ScriptCode length', 'ScriptCode uzunluğu'), q < z ? b[q] : 0);
        put(67, 'dat', t('ScriptCode description', 'ScriptCode açıklama'), t('67 bytes, Macintosh only', '67 byte, yalnızca Macintosh'), t('A fixed 67-byte field, mostly zeros.', 'Çoğunlukla sıfır olan sabit 67 byte’lık alan.'));
        break;
      }
      case 'text':
        put(z - q, 'str', t('Text', 'Metin'), strAt(q, z - q), t('7-bit ASCII ending in a zero byte.', 'Sıfır byte ile biten 7 bit ASCII.'));
        break;
      case 'sf32':
        put(z - q, 'dat', t('Values', 'Değerler'), Array.from({ length: Math.min(9, Math.floor((z - q) / 4)) }, (_, i) => fx(s32(q + i * 4))).join(' '), t('s15Fixed16 numbers; chad holds a 3 × 3 matrix row by row.', 's15Fixed16 sayılar; chad satır satır 3 × 3 matris tutar.'));
        break;
      case 'sig ':
        put(4, 'hdr', t('Signature value', 'İmza değeri'), printable(r.str(q, 4)));
        break;
      case 'dtim':
        put(12, 'hdr', t('Date and time', 'Tarih ve saat'), [0, 1, 2, 3, 4, 5].map((i) => String(u16(q + i * 2)).padStart(2, '0')).join(' '));
        break;
    }
    // more than 64 XYZ values are left as one field, and those are not spare bytes
    if (q > body && !(type === 'XYZ ' && z - q >= 12)) put(z - q, 'dat', t('Unused bytes', 'Kullanılmayan byte’lar'), by(z - q), t('Bytes after the last field of this type.', 'Bu türün son alanından sonraki byte’lar.'));
    else put(z - q, 'dat', t('Tag data', 'Etiket verisi'), by(z - q), t('The element’s body; this type is not decoded field by field.', 'Öğenin gövdesi; bu tür alan alan çözülmez.'));
    return z;
  }

  /** Records how a reader takes the profile in: the header field by field, the tag table, then each tag’s data. */
  function tour() {
    const len = b.length;
    const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
    const q4 = (o: number) => (u32(o) === 0 ? t('0 (none)', '0 (yok)') : `“${printable(r.str(o, 4))}”`);
    const sx = (v: number) => (v < 0 ? '-' + hx(-v) : hx(v));
    if (len < HDR + 4) return B.step(0, len, t(
      `The file is only ${bytesOf(t, len)}: an ICC profile needs its 128-byte header and the 4-byte tag count, so there is no tag table to read.`,
      `Dosya yalnızca ${bytesOf(t, len)}: bir ICC profili 128 byte’lık başlığını ve 4 byte’lık etiket sayısını gerektirir; okunacak etiket tablosu yok.`,
    ));
    const magic = printable(r.str(36, 4));
    if (magic !== 'acsp') return B.step(36, 4, t(`Check offset 0x24 first: it holds “${magic}”, not “acsp”, so this is not an ICC profile.`, `Önce 0x24 ofsetine bak: orada “acsp” değil “${magic}” var; bu bir ICC profili değil.`));
    B.step(36, 4, t('Check offset 0x24 first: it holds “acsp”, the signature every ICC profile carries there.', 'Önce 0x24 ofsetine bak: orada her ICC profilinin taşıdığı “acsp” imzası var.'));
    B.step(0, 4, t(`Read the profile size at 0x0: ${bytesOf(t, size)}`, `0x0 konumundaki profil boyutunu oku: ${bytesOf(t, size)}`) + (size === len
      ? t(', exactly the length of the file.', '; dosyanın uzunluğuyla tam olarak aynı.')
      : size < HDR + 4
        ? t(', too small to hold the 128-byte header and the tag count, so the rest is read up to the end of the file.', '; 128 byte’lık başlığı ve etiket sayısını tutamayacak kadar küçük, bu yüzden geri kalanı dosyanın sonuna dek okunur.')
        : size < len
          ? t(`; the file has ${num(len)}, so the ${bytesOf(t, len - size)} after ${hx(size)} are not part of the profile.`, `; dosya ${num(len)} byte, bu yüzden ${hx(size)} sonrasındaki ${bytesOf(t, len - size)} profile ait değil.`)
          : t(`, but the file has only ${num(len)}: the last ${bytesOf(t, size - len)} of the profile are missing.`, `, ama dosyada yalnızca ${num(len)} byte var: profilin son ${bytesOf(t, size - len)}’ı eksik.`)));
    B.step(4, 4, t(`Preferred CMM ${q4(4)}: only a preference; any colour management module may read the profile.`, `Tercih edilen CMM ${q4(4)}: yalnızca bir tercih; profili herhangi bir renk yönetimi modülü okuyabilir.`));
    const [v0, v1] = [b[8]!, b[9]!];
    const vb = Array.from(b.subarray(8, 12), (x) => x.toString(16).padStart(2, '0').toUpperCase()).join(' ');
    const ver = `${v0}.${v1 >> 4}.${v1 & 15}`;
    B.step(8, 4, t(
      `Read the version bytes ${vb}: major version ${v0}, and ${hx(v1)} splits into minor ${v1 >> 4} and bug-fix ${v1 & 15}, so version ${ver}.`,
      `Sürüm byte’larını oku: ${vb}. Ana sürüm ${v0}; ${hx(v1)} ise alt sürüm ${v1 >> 4} ve hata düzeltme ${v1 & 15} olarak ayrılır: sürüm ${ver}.`,
    ));
    const known = CLASS[cls];
    B.step(12, 4, known
      ? t(`Device class “${cls}”: ${/^[aeiou]/.test(known[0]) ? 'an' : 'a'} ${known[0]} profile.`, `Aygıt sınıfı “${cls}”: ${cls === 'abst' ? 'soyut profil' : known[1] + ' profili'}.`)
      : t(`Device class “${printable(cls)}”: not one of the seven classes the spec defines.`, `Aygıt sınıfı “${printable(cls)}”: belirtimin tanımladığı yedi sınıftan biri değil.`));
    const [cs, pcs] = [printable(r.str(16, 4).trim()), printable(r.str(20, 4).trim())];
    B.step(16, 8, t(`The data colour space at 0x10 is “${cs}”, the profile connection space at 0x14 “${pcs}”.`, `Veri renk uzayı 0x10 konumunda “${cs}”, profil bağlantı uzayı 0x14 konumunda “${pcs}”.`)
      + (cls !== 'link' && pcs !== 'XYZ' && pcs !== 'Lab' ? t(' “' + pcs + '” is neither XYZ nor Lab, the only connection spaces the spec allows.', ' “' + pcs + '” ne XYZ ne de Lab; belirtim yalnızca bu iki bağlantı uzayına izin verir.') : ''));
    const d = [0, 1, 2, 3, 4, 5].map((i) => u16(24 + i * 2));
    const two = (x: number) => String(x).padStart(2, '0');
    const when = `${d[0]}-${two(d[1]!)}-${two(d[2]!)} ${two(d[3]!)}:${two(d[4]!)}:${two(d[5]!)}`;
    const valid = d[1]! >= 1 && d[1]! <= 12 && d[2]! >= 1 && d[2]! <= 31 && d[3]! < 24 && d[4]! < 60 && d[5]! < 60;
    B.step(24, 12, valid
      ? t(`Creation date: six 16-bit values ${d.join(', ')}, so ${when} UTC.`, `Oluşturma tarihi: altı 16 bitlik değer ${d.join(', ')}; yani ${when} UTC.`)
      : t(`Creation date: six 16-bit values ${d.join(', ')}, which do not form a valid date and time.`, `Oluşturma tarihi: altı 16 bitlik değer ${d.join(', ')}; bunlar geçerli bir tarih ve saat oluşturmuyor.`));
    const plat = r.str(40, 4);
    B.step(40, 4, t('Primary platform ', 'Birincil platform ') + (PLATFORM[plat] ? `“${plat}” (${PLATFORM[plat]}).` : q4(40) + '.'));
    const f = u32(44);
    B.step(44, 4, t(
      `Flags ${hx(f)}: bit 0 is ${f & 1 ? 'set, so the profile is embedded in a file' : 'clear, so the profile is not embedded in a file'}; bit 1 is ${f & 2 ? 'set: it must not be used apart from the embedded colour data' : 'clear: it may be used on its own'}.`,
      `Bayraklar ${hx(f)}: bit 0 ${f & 1 ? 'açık, profil bir dosyaya gömülü' : 'kapalı, profil bir dosyaya gömülü değil'}; bit 1 ${f & 2 ? 'açık, gömülü renk verisinden ayrı kullanılamaz' : 'kapalı, tek başına kullanılabilir'}.`,
    ));
    B.step(48, 8, t(`Device manufacturer ${q4(48)}, model ${q4(52)}.`, `Aygıt üreticisi ${q4(48)}, modeli ${q4(52)}.`));
    const attr = u32(60);
    const attrs = [attr & 1 ? t('transparent', 'saydam') : t('reflective', 'yansıtıcı'), attr & 2 ? t('matte', 'mat') : t('glossy', 'parlak'), attr & 4 ? t('negative', 'negatif') : t('positive', 'pozitif'), attr & 8 ? t('black and white', 'siyah beyaz') : t('colour', 'renkli')].join(', ');
    B.step(56, 8, t(`Device attributes: the low 32 bits are ${hx(attr)}, so the media is ${attrs}.`, `Aygıt öznitelikleri: alt 32 bit ${hx(attr)}, yani ortam ${attrs}.`));
    B.step(64, 4, INTENT[intent]
      ? t(`Rendering intent ${intent}: ${INTENT[intent]![0]}.`, `Görüntü oluşturma amacı ${intent}: ${INTENT[intent]![1]}.`)
      : t(`Rendering intent ${num(intent)}: outside 0 to 3, the only values the spec defines.`, `Görüntü oluşturma amacı ${num(intent)}: belirtimin tanımladığı 0-3 aralığının dışında.`));
    const ill = [68, 72, 76].map((o, i) => `${'XYZ'[i]} = ${sx(s32(o))} ÷ 65536 = ${fx(s32(o))}`).join(', ');
    const d50 = [68, 72, 76].map((o) => fx(s32(o))).join() === '0.9642,1.0000,0.8249';
    B.step(68, 12, t(`PCS illuminant as three s15Fixed16 numbers: ${ill}. `, `PCS aydınlatıcısı, üç s15Fixed16 sayı: ${ill}. `) + (d50
      ? t('That is D50, as the spec requires.', 'Belirtimin istediği gibi D50.')
      : b[8] === 5 ? t('That is not the D50 white (0.9642, 1, 0.8249); an iccMAX profile may use another one.', 'Bu, D50 beyazı (0.9642, 1, 0.8249) değil; iccMAX profili başka bir beyaz kullanabilir.')
      : t('That does not round to the D50 white (0.9642, 1, 0.8249) the spec requires.', 'Yuvarlanınca belirtimin istediği D50 beyazını (0.9642, 1, 0.8249) vermiyor.')));
    B.step(80, 4, t(`Profile creator ${q4(80)}.`, `Profili oluşturan ${q4(80)}.`));
    B.step(84, 16, !/[^0]/.test(idHex)
      ? t('Profile ID: all 16 bytes are zero, so no MD5 was stored and there is nothing to check.', 'Profil kimliği: 16 byte’ın tümü sıfır; MD5 saklanmamış, denetlenecek bir şey yok.')
      : !got
        ? t(`Profile ID ${idHex}: not checked here, because ${size > len ? 'the profile is cut short' : size < HDR ? 'the profile size is too small' : 'the profile is over 8 MiB'}.`, `Profil kimliği ${idHex}: burada denetlenmedi, çünkü ${size > len ? 'profil yarıda kesilmiş' : size < HDR ? 'profil boyutu çok küçük' : 'profil 8 MiB’ı aşıyor'}.`)
        : t(`Profile ID ${idHex}: the MD5 of the ${bytesOf(t, size)} with the flags, the rendering intent and this field set to zero is `, `Profil kimliği ${idHex}: bayraklar, görüntü oluşturma amacı ve bu alan sıfırlanınca ${num(size)} byte’lık profilin MD5’i `)
          + (idBad ? t(`${got}, which differs: the bytes do not match the ID.`, `${got}; farklı: byte’lar kimlikle eşleşmiyor.`) : t('the same value, so the bytes are as written.', 'de bu değer; byte’lar yazıldığı gibi.')));

    const end = size >= HDR + 4 && size <= len ? size : len;
    const count = u32(HDR);
    const tEnd = HDR + 4 + count * 12;
    const fit = Math.floor((end - HDR - 4) / 12);
    B.step(HDR, 4, count === 0
      ? t('Read the tag count at 0x80: 0. The profile has no tags, so there is nothing to look up.', '0x80 konumundaki etiket sayısını oku: 0. Profilde etiket yok; aranacak bir şey yok.')
      : t(`Read the tag count at 0x80: ${num(count)}. The table takes ${num(count)} × 12 = ${num(count * 12)} bytes from 0x84, up to ${hx(tEnd)}.`, `0x80 konumundaki etiket sayısını oku: ${num(count)}. Tablo 0x84 konumundan başlayarak ${num(count)} × 12 = ${num(count * 12)} byte tutar, ${hx(tEnd)} konumuna dek.`)
        + (tEnd > end ? t(` That is past the profile end at ${hx(end)}: only ${num(fit)} whole ${fit === 1 ? 'entry fits' : 'entries fit'}.`, ` Bu, ${hx(end)} konumundaki profil sonunu aşıyor: yalnızca ${num(fit)} tam girdi sığıyor.`) : ''));
    const nE = Math.min(count, fit, MAX_TAGS);
    type Tag = { e: number; o: number; n: number; sigs: string[] };
    const tags: Tag[] = [];
    const seen = new Map<string, Tag>();
    const sigs: string[] = [];
    for (let i = 0; i < nE; i++) {
      const e = HDR + 4 + i * 12;
      const [sig, o, n] = [printable(r.str(e, 4)), u32(e + 4), u32(e + 8)];
      sigs.push(sig);
      const old = seen.get(`${o}:${n}`);
      if (old) old.sigs.push(sig);
      else {
        const g = { e, o, n, sigs: [sig] };
        seen.set(`${o}:${n}`, g);
        tags.push(g);
      }
    }
    const list = (xs: string[], k: number) => xs.slice(0, k).join(', ') + (xs.length > k ? t(` and ${xs.length - k} more`, ` ve ${xs.length - k} tane daha`) : '');
    if (nE) {
      const shared = tags.filter((g) => g.sigs.length > 1).slice(0, 3);
      B.step(HDR + 4, nE * 12, t(`Read the ${num(nE)} entries of 12 bytes, each a signature, an offset and a size: ${list(sigs, 12)}.`, `Her biri 12 byte olan ${num(nE)} girdiyi oku; her girdi bir imza, bir ofset ve bir boyut tutar: ${list(sigs, 12)}.`)
        + shared.map((g) => t(` ${g.sigs.join(', ')} share the data at ${hx(g.o)}.`, ` ${g.sigs.join(', ')} ${hx(g.o)} konumundaki veriyi paylaşıyor.`)).join('')
        + (nE < Math.min(count, fit) ? t(` Only the first ${num(MAX_TAGS)} are followed here.`, ` Burada yalnızca ilk ${num(MAX_TAGS)} girdi izlenir.`) : ''));
    }

    const follow = (g: Tag) => {
      const { o, n } = g;
      const who = g.sigs.length > 1 ? g.sigs.join(', ') : `${g.sigs[0]} (${tagName(g.sigs[0]!)})`;
      const head = t(`Follow ${who} to ${hx(o)}, ${bytesOf(t, n)}`, `${who} için ${hx(o)} konumuna git, ${bytesOf(t, n)}`);
      if (!n) return B.step(g.e + 4, 8, head + t(': an empty tag, with no data to read.', ': boş bir etiket; okunacak veri yok.'));
      if (o >= len) return B.step(g.e + 4, 8, head + t(`: that is past the end of the file at ${hx(len)}, so there is nothing to read.`, `: bu, ${hx(len)} konumundaki dosya sonunun ötesinde; okunacak bir şey yok.`));
      if (n < 8) return B.step(o, n, head + t(': too small for the 8-byte type signature and reserved field.', ': 8 byte’lık tür imzası ve ayrılmış alan için çok küçük.'));
      let note = '';
      const pe = tags.reduce((m, x) => (x.o < o && x.o + x.n > m ? x.o + x.n : m), tEnd);
      const pad = o % 4 === 0 && o > pe && o - pe < 4 && b.subarray(pe, o).every((x) => x === 0)
        ? t(`, past ${o - pe} zero bytes at ${hx(pe)} that pad the previous tag to a 4-byte boundary`, `; öncesinde ${hx(pe)} konumunda önceki etiketi 4 byte sınırına tamamlayan ${o - pe} sıfır byte var`)
        : '';
      if (o % 4) note += t(` The spec wants tag data on a 4-byte boundary; ${hx(o)} is not.`, ` Belirtim etiket verisinin 4 byte sınırında başlamasını ister; ${hx(o)} öyle değil.`);
      if (o + n <= HDR) note += t(' It lies inside the 128-byte header, which the spec does not allow.', ' 128 byte’lık başlığın içinde kalıyor; belirtim buna izin vermez.');
      else if (o < tEnd) note += t(' It overlaps the tag table, which the spec does not allow.', ' Etiket tablosuyla örtüşüyor; belirtim buna izin vermez.');
      if (o + n > len) note += t(` It runs past the end of the file at ${hx(len)}: only ${bytesOf(t, len - o)} are here.`, ` Dosyanın ${hx(len)} konumundaki sonunu aşıyor: yalnızca ${bytesOf(t, len - o)}’ı burada.`);
      else if (o + n > end) note += t(` It runs past the profile end at ${hx(end)}.`, ` ${hx(end)} konumundaki profil sonunu aşıyor.`);
      B.step(o, n, head + pad + '. ' + body(o, Math.min(o + n, len)) + note);
    };

    /** One sentence on what the tag’s type holds, from the bytes in [a, z) only. */
    function body(a: number, z: number) {
      const cut = t('Its data is cut before the type’s fields end.', 'Verisi türün alanları bitmeden kesilmiş.');
      if (a + 8 > z) return cut;
      const ty = r.str(a, 4);
      const ascii = (o: number, k: number) => {
        const s = r.str(o, Math.min(k, z - o, 80)).replace(/\0[\s\S]*$/, '');
        return printable(s) + (k > 80 && s.length === 80 ? '…' : '');
      };
      switch (ty) {
        case 'mluc': {
          if (a + 16 > z) return cut;
          const [nrec, rs] = [u32(a + 8), u32(a + 12)];
          let s = t(`Type “mluc”: ${num(nrec)} ${nrec === 1 ? 'record' : 'records'} of ${bytesOf(t, rs)}.`, `Tür “mluc”: ${num(nrec)} kayıt, her biri ${bytesOf(t, rs)}.`);
          if (!nrec || rs < 12) return s;
          if (a + 28 > z) return s + ' ' + cut;
          const lc = printable(r.str(a + 16, 2)) + printable(r.str(a + 18, 2));
          const [sl, so] = [u32(a + 20), u32(a + 24)];
          const tp = a + so;
          s += t(` The first, ${lc}, gives ${bytesOf(t, sl)} at ${hx(a)} + ${hx(so)} = ${hx(tp)}`, ` İlki, ${lc}, ${hx(a)} + ${hx(so)} = ${hx(tp)} konumunda ${bytesOf(t, sl)} gösteriyor`);
          if (!sl) return s + t(': an empty text.', ': boş bir metin.');
          if (tp + sl > z) return s + t(', outside this tag’s data.', '; bu, etiketin verisinin dışında.');
          const txt = new TextDecoder('utf-16be').decode(b.subarray(tp, tp + Math.min(sl, 160))).replace(/\0+$/, '').replace(/[\0-\x1f]/g, '.');
          return s + `: “${txt}${sl > 160 ? '…' : ''}”.`;
        }
        case 'desc': {
          if (a + 12 > z) return cut;
          const n1 = u32(a + 8);
          const s = t(`Type “desc” (textDescriptionType): the ASCII count at ${hx(a + 8)} is ${num(n1)}`, `Tür “desc” (textDescriptionType): ${hx(a + 8)} konumundaki ASCII sayısı ${num(n1)}`);
          if (a + 12 + n1 > z) return s + t(`, more than the ${bytesOf(t, z - a - 12)} left in the tag.`, `; etikette kalan ${bytesOf(t, z - a - 12)}’tan fazla.`);
          const u = a + 12 + n1;
          const s1 = s + t(`, so the text runs to ${hx(u)}: “${ascii(a + 12, n1)}”.`, `; metin ${hx(u)} konumuna dek sürer: “${ascii(a + 12, n1)}”.`);
          // after the ASCII text: Unicode language and count, the UTF-16 text, then 2 + 1 + 67 bytes of ScriptCode
          const n2 = u + 8 <= z ? u32(u + 4) : -1;
          const ue = u + 8 + n2 * 2 + 70;
          if (n2 < 0 || ue > z) return s1 + t(' The tag ends before the Unicode and ScriptCode parts the type requires.', ' Etiket, türün gerektirdiği Unicode ve ScriptCode kısımlarından önce bitiyor.');
          const uni = n2 ? t(`the Unicode part with ${num(n2)} characters`, `${num(n2)} karakterlik Unicode kısmı`) : t('an empty Unicode part', 'boş Unicode kısmı');
          return s1 + t(` Then come ${uni} and the 70-byte ScriptCode part, up to ${hx(ue)}.`, ` Ardından ${uni} ve 70 byte’lık ScriptCode kısmı gelir, ${hx(ue)} konumuna dek.`);
        }
        case 'text':
          return t(`Type “text”: “${ascii(a + 8, z - a - 8)}”.`, `Tür “text”: “${ascii(a + 8, z - a - 8)}”.`);
        case 'XYZ ': {
          const k = Math.floor((z - a - 8) / 12);
          if (!k) return cut;
          return t(`Type “XYZ”: ${xyz(a + 8)}${k > 1 ? ` and ${num(k - 1)} more values` : ''}.`, `Tür “XYZ”: ${xyz(a + 8)}${k > 1 ? ` ve ${num(k - 1)} değer daha` : ''}.`);
        }
        case 'curv': {
          if (a + 12 > z) return cut;
          const c = u32(a + 8);
          if (c === 0) return t('Type “curv” with 0 entries: the identity curve, output equals input.', 'Tür “curv”, 0 girdi: birim eğri, çıktı girdiye eşit.');
          if (c === 1) {
            if (a + 14 > z) return cut;
            const g = u16(a + 12);
            const v = (g / 256).toFixed(2);
            return t(`Type “curv” with 1 entry: the u8Fixed8 gamma ${hx(g)} ÷ 256 = ${v}, so Y = X^${v}.`, `Tür “curv”, 1 girdi: u8Fixed8 gama ${hx(g)} ÷ 256 = ${v}; yani Y = X^${v}.`);
          }
          if (a + 12 + c * 2 > z) return t(`Type “curv” with ${num(c)} entries: they need ${num(c * 2)} bytes, but only ${bytesOf(t, z - a - 12)} remain in the tag.`, `Tür “curv”, ${num(c)} girdi: ${num(c * 2)} byte gerekir, ama etikette yalnızca ${bytesOf(t, z - a - 12)} kalıyor.`);
          const [lo, hi] = [u16(a + 12), u16(a + 12 + (c - 1) * 2)];
          return t(`Type “curv” with ${num(c)} entries: 16-bit outputs for evenly spaced inputs, from ${lo} to ${hi} of 65535.`, `Tür “curv”, ${num(c)} girdi: eşit aralıklı girdiler için 16 bitlik çıktılar, 65535 üzerinden ${lo} ile ${hi} arası.`);
        }
        case 'para': {
          if (a + 12 > z) return cut;
          const fn = u16(a + 8);
          const spec = PARA[fn];
          if (!spec) return t(`Type “para” with function type ${fn}: the spec defines only 0 to 4.`, `Tür “para”, fonksiyon türü ${fn}: belirtim yalnızca 0-4 arasını tanımlar.`);
          const k = spec[0];
          if (a + 12 + k * 4 > z) return t(`Type “para”, function ${fn}: its ${k} parameters need ${k * 4} bytes, but only ${bytesOf(t, z - a - 12)} remain.`, `Tür “para”, fonksiyon ${fn}: ${k} parametresi ${k * 4} byte gerektirir, ama yalnızca ${bytesOf(t, z - a - 12)} kalıyor.`);
          const g = s32(a + 12);
          return t(`Type “para”, function ${fn} (${spec[1]}) with ${k} s15Fixed16 parameters; the gamma g = ${sx(g)} ÷ 65536 = ${fx(g)}.`, `Tür “para”, fonksiyon ${fn} (${spec[2]}), ${k} s15Fixed16 parametre; gama g = ${sx(g)} ÷ 65536 = ${fx(g)}.`);
        }
        case 'sf32': {
          const k = Math.floor((z - a - 8) / 4);
          const vals = Array.from({ length: Math.min(k, 9) }, (_, i) => fx(s32(a + 8 + i * 4))).join(' ') + (k > 9 ? ' …' : '');
          return t(`Type “sf32”: ${num(k)} s15Fixed16 numbers${k ? ': ' + vals : ''}.`, `Tür “sf32”: ${num(k)} s15Fixed16 sayı${k ? ': ' + vals : ''}.`);
        }
        case 'sig ':
          return a + 12 > z ? cut : t(`Type “sig”: “${printable(r.str(a + 8, 4))}”.`, `Tür “sig”: “${printable(r.str(a + 8, 4))}”.`);
      }
      const name = `“${printable(ty.trim()) || '-'}”${TYPES[ty] ? ` (${TYPES[ty]})` : ''}`;
      return t(`Type ${name}: its body is not decoded here.`, `Tür ${name}: gövdesi burada çözülmüyor.`);
    }

    const k = tags.length > TOUR_TAGS ? TOUR_TAGS - 2 : tags.length;
    tags.slice(0, k).forEach(follow);
    if (k < tags.length) {
      const skip = tags.slice(k, -1);
      const [e0, e1] = [skip[0]!.e, skip.at(-1)!.e];
      B.step(e0, e1 + 12 - e0, t(`The next ${num(skip.length)} tags, ${list(skip.flatMap((g) => g.sigs), 6)}, are found the same way: each entry’s offset and size lead to its data.`, `Sonraki ${num(skip.length)} etiket (${list(skip.flatMap((g) => g.sigs), 6)}) aynı biçimde bulunur: her girdinin ofseti ve boyutu verisini gösterir.`));
      follow(tags.at(-1)!);
    }
    const last = tags.reduce((m, x) => (x.o < end ? Math.max(m, x.o + x.n) : m), tEnd);
    if (last < end && end - last < 4 && end % 4 === 0 && b.subarray(last, end).every((x) => x === 0)) B.step(last, end - last, t(`The last ${bytesOf(t, end - last)} at ${hx(last)} are zero padding that brings the profile to a multiple of 4, ${hx(end)}.`, `${hx(last)} konumundaki son ${bytesOf(t, end - last)}, profili 4’ün katı olan ${hx(end)} uzunluğuna tamamlayan sıfır dolgu.`));
    if (size >= HDR + 4 && size < len) B.step(size, len - size, t(`The profile ends at ${hx(size)}, as its size says; the ${bytesOf(t, len - size)} after it are not part of it.`, `Profil, boyutunun söylediği gibi ${hx(size)} konumunda biter; ardındaki ${bytesOf(t, len - size)} ona ait değil.`));
  }
}
