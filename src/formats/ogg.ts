import { at, by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import { seq } from '../core/model';
import type { Builder } from '../core/model';

// Ogg uses the non-reflected CRC-32 (polynomial 0x04C11DB7, init 0, no final xor), unlike zlib's crc32().
const OGG_CRC = new Uint32Array(256).map((_, n) => {
  let c = n << 24;
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
  return c >>> 0;
});
/** CRC of the page [a, z) with the 4 CRC bytes at a+22 counted as zero. */
const oggCrc = (b: Uint8Array, a: number, z: number) => {
  let c = 0;
  for (let i = a; i < z; i++) c = (c << 8) ^ OGG_CRC[((c >>> 24) ^ (i - a >= 22 && i - a < 26 ? 0 : b[i]!)) & 255]!;
  return c >>> 0;
};

// ~16 fields per page keeps this under the builder's MAX_FIELDS
const MAX_PAGES = 10_000;
const MAX_COMMENTS = 256;
const MAX_PACKETS_PER_PAGE = 255;

export function ogg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const codecs = new Map<number, string>();

  const flags = (x: Int) => {
    const f = Number(x);
    const a: string[] = [];
    if (f & 1) a.push(t('continued packet', 'devam eden paket'));
    if (f & 2) a.push(t('first page (BOS)', 'ilk sayfa (BOS)'));
    if (f & 4) a.push(t('last page (EOS)', 'son sayfa (EOS)'));
    return hx(f) + (a.length ? ' · ' + a.join(', ') : '');
  };
  const granule = (x: Int) => (x === 0xffffffffffffffffn ? t('-1 · no packet ends on this page', '-1 · bu sayfada biten paket yok') : String(x));

  // Vorbis bit rates are signed; 0 or -1 means unset
  const rate = (x: Int) => (Number(x) | 0) + ' bit/s';
  const rateDesc = t('Signed 32-bit hint; 0 or -1 means not set.', 'İşaretli 32 bit ipucu; 0 ya da -1 ayarlanmamış demektir.');

  /** Vorbis-style comment block (vendor + list), shared by Vorbis and OpusTags. Returns the end offset or -1. */
  const comments = (r: Reader, p: number, z: number) => {
    if (p + 4 > z) return -1;
    const vl = r.u32(p);
    if (p + 4 + vl + 4 > z) return -1;
    B.add(p, 4, 'len', t('Vendor length', 'Üretici uzunluğu'), by(vl));
    B.add(p + 4, vl, 'str', t('Vendor', 'Üretici'), r.utf(p + 4, vl), t('Name of the encoder library.', 'Kodlayıcı kütüphanesinin adı.'));
    p += 4 + vl;
    const n = r.u32(p);
    B.add(p, 4, 'len', t('Comment count', 'Yorum sayısı'), n);
    p += 4;
    for (let i = 0; i < n && i < MAX_COMMENTS && p + 4 <= z; i++) {
      const L = r.u32(p);
      if (p + 4 + L > z) break;
      B.add(p, 4, 'len', t('Comment length', 'Yorum uzunluğu'), by(L));
      B.add(p + 4, L, 'str', t('Comment', 'Yorum'), r.utf(p + 4, L), t('NAME=value pair, e.g. TITLE=… or ARTIST=…; UTF-8.', 'AD=değer çifti, ör. TITLE=… ya da ARTIST=…; UTF-8.'));
      p += 4 + L;
    }
    return p;
  };

  /** Decodes a codec header packet that sits wholly in [p, z); returns where decoding stopped. */
  const header = (p: number, z: number, serial: number) => {
    if (at(b, p, 'OpusHead') && p + 19 <= z) {
      codecs.set(serial, 'Opus');
      B.add(p, 8, 'sig', t('Opus magic', 'Opus imzası'), 'OpusHead', t('Identification header of an Opus stream (RFC 7845).', 'Opus akışının kimlik başlığı (RFC 7845).'));
      return seq(r, B, p + 8, [
        ['v', 1, 'hdr', t('Version', 'Sürüm')],
        ['ch', 1, 'hdr', t('Channel count', 'Kanal sayısı')],
        ['ps', 2, 'hdr', t('Pre-skip', 'Ön atlama'), (x) => x + t(' samples', ' örnek'), t('Samples at 48 kHz to drop from the start of the decoded output.', 'Çözülmüş çıktının başından atılacak 48 kHz örnek sayısı.')],
        ['sr', 4, 'hdr', t('Input sample rate', 'Giriş örnekleme hızı'), (x) => x + ' Hz', t('Rate of the original audio; informational, Opus always decodes at 48 kHz.', 'Özgün sesin hızı; bilgi amaçlı, Opus her zaman 48 kHz’de çözülür.')],
        ['g', 2, 'hdr', t('Output gain', 'Çıkış kazancı'), (x) => ((((Number(x) << 16) >> 16) / 256).toFixed(2)) + ' dB', t('Q7.8 gain to apply when decoding.', 'Çözerken uygulanacak Q7.8 kazanç.')],
        ['mf', 1, 'hdr', t('Channel mapping family', 'Kanal eşleme ailesi'), (x) => x + (x === 0 ? t(' · mono/stereo', ' · mono/stereo') : '')],
      ])._end;
    }
    if (at(b, p, 'OpusTags') && p + 8 <= z) {
      B.add(p, 8, 'sig', t('Opus tags magic', 'Opus etiket imzası'), 'OpusTags', t('Comment header of an Opus stream.', 'Opus akışının yorum başlığı.'));
      const e = comments(r, p + 8, z);
      return e < 0 ? p + 8 : e;
    }
    if (p + 30 <= z && b[p] === 1 && at(b, p + 1, 'vorbis')) {
      codecs.set(serial, 'Vorbis');
      B.add(p, 7, 'sig', t('Vorbis identification header', 'Vorbis kimlik başlığı'), '01 vorbis', t('Packet type 1 and the string “vorbis”.', 'Paket türü 1 ve “vorbis” dizgesi.'));
      const v = seq(r, B, p + 7, [
        ['v', 4, 'hdr', t('Vorbis version', 'Vorbis sürümü')],
        ['ch', 1, 'hdr', t('Channel count', 'Kanal sayısı')],
        ['sr', 4, 'hdr', t('Sample rate', 'Örnekleme hızı'), (x) => x + ' Hz'],
        ['bx', 4, 'hdr', t('Maximum bit rate', 'En yüksek bit hızı'), rate, rateDesc],
        ['bn', 4, 'hdr', t('Nominal bit rate', 'Nominal bit hızı'), rate, rateDesc],
        ['bm', 4, 'hdr', t('Minimum bit rate', 'En düşük bit hızı'), rate, rateDesc],
      ]);
      const bs = b[v._end]!;
      B.add(v._end, 1, 'hdr', t('Block sizes', 'Blok boyutları'), `${1 << (bs & 15)} / ${1 << (bs >> 4)}`, t('Short and long window sizes, each as a power of two in 4 bits.', 'Kısa ve uzun pencere boyutları; her biri 4 bitte ikinin kuvveti olarak.'));
      B.bits([
        { at: 0, w: 4, name: 'blocksize_0', desc: t('Short window: 2 to this power samples.', 'Kısa pencere: 2 üzeri bu değer kadar örnek.') },
        { at: 4, w: 4, name: 'blocksize_1', desc: t('Long window: 2 to this power samples.', 'Uzun pencere: 2 üzeri bu değer kadar örnek.') },
      ]);
      B.add(v._end + 1, 1, 'hdr', t('Framing bit', 'Çerçeve biti'), b[v._end + 1]! & 1);
      B.bits([{ at: 0, name: t('Framing flag', 'Çerçeve bayrağı'), desc: t('Must be 1; a 0 makes the header invalid.', '1 olmalı; 0 başlığı geçersiz kılar.') }]);
      return v._end + 2;
    }
    if (p + 7 <= z && b[p] === 3 && at(b, p + 1, 'vorbis')) {
      B.add(p, 7, 'sig', t('Vorbis comment header', 'Vorbis yorum başlığı'), '03 vorbis', t('Packet type 3 and the string “vorbis”.', 'Paket türü 3 ve “vorbis” dizgesi.'));
      const e = comments(r, p + 7, z);
      if (e < 0) return p + 7;
      if (e < z) B.add(e, 1, 'hdr', t('Framing bit', 'Çerçeve biti'), b[e]! & 1);
      return Math.min(e + 1, z);
    }
    if (p + 7 <= z && b[p] === 5 && at(b, p + 1, 'vorbis')) {
      B.add(p, 7, 'sig', t('Vorbis setup header', 'Vorbis kurulum başlığı'), '05 vorbis', t('Packet type 5: codebooks, floors, residues and modes follow.', 'Paket türü 5: ardından kod kitapları, floor, residue ve modlar gelir.'));
      return p + 7;
    }
    if (at(b, p, '\x7fFLAC')) codecs.set(serial, 'FLAC');
    else if (at(b, p, '\x80theora')) codecs.set(serial, 'Theora');
    else if (at(b, p, 'Speex   ')) codecs.set(serial, 'Speex');
    return p;
  };

  /** Opus TOC byte (RFC 6716 §3.1): config gives mode, bandwidth and frame duration. */
  const toc = (x: number) => {
    const c = x >> 3;
    const [mode, bw, ms] = c < 12 ? ['SILK', ['NB', 'MB', 'WB'][c >> 2], [10, 20, 40, 60][c & 3]] : c < 16 ? ['Hybrid', c < 14 ? 'SWB' : 'FB', [10, 20][c & 1]] : ['CELT', ['NB', 'WB', 'SWB', 'FB'][(c - 16) >> 2], [2.5, 5, 10, 20][c & 3]];
    return `TOC ${hx(x)} · ${t('config', 'yapılandırma')} ${c} · ${mode} ${bw} ${ms} ms` + (x & 4 ? ' stereo' : '') + ['', t(' · 2 equal frames', ' · 2 eşit çerçeve'), t(' · 2 frames', ' · 2 çerçeve'), t(' · N frames', ' · N çerçeve')][x & 3];
  };

  // RFC 3533 §6: header_type_flag
  const PAGE_BITS = [
    { at: 0, name: t('Continued packet', 'Devam eden paket'), desc: t('The first packet on this page continues one from the previous page.', 'Bu sayfadaki ilk paket önceki sayfadakinin devamıdır.') },
    { at: 1, name: 'BOS', desc: t('Beginning of stream: the first page of a logical stream.', 'Akış başı: mantıksal bir akışın ilk sayfası.') },
    { at: 2, name: 'EOS', desc: t('End of stream: the last page of a logical stream.', 'Akış sonu: mantıksal bir akışın son sayfası.') },
  ];
  /** Streams that began (BOS) and have not ended (EOS) yet. */
  const open = new Set<number>();
  let p = 0;
  for (let pages = 0; p < b.length && pages < MAX_PAGES; pages++) {
    if (!at(b, p, 'OggS')) {
      // resync: skip to the next capture pattern; the skipped bytes stay unmapped
      let q = b.indexOf(0x4f, p + 1);
      while (q >= 0 && !at(b, q, 'OggS')) q = b.indexOf(0x4f, q + 1);
      if (q < 0) return;
      p = q;
    }
    if (p + 27 > b.length) {
      B.group(t('Truncated page', 'Kesik sayfa'));
      B.add(p, b.length - p, 'dat', t('Partial page header', 'Yarım sayfa başlığı'), by(b.length - p));
      return B.short(b.length);
    }
    const seqNo = r.u32(p + 18);
    const serial = r.u32(p + 14);
    const n = b[p + 26]!;
    const d = p + 27 + n;
    let L = 0;
    for (let i = p + 27; i < d && i < b.length; i++) L += b[i]!;
    const end = Math.min(d + L, b.length);
    const whole = d + L <= b.length;
    const codec = codecs.get(serial);
    B.group(t(`Page ${seqNo}`, `Sayfa ${seqNo}`) + (codec ? ' · ' + codec : ''));
    B.add(p, 4, 'sig', t('Capture pattern', 'Yakalama deseni'), 'OggS', t('Marks the start of every page; lets a reader resynchronise after damage.', 'Her sayfanın başını işaretler; okuyucunun hasardan sonra yeniden eşlenmesini sağlar.'));
    const h = seq(r, B, p + 4, [
      ['v', 1, 'hdr', t('Stream structure version', 'Akış yapısı sürümü'), undefined, t('Always 0.', 'Her zaman 0.')],
      ['f', 1, 'hdr', t('Header type', 'Başlık türü'), flags, t('Bit 0: page continues a packet; bit 1: first page of a stream; bit 2: last page.', 'Bit 0: sayfa bir paketi sürdürür; bit 1: akışın ilk sayfası; bit 2: son sayfa.')],
    ]);
    B.bits(PAGE_BITS);
    seq(r, B, p + 6, [
      ['g', 8, 'hdr', t('Granule position', 'Granül konumu'), granule, t('Codec-defined position of the last packet that ends on this page; for Opus and Vorbis, a sample count.', 'Bu sayfada biten son paketin codec’e özgü konumu; Opus ve Vorbis’te örnek sayısı.')],
      ['s', 4, 'hdr', t('Stream serial number', 'Akış seri numarası'), hx, t('Identifies the logical stream this page belongs to.', 'Sayfanın ait olduğu mantıksal akışı tanımlar.')],
      ['n', 4, 'hdr', t('Page sequence number', 'Sayfa sıra numarası'), undefined, t('Counts pages per stream; a gap reveals lost pages.', 'Akış başına sayfaları sayar; atlama kayıp sayfayı gösterir.')],
    ]);
    if (Number(h.f) & 2) open.add(serial);
    if (Number(h.f) & 4) open.delete(serial);
    const c = r.u32(p + 22);
    const ok = whole && oggCrc(b, p, end) === c;
    B.add(p + 22, 4, 'chk', 'CRC-32', hx(c) + (!whole ? t(' · page truncated', ' · sayfa kesik') : ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t(
      'CRC-32 (polynomial 0x04C11DB7, not reflected) over the whole page with this field set to zero. This site recomputes and compares it.',
      'Bu alan sıfır sayılarak tüm sayfa üzerinden hesaplanan CRC-32 (polinom 0x04C11DB7, yansıtmasız). Bu site yeniden hesaplayıp karşılaştırır.',
    ));
    if (whole && !ok) B.bad();
    B.add(p + 26, 1, 'len', t('Page segments', 'Sayfa segmentleri'), n, t('Number of entries in the lacing table.', 'Segment tablosundaki kayıt sayısı.'));
    B.add(p + 27, n, 'len', t('Segment table', 'Segment tablosu'), by(L), t('Lacing values: packets are runs of 255s ended by a value below 255.', 'Segment değerleri: paketler, 255’ten küçük bir değerle biten 255 dizileridir.'));
    // packets: split the payload at lacing values below 255
    let q = d;
    let k = 0;
    const first = Number(h.f) & 1;
    for (let i = p + 27, size = 0; i < d && i < b.length && k < MAX_PACKETS_PER_PAGE; i++) {
      size += b[i]!;
      const last = i === d - 1;
      if (b[i]! < 255 || last) {
        const z = Math.min(q + size, end);
        const done = b[i]! < 255;
        const stop = !(k === 0 && first) && done && z === q + size ? header(q, z, serial) : q;
        if (z > stop) {
          const name = k === 0 && first ? t('Packet (continued)', 'Paket (devamı)') : done ? t('Packet', 'Paket') : t('Packet (continues on next page)', 'Paket (sonraki sayfada sürüyor)');
          B.add(stop, z - stop, 'dat', name, by(z - stop) + (stop === q && done && !(k === 0 && first) && codecs.get(serial) === 'Opus' ? ' · ' + toc(b[q]!) : ''), stop > q ? t('Rest of the codec header.', 'Codec başlığının geri kalanı.') : t('Codec data: one compressed audio or video packet, or part of one.', 'Codec verisi: bir sıkıştırılmış ses ya da video paketi veya bir parçası.'));
        }
        q += size;
        size = 0;
        k++;
      }
    }
    if (q < end) B.add(q, end - q, 'dat', t('Packets', 'Paketler'), by(end - q));
    p = end;
    if (!whole) return B.short(b.length);
  }
  // a stream that began but never sent its EOS page was cut at a page boundary
  if (p >= b.length && open.size) B.short(b.length);
  if (p < b.length) {
    B.group(t('Remaining pages', 'Kalan sayfalar'));
    B.add(p, b.length - p, 'dat', t('Not listed', 'Listelenmedi'), by(b.length - p), t('Pages after the page limit of this viewer.', 'Bu görüntüleyicinin sayfa sınırından sonraki sayfalar.'));
  }
}
