import { at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder, Kind } from '../core/model';
import { md5 } from './pe-traits';

const HDR = 128;
/** Tag table entries mapped; a damaged count cannot make millions of fields. */
const MAX_TAGS = 1_000;
/** Profiles larger than this are not hashed for the profile ID check. */
const MD5_MAX = 8 << 20;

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
  if (fits(84, 16) && /[^0]/.test(idHex)) {
    if (size > b.length || size < HDR || size > MD5_MAX) idVal = `${idHex} · ${t('not checked', 'denetlenmedi')}`;
    else {
      const c = b.slice(0, size);
      c.fill(0, 44, 48).fill(0, 64, 68).fill(0, 84, 100);
      let s = '';
      for (let i = 0; i < c.length; i += 8192) s += String.fromCharCode(...c.subarray(i, i + 8192));
      const got = md5(s).toUpperCase();
      idBad = got !== idHex;
      idVal = idBad ? `${idHex} · ${t(`does not match (computed ${got})`, `eşleşmiyor (hesaplanan ${got})`)}` : `${idHex} · ${t('valid', 'geçerli')}`;
    }
  }
  B.add(84, 16, 'chk', t('Profile ID', 'Profil kimliği'), idVal, t('MD5 of the whole profile with the flags, the rendering intent and this field set to zero; all zero when it was not computed (always in version 2).', 'Bayraklar, görüntü oluşturma amacı ve bu alan sıfırlanmış olarak tüm profilin MD5 özeti; hesaplanmadıysa tümü sıfır (sürüm 2’de her zaman).'));
  if (idBad) B.bad();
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

  for (const g of regions.sort((x, y) => x.o - y.o)) {
    if (g.o < p) continue;
    fill(p, g.o);
    const name = g.sigs.length > 1 ? `${g.sigs.join(', ')} · ${tagName(g.sigs[0]!)} ${t('(shared)', '(paylaşılan)')}` : `${g.sigs[0]} · ${tagName(g.sigs[0]!)}`;
    B.group(name);
    p = tagData(g.o, g.o + g.n);
  }
  fill(p, end);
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
    put(z - q, 'dat', t('Tag data', 'Etiket verisi'), by(z - q), t('The element’s body; this type is not decoded field by field.', 'Öğenin gövdesi; bu tür alan alan çözülmez.'));
    return z;
  }
}
