import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_CHUNKS = 10_000;
const MAX_DEPTH = 2;

const chunkDesc = (t: T): Record<string, string> => ({
  'VP8 ': t('Lossy image: a VP8 key frame.', 'Kayıplı görüntü: bir VP8 anahtar karesi.'),
  VP8L: t('Lossless image (WebP lossless bitstream).', 'Kayıpsız görüntü (WebP lossless bit akışı).'),
  VP8X: t('Extended header: feature flags and canvas size.', 'Genişletilmiş başlık: özellik bayrakları ve tuval boyutu.'),
  ALPH: t('Alpha channel for a lossy image.', 'Kayıplı görüntü için alfa kanalı.'),
  ANIM: t('Animation parameters: background colour and loop count.', 'Animasyon ayarları: arka plan rengi ve döngü sayısı.'),
  ANMF: t('One animation frame: position, size, duration and its image chunks.', 'Bir animasyon karesi: konum, boyut, süre ve görüntü blokları.'),
  ICCP: t('Embedded ICC colour profile.', 'Gömülü ICC renk profili.'),
  EXIF: t('Exif metadata.', 'Exif meta verisi.'),
  'XMP ': t('XMP metadata (XML).', 'XMP meta verisi (XML).'),
});

export function webp(b: Uint8Array, B: Builder) {
  const { t } = B;
  const CH = chunkDesc(t);
  const r = reader(b, true);
  const u24 = (o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  B.group(t('RIFF header', 'RIFF başlığı'));
  B.add(0, 4, 'sig', t('Signature', 'İmza'), 'RIFF', t('Resource Interchange File Format container, little-endian.', 'Resource Interchange File Format kapsayıcısı, little-endian.'));
  if (b.length < 8) return;
  const riff = r.u32(4);
  B.add(4, 4, 'len', t('File size', 'Dosya boyutu'), by(riff) + (riff + 8 === b.length ? '' : t(' · differs from actual', ' · gerçek boyuttan farklı')), t('Bytes after this field: the file size minus 8.', 'Bu alandan sonraki byte sayısı: dosya boyutu eksi 8.'));
  B.add(8, 4, 'sig', t('Form type', 'Form türü'), r.str(8, 4), t('“WEBP” names the RIFF form.', '“WEBP”, RIFF formunu belirtir.'));
  const end = Math.min(b.length, 8 + riff);
  // the RIFF size covers the whole file, so a shorter file was cut
  if (8 + riff > b.length) B.short(b.length);
  let count = 0;

  const chunks = (p: number, z: number, depth: number, prefix: string) => {
    while (p + 8 <= z && count++ < MAX_CHUNKS) {
      const id = r.str(p, 4);
      const L = r.u32(p + 4);
      const d = p + 8;
      const dz = Math.min(d + L, z);
      B.group(prefix + t(`${id.trim()} chunk`, `${id.trim()} bloğu`));
      B.add(p, 4, 'hdr', t('Chunk ID', 'Blok kimliği'), id, CH[id] ?? t('A chunk type this site does not describe yet.', 'Bu sitede henüz açıklaması olmayan blok türü.'));
      B.add(p + 4, 4, 'len', t('Chunk size', 'Blok boyutu'), by(L), t('Size of the data, excluding this header and the pad byte.', 'Verinin boyutu; bu başlığı ve dolgu byte’ını kapsamaz.'));
      let q = d;
      if (id === 'VP8X' && d + 10 <= dz) {
        const f = b[d]!;
        const on = [[32, 'ICC'], [16, t('alpha', 'alfa')], [8, 'Exif'], [4, 'XMP'], [2, t('animation', 'animasyon')]].filter(([m]) => f & (m as number)).map(([, s]) => s);
        B.add(d, 1, 'hdr', t('Feature flags', 'Özellik bayrakları'), hx(f) + (on.length ? ' · ' + on.join(', ') : ''), t('Bits: ICC profile, alpha, Exif, XMP, animation.', 'Bitler: ICC profili, alfa, Exif, XMP, animasyon.'));
        // bits 7, 6 and 0 are reserved and left unnamed
        B.bits([
          { at: 5, name: t('ICC profile', 'ICC profili'), desc: t('An ICCP chunk holds a colour profile.', 'Bir ICCP bloğu renk profili taşır.') },
          { at: 4, name: t('Alpha', 'Alfa'), desc: t('The image has transparency.', 'Görüntüde saydamlık var.') },
          { at: 3, name: 'Exif', desc: t('An EXIF chunk holds Exif metadata.', 'Bir EXIF bloğu Exif meta verisi taşır.') },
          { at: 2, name: 'XMP', desc: t('An XMP chunk holds XMP metadata.', 'Bir XMP bloğu XMP meta verisi taşır.') },
          { at: 1, name: t('Animation', 'Animasyon'), desc: t('ANIM and ANMF chunks make an animation.', 'ANIM ve ANMF blokları animasyonu oluşturur.') },
        ]);
        B.add(d + 1, 3, 'hdr', t('Reserved', 'Ayrılmış'), hx(u24(d + 1)), t('Must be 0.', '0 olmalı.'));
        B.add(d + 4, 3, 'hdr', t('Canvas width', 'Tuval genişliği'), u24(d + 4) + 1 + ' px', t('Stored as width − 1.', 'Genişlik − 1 olarak saklanır.'));
        q = B.add(d + 7, 3, 'hdr', t('Canvas height', 'Tuval yüksekliği'), u24(d + 7) + 1 + ' px', t('Stored as height − 1.', 'Yükseklik − 1 olarak saklanır.'));
      } else if (id === 'ANIM' && d + 6 <= dz) {
        const c = r.u32(d);
        B.add(d, 4, 'hdr', t('Background colour', 'Arka plan rengi'), hx(c), t('Byte order blue, green, red, alpha.', 'Byte sırası mavi, yeşil, kırmızı, alfa.'));
        const loops = r.u16(d + 4);
        q = B.add(d + 4, 2, 'hdr', t('Loop count', 'Döngü sayısı'), loops ? String(loops) : t('0 · infinite', '0 · sonsuz'));
      } else if (id === 'ANMF' && d + 16 <= dz) {
        B.add(d, 3, 'hdr', t('Frame X', 'Kare X'), u24(d) * 2 + ' px', t('Stored divided by 2.', '2’ye bölünmüş olarak saklanır.'));
        B.add(d + 3, 3, 'hdr', t('Frame Y', 'Kare Y'), u24(d + 3) * 2 + ' px', t('Stored divided by 2.', '2’ye bölünmüş olarak saklanır.'));
        B.add(d + 6, 3, 'hdr', t('Frame width', 'Kare genişliği'), u24(d + 6) + 1 + ' px');
        B.add(d + 9, 3, 'hdr', t('Frame height', 'Kare yüksekliği'), u24(d + 9) + 1 + ' px');
        B.add(d + 12, 3, 'hdr', t('Duration', 'Süre'), u24(d + 12) + ' ms');
        const f = b[d + 15]!;
        q = B.add(d + 15, 1, 'hdr', t('Frame flags', 'Kare bayrakları'), hx(f) + ' · ' + (f & 2 ? t('no blend', 'karıştırma yok') : t('alpha blend', 'alfa karıştırma')) + ', ' + (f & 1 ? t('dispose to background', 'arka plana temizle') : t('keep', 'koru')));
        if (depth < MAX_DEPTH) {
          chunks(q, dz, depth + 1, prefix + t('Frame · ', 'Kare · '));
          q = dz;
        }
      } else if (id === 'VP8 ' && d + 10 <= dz) {
        const tag = u24(d);
        const key = !(tag & 1);
        B.add(d, 3, 'hdr', t('Frame tag', 'Kare etiketi'), hx(tag) + ' · ' + (key ? t('key frame', 'anahtar kare') : t('inter frame', 'ara kare')) + t(', version ', ', sürüm ') + ((tag >> 1) & 7) + t(', partition ', ', bölüm ') + by(tag >>> 5), t('Bit 0 frame type, bits 1–3 version, bit 4 show frame, bits 5–23 first partition size.', 'Bit 0 kare türü, bit 1–3 sürüm, bit 4 göster, bit 5–23 ilk bölüm boyutu.'));
        q = d + 3;
        if (key) {
          const ok = b[d + 3] === 0x9d && b[d + 4] === 0x01 && b[d + 5] === 0x2a;
          B.add(d + 3, 3, 'sig', t('Start code', 'Başlangıç kodu'), '9D 01 2A' + (ok ? '' : t(' · MISMATCH', ' · UYUŞMUYOR')), t('Fixed bytes that open every VP8 key frame.', 'Her VP8 anahtar karesini açan sabit byte’lar.'));
          if (!ok) B.bad();
          const w = r.u16(d + 6);
          const h = r.u16(d + 8);
          B.add(d + 6, 2, 'hdr', t('Width', 'Genişlik'), (w & 0x3fff) + ' px' + (w >> 14 ? t(' · scale ', ' · ölçek ') + (w >> 14) : ''), t('Low 14 bits width, top 2 bits upscaling.', 'Alt 14 bit genişlik, üst 2 bit büyütme.'));
          q = B.add(d + 8, 2, 'hdr', t('Height', 'Yükseklik'), (h & 0x3fff) + ' px' + (h >> 14 ? t(' · scale ', ' · ölçek ') + (h >> 14) : ''), t('Low 14 bits height, top 2 bits upscaling.', 'Alt 14 bit yükseklik, üst 2 bit büyütme.'));
        }
        // shortcut: VP8 partitions and VP8L transforms stay one field each, split them when a bit-level view is wanted
        if (q < dz) q = B.add(q, dz - q, 'dat', t('VP8 data', 'VP8 verisi'), by(dz - q), t('Boolean-coded partitions: modes, DCT coefficients.', 'Boolean kodlu bölümler: kipler, DCT katsayıları.'));
      } else if (id === 'VP8L' && d + 5 <= dz) {
        const s = b[d]!;
        B.add(d, 1, 'sig', t('Signature', 'İmza'), hx(s) + (s === 0x2f ? '' : t(' · MISMATCH', ' · UYUŞMUYOR')), t('Always 0x2F.', 'Her zaman 0x2F.'));
        if (s !== 0x2f) B.bad();
        const v = r.u32(d + 1);
        q = B.add(d + 1, 4, 'hdr', t('Image info', 'Görüntü bilgisi'), `${(v & 0x3fff) + 1}×${((v >>> 14) & 0x3fff) + 1} px` + ((v >>> 28) & 1 ? t(' · alpha', ' · alfa') : '') + t(' · version ', ' · sürüm ') + (v >>> 29), t('14 bits width − 1, 14 bits height − 1, 1 bit alpha used, 3 bits version.', '14 bit genişlik − 1, 14 bit yükseklik − 1, 1 bit alfa, 3 bit sürüm.'));
        if (q < dz) q = B.add(q, dz - q, 'dat', t('VP8L data', 'VP8L verisi'), by(dz - q), t('Entropy-coded transforms, colour cache and pixels.', 'Entropi kodlu dönüşümler, renk önbelleği ve pikseller.'));
      } else if (id === 'ALPH' && d + 1 <= dz) {
        const f = b[d]!;
        B.add(d, 1, 'hdr', t('Alpha header', 'Alfa başlığı'), hx(f) + t(' · compression ', ' · sıkıştırma ') + [t('none', 'yok'), t('lossless', 'kayıpsız'), t('invalid', 'geçersiz'), t('invalid', 'geçersiz')][f & 3] + t(', filter ', ', filtre ') + [t('none', 'yok'), t('horizontal', 'yatay'), t('vertical', 'dikey'), t('gradient', 'gradyan')][(f >> 2) & 3] + t(', preprocessing ', ', ön işleme ') + ((f >> 4) & 3), t('Bits 0–1 compression, 2–3 filter, 4–5 preprocessing, 6–7 reserved.', 'Bit 0–1 sıkıştırma, 2–3 filtre, 4–5 ön işleme, 6–7 ayrılmış.'));
        q = d + 1;
        if (q < dz) q = B.add(q, dz - q, 'dat', t('Alpha data', 'Alfa verisi'), by(dz - q));
      } else if (id === 'XMP ' && L) {
        q = B.add(d, dz - d, 'str', t('XMP packet', 'XMP paketi'), r.utf(d, Math.min(dz - d, 160)), CH[id]);
      }
      if (q < dz) B.add(q, dz - q, 'dat', t('Data', 'Veri'), by(dz - q), CH[id] ?? '');
      if (L % 2 && d + L < z) B.add(d + L, 1, 'hdr', t('Pad byte', 'Dolgu byte’ı'), hx(b[d + L]!), t('Chunks are padded to an even size.', 'Bloklar çift boyuta doldurulur.'));
      p = d + L + (L % 2);
    }
  };
  chunks(12, end, 0, '');
  if (end < b.length) {
    B.group(t('Trailing data', 'Artık veri'));
    B.add(end, b.length - end, 'dat', t('After RIFF', 'RIFF sonrası'), by(b.length - end), t('Bytes past the size the RIFF header declares; ignored by readers.', 'RIFF başlığının bildirdiği boyutun ötesindeki byte’lar; okuyucular yok sayar.'));
    B.trailing?.();
  }
}
