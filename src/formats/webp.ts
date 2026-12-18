import { H2, at, by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size, type Builder } from '../core/model';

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
  tour(b, B);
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

/** Steps the tour spends chunk by chunk before it sums up the rest and goes to the last chunk. */
const TOUR_BUDGET = 28;

interface Chunk { id: string; p: number; L: number }

/** Records how a reader walks the file: the RIFF header, VP8X, then the chunks in the order the spec fixes. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const r = reader(b, true);
  const u24 = (o: number) => b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16);
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  const are = (n: number) => (n === 1 ? 'is' : 'are');
  let used = 0;
  const step = (o: number, n: number, say: string) => {
    used++;
    B.step(o, n, say);
  };

  if (len < 12) return step(0, len, t(
    `A WebP file opens with 12 bytes: “RIFF”, a 4-byte size and “WEBP”. This file has only ${size(t, len)}, so there is nothing more to read.`,
    `Bir WebP dosyası 12 byte ile açılır: “RIFF”, 4 byte’lık boyut ve “WEBP”. Bu dosya yalnızca ${size(t, len)}; okunacak başka bir şey yok.`,
  ));
  const ok = at(b, 0, 'RIFF') && at(b, 8, 'WEBP');
  step(0, 12, ok
    ? t('Check the first 12 bytes: “RIFF”, a 4-byte size, then “WEBP”. Chunks follow, each a 4-byte ID, a 4-byte little-endian size and the data, plus a pad byte when the size is odd.',
      'İlk 12 byte’ı denetle: “RIFF”, 4 byte’lık boyut, ardından “WEBP”. Sonra bloklar gelir; her biri 4 byte’lık kimlik, 4 byte’lık little-endian boyut ve veriden oluşur, boyut tekse sona bir dolgu byte’ı eklenir.')
    : t(`The first 12 bytes should be “RIFF”, a size and “WEBP”, but they are ${hex(0, 4)} … ${hex(8, 4)}: this is not a WebP file, and a reader stops.`,
      `İlk 12 byte “RIFF”, boyut ve “WEBP” olmalıydı, ama ${hex(0, 4)} … ${hex(8, 4)} okunuyor: bu bir WebP dosyası değil; okuyucu durur.`));
  if (!ok) return;
  const riff = r.u32(4);
  const off = riff + 8 - len;
  step(4, 4, !off
    ? t(`The RIFF size counts everything after itself: ${num(riff)} + 8 = ${num(len)} bytes, exactly the length of the file.`, `RIFF boyutu kendinden sonraki her şeyi sayar: ${num(riff)} + 8 = ${num(len)} byte, dosyanın tam uzunluğu.`)
    : t(`The RIFF size should be the file length minus 8, ${num(len - 8)}, but it is ${num(riff)}. ` + (off > 0 ? `The file is ${size(t, off)} shorter than the header says: it was cut short or the size is wrong.` : `The last ${size(t, -off)} of the file ${off === -1 ? 'lies' : 'lie'} outside the RIFF chunk, and a reader ignores them.`),
      `RIFF boyutu dosya uzunluğunun 8 eksiği, yani ${num(len - 8)} olmalıydı, ama değeri ${num(riff)}. ` + (off > 0 ? `Dosya, başlığın söylediğinden ${size(t, off)} kısa: ya yarıda kesilmiş ya da boyut yanlış.` : `Dosyanın sonundaki ${size(t, -off)} RIFF bloğunun dışında kalıyor; okuyucu onları yok sayar.`)));

  const end = Math.min(len, 8 + riff);
  const list = (p: number, z: number, max: number) => {
    const out: Chunk[] = [];
    while (p + 8 <= z && out.length < max) {
      const L = r.u32(p + 4);
      out.push({ id: r.str(p, 4), p, L });
      p += 8 + L + (L & 1);
    }
    return { out, stop: p };
  };
  const top = list(12, end, MAX_CHUNKS);
  const cs = top.out;
  const frames = cs.filter((c) => c.id === 'ANMF');
  const name = (c: Chunk) => (/^[ -~]{4}$/.test(c.id) && c.id.trim() ? c.id.trim() : hex(c.p, 4));
  /** Where a chunk ends: past its data and, when the size is odd, its pad byte; `z` is the end of what holds it. */
  const next = (c: Chunk, z: number) => {
    const d = c.p + 8;
    if (d + c.L > len) return t(`It should end at ${hx(d)} + ${num(c.L)} = ${hx(d + c.L)}, but the file ends at ${hx(len)}: the chunk is cut.`, `${hx(d)} + ${num(c.L)} = ${hx(d + c.L)} konumunda bitmeliydi, ama dosya ${hx(len)} konumunda bitiyor: blok yarıda kesilmiş.`);
    const e = d + c.L + (c.L & 1);
    const sum = `${hx(d)} + ${num(c.L)}${c.L & 1 ? t(' + 1 pad byte', ' + 1 dolgu byte’ı') : ''} = ${hx(e)}`;
    const box = z === end ? t('RIFF chunk', 'RIFF bloğu') : t('frame', 'kare');
    if (d + c.L > z) return t(`It runs to ${hx(d + c.L)}, past the end of the ${box} at ${hx(z)}.`, `${hx(d + c.L)} konumuna kadar uzanıyor; ${box} ise ${hx(z)} konumunda bitiyor.`);
    return t(`It ends at ${sum}`, `Bitişi: ${sum}`) + (e > len ? t(', but the file ends before the pad byte.', '; ama dosya dolgu byte’ından önce bitiyor.')
      : e === len ? t(', the end of the file.', '; dosyanın sonu.')
      : e >= z ? t(`, where the ${box} ends.`, `; ${box} orada biter.`) : '.');
  };

  let canvas: [number, number] | null = null;
  let anim = false;
  let image = false;
  let meta = false;
  const isImg = (x: Chunk) => x.id === 'VP8 ' || x.id === 'VP8L' || (anim && x.id === 'ANMF');
  const later = (c: Chunk) => {
    if (!image || meta || cs.some((x) => x.p > c.p && isImg(x))) return '';
    meta = true;
    return t('A decoder already has its image; only a metadata reader comes this far. ', 'Çözücü görüntüsünü zaten aldı; buraya yalnızca meta veri okuyucusu gelir. ');
  };

  const chunk = (c: Chunk, z: number, frame: [number, number] | null, pre = ''): void => {
    const d = c.p + 8;
    const ce = d + c.L;
    const head = pre + t(`${name(c)} chunk at ${hx(c.p)}, ${size(t, c.L)} of data. `, `${hx(c.p)} konumunda ${name(c)} bloğu, ${size(t, c.L)} veri. `);
    const dims = frame ?? (anim ? null : canvas);
    const short = (need: number, en: string, tr: string) => {
      if (c.L >= need && d + need <= len) return false;
      step(c.p, 8 + c.L, head + t(`${en} needs ${size(t, need)}, and they are not all here. `, `${tr} için ${size(t, need)} gerekir; burada hepsi yok. `) + next(c, z));
      return true;
    };
    const match = (W: number, H: number) => (!W || !H ? t(' A zero size is not a valid image.', ' Sıfır boyut geçerli bir görüntü değildir.')
      : !dims ? ''
      : W === dims[0] && H === dims[1] ? t(` This matches the ${frame ? 'frame' : 'canvas'}.`, ` Bu, ${frame ? 'karenin' : 'tuvalin'} boyutuyla aynı.`)
      : t(` The ${frame ? 'frame' : 'canvas'} is ${num(dims[0])} × ${num(dims[1])}; the two must match, and libwebp rejects the file when they do not.`, ` ${frame ? 'Kare' : 'Tuval'} ${num(dims[0])} × ${num(dims[1])}; ikisi aynı olmalı, libwebp aynı olmadıklarında dosyayı reddeder.`));
    if (!frame && !anim && (c.id === 'ANIM' || c.id === 'ANMF')) {
      step(c.p, 8 + c.L, head + t('No animation flag is set, so this chunk does not belong here, and a reader skips it. ', 'Animasyon bayrağı açık değil; bu blok buraya ait değil, okuyucu onu atlar. ') + next(c, z));
    } else if (c.id === 'ICCP') {
      step(c.p, 8 + c.L, head + t('An ICC colour profile. The spec puts it before the image data, so a reader has it before it draws a pixel. ', 'Bir ICC renk profili. Belirtim onu görüntü verisinden önce koyar; böylece okuyucu ilk pikseli çizmeden profili alır. ') + next(c, z));
    } else if (c.id === 'ANIM') {
      if (short(6, 'ANIM', 'ANIM')) return;
      const loops = r.u16(d + 4);
      step(c.p, 14, head + t(`Background colour ${hex(d, 4)}, stored blue, green, red, alpha: #${H2[b[d + 2]!]}${H2[b[d + 1]!]}${H2[b[d]!]}, alpha ${b[d + 3]}; a viewer may ignore it. Loop count ${loops ? num(loops) : '0: loop forever'}. `,
        `Arka plan rengi ${hex(d, 4)}; mavi, yeşil, kırmızı, alfa sırasıyla saklanır: #${H2[b[d + 2]!]}${H2[b[d + 1]!]}${H2[b[d]!]}, alfa ${b[d + 3]}; görüntüleyici bunu yok sayabilir. Döngü sayısı ${loops ? num(loops) : '0: sonsuz döngü'}. `) + next(c, z));
    } else if (c.id === 'ANMF' && !frame) {
      if (short(16, 'An ANMF frame header', 'ANMF kare başlığı')) return;
      const k = frames.indexOf(c) + 1;
      const x = u24(d) * 2, y = u24(d + 3) * 2, w = u24(d + 6) + 1, h = u24(d + 9) + 1, f = b[d + 15]!;
      const fz = Math.min(ce, z);
      const subs = list(d + 16, fz, 64).out;
      let say = head + t(`Frame ${k} of ${frames.length}: at ${num(x)}, ${num(y)} (stored halved), ${num(w)} × ${num(h)}, shown for ${num(u24(d + 12))} ms. It is ${f & 2 ? 'written over' : 'alpha-blended onto'} the canvas, and when its time is up ${f & 1 ? 'its area is cleared to the background colour' : 'the canvas stays as it is'}.`,
        `${k}. kare (${frames.length} kareden): ${num(x)}, ${num(y)} konumunda (yarısı saklanır), ${num(w)} × ${num(h)}, ${num(u24(d + 12))} ms gösterilir. Tuvale ${f & 2 ? 'karıştırılmadan yazılır' : 'alfa ile karıştırılır'}; süresi bitince ${f & 1 ? 'alanı arka plan rengine boyanır' : 'tuval olduğu gibi kalır'}.`);
      if (canvas && (x + w > canvas[0] || y + h > canvas[1])) say += t(` It reaches past the ${num(canvas[0])} × ${num(canvas[1])} canvas; the spec requires a frame to fit.`, ` ${num(canvas[0])} × ${num(canvas[1])} tuvalin dışına taşıyor; belirtim karenin tuvale sığmasını ister.`);
      if (!subs.length) say += t(' It holds no image chunk.', ' İçinde görüntü bloğu yok.');
      else if (k > 1) say += t(` Inside: ${subs.map(name).join(', ')}.`, ` İçinde: ${subs.map(name).join(', ')}.`);
      if (k === frames.length && k > 1) {
        const whole = frames.filter((g) => g.L >= 16 && g.p + 24 <= len);
        let ms = 0;
        for (const g of whole) ms += u24(g.p + 20);
        say += whole.length === k ? t(` All ${num(k)} frames together last ${num(ms)} ms.`, ` ${num(k)} kare toplam ${num(ms)} ms sürer.`)
          : t(` The ${num(whole.length)} of ${num(k)} frames whose header is here last ${num(ms)} ms together.`, ` ${num(k)} kareden başlığı burada olan ${num(whole.length)} tanesi toplam ${num(ms)} ms sürer.`);
      }
      step(c.p, 24, say + ' ' + next(c, z));
      if (k === 1) for (const s of subs) if (used < TOUR_BUDGET) chunk(s, fz, [w, h]);
    } else if (c.id === 'ALPH') {
      if (short(1, 'An ALPH header', 'ALPH başlığı')) return;
      const f = b[d]!;
      const comp = f & 3, pre = (f >> 4) & 3;
      const filt = [t('none', 'yok'), t('horizontal', 'yatay'), t('vertical', 'dikey'), t('gradient', 'gradyan')][(f >> 2) & 3];
      const how = comp === 0 ? t('0, raw bytes', '0, ham byte’lar') : comp === 1 ? t('1, a lossless image stream without the VP8L header', '1, VP8L başlığı olmadan kayıpsız görüntü akışı') : t(`${comp}, not a defined method`, `${comp}, tanımlı bir yöntem değil`);
      let say = head + t(`Header ${hx(f)}: compression ${how}; filter ${filt}; preprocessing ${pre === 0 ? 'none' : pre === 1 ? 'level reduction' : pre + ', not defined'}.`,
        `Başlık ${hx(f)}: sıkıştırma ${how}; filtre ${filt}; ön işleme ${pre === 0 ? 'yok' : pre === 1 ? 'seviye azaltma' : pre + ', tanımsız'}.`);
      if (comp === 0 && dims) say += t(` Raw, the plane needs ${num(dims[0])} × ${num(dims[1])} = ${num(dims[0] * dims[1])} bytes; ${num(c.L)} − 1 = ${num(c.L - 1)} are here.`, ` Ham düzlem için ${num(dims[0])} × ${num(dims[1])} = ${num(dims[0] * dims[1])} byte gerekir; burada ${num(c.L)} − 1 = ${num(c.L - 1)} byte var.`);
      const np = ce + (c.L & 1);
      const after = np + 8 <= z ? r.str(np, 4) : '';
      say += after === 'VP8 ' ? t(' The alpha plane belongs to the VP8 image that follows. ', ' Alfa düzlemi ardından gelen VP8 görüntüsüne aittir. ')
        : after === 'VP8L' ? t(' A VP8L image follows, which carries its own alpha; the spec says such an image should not have an ALPH chunk. ', ' Ardından kendi alfasını taşıyan bir VP8L görüntüsü gelir; belirtim böyle bir görüntünün ALPH bloğu olmaması gerektiğini söyler. ')
        : t(' No VP8 chunk follows it, so the alpha plane has no image to belong to. ', ' Ardından VP8 bloğu gelmiyor; alfa düzleminin ait olacağı görüntü yok. ');
      step(c.p, 9, say + next(c, z));
    } else if (c.id === 'VP8 ') {
      if (short(10, 'A VP8 key frame header', 'VP8 anahtar kare başlığı')) return;
      const tag = u24(d);
      const P = tag >>> 5;
      step(c.p, 11, head + t(`Frame tag ${hex(d, 3)}, read little-endian ${hx(tag)}: bit 0 is ${tag & 1}, ${tag & 1 ? 'an inter frame' : 'a key frame'}; version ${(tag >> 1) & 7}; show_frame ${(tag >> 4) & 1}; first partition ${hx(tag)} >> 5 = ${num(P)} bytes. `,
        `Kare etiketi ${hex(d, 3)}, little-endian okunursa ${hx(tag)}: bit 0’ın değeri ${tag & 1}, yani ${tag & 1 ? 'ara kare' : 'anahtar kare'}; sürüm ${(tag >> 1) & 7}; show_frame ${(tag >> 4) & 1}; ilk bölüm ${hx(tag)} >> 5 = ${num(P)} byte. `)
        + (tag & 1 ? t('WebP holds only key frames, so a decoder stops here. ', 'WebP yalnızca anahtar kare taşır; çözücü burada durur. ')
          : tag & 16 ? '' : t('A frame with show_frame 0 is not meant to be shown, and a decoder stops here. ', 'show_frame değeri 0 olan kare gösterilmek için değildir; çözücü burada durur. ')) + next(c, z));
      if (tag & 1 || !(tag & 16)) return;
      if (!(b[d + 3] === 0x9d && b[d + 4] === 0x01 && b[d + 5] === 0x2a)) return step(d + 3, 3, t(`The start code should be 9D 01 2A, but it is ${hex(d + 3, 3)}: a decoder stops.`, `Başlangıç kodu 9D 01 2A olmalıydı, ama ${hex(d + 3, 3)}: çözücü durur.`));
      step(d + 3, 3, t(`Check the start code 9D 01 2A at ${hx(d + 3)}.`, `${hx(d + 3)} konumundaki 9D 01 2A başlangıç kodunu denetle.`));
      const w = r.u16(d + 6), h = r.u16(d + 8);
      step(d + 6, 4, t(`Width ${hx(w)} & 0x3FFF = ${num(w & 0x3fff)}, height ${hx(h)} & 0x3FFF = ${num(h & 0x3fff)}; the top 2 bits of each, ${w >> 14} and ${h >> 14}, ask for ${w >> 14 || h >> 14 ? 'upscaling' : 'no upscaling'}.`,
        `Genişlik ${hx(w)} & 0x3FFF = ${num(w & 0x3fff)}, yükseklik ${hx(h)} & 0x3FFF = ${num(h & 0x3fff)}; ikisinin üst 2 biti, ${w >> 14} ve ${h >> 14}, ${w >> 14 || h >> 14 ? 'büyütme ister' : 'büyütme istemez'}.`) + match(w & 0x3fff, h & 0x3fff));
      image = true;
      const pe = d + 10 + P;
      if (P) step(d + 10, P, t(`The first partition, ${size(t, P)} from ${hx(d + 10)} to ${hx(pe)}, holds the frame header (segments, loop filter, quantisers, number of token partitions) and each macroblock’s prediction modes.`,
        `${hx(d + 10)} ile ${hx(pe)} arasındaki ${num(P)} byte’lık ilk bölüm, kare başlığını (segmentler, döngü filtresi, nicemleyiciler, belirteç bölümü sayısı) ve her makro bloğun tahmin kiplerini tutar.`)
        + (pe > ce ? t(` It runs past the chunk’s end at ${hx(ce)}: the frame is damaged.`, ` Bloğun ${hx(ce)} konumundaki sonunu aşıyor: kare bozuk.`) : pe > len ? t(` The file ends at ${hx(len)}, inside it.`, ` Dosya onun içinde, ${hx(len)} konumunda bitiyor.`) : ''));
      if (pe < ce && pe < len) step(pe, ce - pe, t(`The remaining ${size(t, ce - pe)}, from ${hx(pe)} to ${hx(ce)}, ${are(ce - pe)} the token partitions with the DCT coefficients, after a table of their sizes when there is more than one. This walk does not decode them.`,
        `${hx(pe)} ile ${hx(ce)} arasında kalan ${size(t, ce - pe)}, DCT katsayılarını taşıyan belirteç bölümleridir; birden çok bölüm varsa önlerinde boyutlarının tablosu durur. Bu okuma onları çözmez.`) + (ce > len ? t(` The file ends at ${hx(len)}, before them all.`, ` Dosya hepsi gelmeden, ${hx(len)} konumunda bitiyor.`) : ''));
    } else if (c.id === 'VP8L') {
      if (short(5, 'A VP8L header', 'VP8L başlığı')) return;
      const s = b[d]!;
      step(c.p, 9, head + (s === 0x2f ? t('Check the signature byte 0x2F. ', '0x2F imza byte’ını denetle. ') : t(`The signature byte should be 0x2F, but it is ${hx(s)}: a decoder stops. `, `İmza byte’ı 0x2F olmalıydı, ama ${hx(s)}: çözücü durur. `)) + next(c, z));
      if (s !== 0x2f) return;
      const v = r.u32(d + 1);
      const W = (v & 0x3fff) + 1, H = ((v >>> 14) & 0x3fff) + 1, ver = v >>> 29;
      step(d + 1, 4, t(`Read ${hx(v)} little-endian: width (${hx(v)} & 0x3FFF) + 1 = ${num(W)}, height ((${hx(v)} >> 14) & 0x3FFF) + 1 = ${num(H)}, alpha_is_used ${(v >>> 28) & 1} (a hint only), version ${ver}${ver ? ', but it must be 0' : ''}.`,
        `${hx(v)} değerini little-endian oku: genişlik (${hx(v)} & 0x3FFF) + 1 = ${num(W)}, yükseklik ((${hx(v)} >> 14) & 0x3FFF) + 1 = ${num(H)}, alpha_is_used ${(v >>> 28) & 1} (yalnızca ipucu), sürüm ${ver}${ver ? '; oysa 0 olmalı' : ''}.`) + match(W, H));
      image = true;
      if (d + 5 < ce && d + 5 < len) step(d + 5, ce - d - 5, t(`The remaining ${size(t, ce - d - 5)} ${are(ce - d - 5)} one bit stream: transforms, colour cache and entropy-coded pixels. This walk does not decode them.`,
        `Kalan ${size(t, ce - d - 5)} tek bir bit akışıdır: dönüşümler, renk önbelleği ve entropi kodlu pikseller. Bu okuma onları çözmez.`) + (ce > len ? t(` The file ends at ${hx(len)}, before it is all here.`, ` Dosya akış bitmeden, ${hx(len)} konumunda bitiyor.`) : ''));
    } else if (c.id === 'EXIF') {
      const bo = at(b, d, 'II') ? t(': “II”, a little-endian TIFF header', ': “II”, little-endian TIFF başlığı') : at(b, d, 'MM') ? t(': “MM”, a big-endian TIFF header', ': “MM”, big-endian TIFF başlığı') : '';
      const k = Math.max(0, Math.min(4, c.L, len - d));
      step(c.p, 8 + c.L, head + later(c) + (k ? t(`Exif data, starting ${hex(d, k)}${bo}. `, `Exif verisi; ${hex(d, k)} ile başlar${bo}. `) : c.L ? '' : t('It holds no Exif data. ', 'İçinde Exif verisi yok. ')) + next(c, z));
    } else if (c.id === 'XMP ') {
      const s = r.utf(d, Math.min(c.L, 40)).replace(/[\0-\x1f\x7f\ufeff\ufffd]/g, '');
      step(c.p, 8 + c.L, head + later(c) + (s ? t(`An XMP packet in XML, starting “${s}${c.L > 40 ? '…' : ''}”. `, `XML biçiminde bir XMP paketi; “${s}${c.L > 40 ? '…' : ''}” ile başlar. `) : t('No XMP text is here. ', 'Burada XMP metni yok. ')) + next(c, z));
    } else {
      step(c.p, 8 + c.L, head + later(c) + t('A reader that does not expect this chunk here steps over it by its size; the spec says to ignore unknown chunks. ', 'Bu bloğu burada beklemeyen okuyucu onu boyutuna bakarak atlar; belirtim bilinmeyen blokların yok sayılmasını ister. ') + next(c, z));
    }
  };

  let i = 0;
  if (cs[0]?.id === 'VP8X') {
    const c = cs[0];
    const d = c.p + 8;
    const whole = c.L >= 10 && d + 10 <= len;
    step(c.p, 8, t(`The first chunk is VP8X: the extended format. Its size is ${num(c.L)}${c.L === 10 ? ', the length of its fields' : ', but its fields take 10 bytes, and libwebp rejects any other size'}. `, `İlk blok VP8X: genişletilmiş format. Boyutu ${num(c.L)}${c.L === 10 ? '; alanlarının uzunluğu bu kadar' : '; oysa alanları 10 byte tutar ve libwebp başka bir boyutu reddeder'}. `)
      + (whole ? '' : t('Its 10 bytes are not all here, so the walk stops. ', '10 byte’ının hepsi burada yok; okuma burada durur. ')) + next(c, end));
    if (!whole) return;
    const f = b[d]!;
    anim = !!(f & 2);
    const flags: [number, string, string, string[]][] = [[0x20, 'ICC', 'ICC', ['ICCP']], [0x10, 'alpha', 'alfa', []], [8, 'Exif', 'Exif', ['EXIF']], [4, 'XMP', 'XMP', ['XMP ']], [2, 'animation', 'animasyon', ['ANIM', 'ANMF']]];
    const on = flags.filter(([m]) => f & m);
    let say = t(`Flags ${hx(f)}: ${on.length ? on.map((x) => x[1]).join(', ') : 'none set'}.`, `Bayraklar ${hx(f)}: ${on.length ? on.map((x) => x[2]).join(', ') : 'hiçbiri açık değil'}.`);
    for (const [, en, tr, ids] of on) if (ids.length && !cs.some((x) => ids.includes(x.id))) say += t(` The ${en} flag is set, but no ${ids[0]!.trim()} chunk follows.`, ` ${tr} bayrağı açık, ama ardından ${ids[0]!.trim()} bloğu gelmiyor.`);
    step(d, 1, say + (anim ? t(' So ANIM and ANMF frames follow, not a single image.', ' Bu yüzden tek bir görüntü değil, ANIM ve ANMF kareleri gelir.')
      : t(' So the file holds one still image: VP8L, or VP8 with an optional ALPH before it.', ' Bu yüzden dosya tek bir durağan görüntü taşır: VP8L ya da VP8; VP8’in önünde alfa için bir ALPH bloğu olabilir.')));
    const W = u24(d + 4) + 1, H = u24(d + 7) + 1;
    canvas = [W, H];
    step(d + 4, 6, t(`Canvas: width ${hx(W - 1)} + 1 = ${num(W)}, height ${hx(H - 1)} + 1 = ${num(H)}; both are stored minus 1 in 24 bits.`, `Tuval: genişlik ${hx(W - 1)} + 1 = ${num(W)}, yükseklik ${hx(H - 1)} + 1 = ${num(H)}; ikisi de 1 eksiğiyle 24 bitte saklanır.`)
      + (W * H > 0xffffffff ? t(` ${num(W)} × ${num(H)} is more than 2^32 − 1 pixels, which the spec forbids.`, ` ${num(W)} × ${num(H)}, belirtimin izin verdiği 2^32 − 1 pikseli aşıyor.`) : ''));
    i = 1;
  }
  for (; i < cs.length; i++) {
    const last = cs.length - 1;
    if (used >= TOUR_BUDGET && i < last) {
      const n = new Map<string, number>();
      for (const c of cs.slice(i, last)) n.set(name(c), (n.get(name(c)) ?? 0) + 1);
      const all = [...n];
      const kinds = all.slice(0, 6).map(([k, v]) => `${k} × ${num(v)}`).join(', ') + (all.length > 6 ? t(`, and ${num(all.length - 6)} other kinds`, ` ve ${num(all.length - 6)} başka tür`) : '');
      step(cs[i]!.p, cs[last]!.p - cs[i]!.p, t(`Step over ${num(last - i)} more chunks the same way, by their sizes, from ${hx(cs[i]!.p)} to ${hx(cs[last]!.p)}: ${kinds}.`, `${hx(cs[i]!.p)} ile ${hx(cs[last]!.p)} arasındaki ${num(last - i)} bloğu da aynı biçimde, boyutlarına bakarak atla: ${kinds}.`));
      i = last;
    }
    const c = cs[i]!;
    if (!i && c.id !== 'VP8 ' && c.id !== 'VP8L') {
      step(c.p, 8 + c.L, t(`The first chunk should be VP8X, VP8 or VP8L, but it is ${name(c)}: a decoder rejects the file here. This walk steps over it by its size. `, `İlk blok VP8X, VP8 ya da VP8L olmalıydı, ama ${name(c)}: çözücü dosyayı burada reddeder. Bu okuma onu boyutuna bakarak atlar. `) + next(c, end));
      continue;
    }
    chunk(c, end, null, i ? '' : t('No VP8X chunk: this is the simple format, one image chunk. ', 'VP8X bloğu yok: bu basit format, tek bir görüntü bloğu. '));
  }
  if (top.stop < end) step(top.stop, end - top.stop, t(`Only ${size(t, end - top.stop)} ${are(end - top.stop)} left at ${hx(top.stop)}, too few for an 8-byte chunk header.`, `${hx(top.stop)} konumunda yalnızca ${size(t, end - top.stop)} kaldı; 8 byte’lık blok başlığına yetmez.`));
  const tail = cs.at(-1);
  // a chunk whose size runs past the end hides whatever follows it, so only a whole walk can say no image is there
  if (end <= 12) step(4, 4, t(`A RIFF size of ${num(riff)} leaves no room for a chunk after “WEBP”, so there is no image to decode.`, `${num(riff)} değerindeki RIFF boyutu “WEBP” etiketinden sonra bir bloğa yer bırakmaz; çözülecek görüntü yok.`));
  else if ((!tail || tail.p + 8 + tail.L <= end) && !cs.some(isImg)) step(12, end - 12, anim ? t('The walk found no ANMF frame: there is no image to decode.', 'Okuma hiçbir ANMF karesi bulmadı: çözülecek görüntü yok.') : t('The walk found no VP8 or VP8L chunk: there is no image to decode.', 'Okuma hiçbir VP8 ya da VP8L bloğu bulmadı: çözülecek görüntü yok.'));
  if (end < len) step(end, len - end, t(`The RIFF chunk ends at 8 + ${num(riff)} = ${hx(end)}; the ${size(t, len - end)} after it ${are(len - end)} not part of the WebP, and readers ignore them.`, `RIFF bloğu 8 + ${num(riff)} = ${hx(end)} konumunda biter; ardındaki ${size(t, len - end)} WebP’nin parçası değildir, okuyucular onları yok sayar.`));
}
