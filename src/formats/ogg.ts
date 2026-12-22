import { H2, at, by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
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

/** Opus TOC byte (RFC 6716 §3.1): config gives mode, bandwidth and frame duration. */
const toc = (t: T, x: number) => {
  const c = x >> 3;
  const [mode, bw, ms] = c < 12 ? ['SILK', ['NB', 'MB', 'WB'][c >> 2], [10, 20, 40, 60][c & 3]] : c < 16 ? ['Hybrid', c < 14 ? 'SWB' : 'FB', [10, 20][c & 1]] : ['CELT', ['NB', 'WB', 'SWB', 'FB'][(c - 16) >> 2], [2.5, 5, 10, 20][c & 3]];
  return `TOC ${hx(x)} · ${t('config', 'yapılandırma')} ${c} · ${mode} ${bw} ${ms} ms` + (x & 4 ? ' stereo' : '') + ['', t(' · 2 equal frames', ' · 2 eşit çerçeve'), t(' · 2 frames', ' · 2 çerçeve'), t(' · N frames', ' · N çerçeve')][x & 3];
};

/** A page as the walk found it: offset, header type, granule, serial, sequence, segments, payload bytes. */
interface Page { p: number; f: number; g: bigint; s: number; q: number; n: number; L: number; ok: boolean; whole: boolean }

// ~16 fields per page keeps this under the builder's MAX_FIELDS
const MAX_PAGES = 10_000;
const MAX_COMMENTS = 256;
const MAX_PACKETS_PER_PAGE = 255;

/** Fills `out` with the pages as it maps the file; returns where a cut page header starts, or -1. */
function walk(b: Uint8Array, B: Builder, out: Page[]) {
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


  // RFC 3533 §6: header_type_flag
  const PAGE_BITS = [
    { at: 0, name: t('Continued packet', 'Devam eden paket'), desc: t('The first packet on this page continues one from the previous page.', 'Bu sayfadaki ilk paket önceki sayfadakinin devamıdır.') },
    { at: 1, name: 'BOS', desc: t('Beginning of stream: the first page of a logical stream.', 'Akış başı: mantıksal bir akışın ilk sayfası.') },
    { at: 2, name: 'EOS', desc: t('End of stream: the last page of a logical stream.', 'Akış sonu: mantıksal bir akışın son sayfası.') },
  ];
  /** Streams that began (BOS) and have not ended (EOS) yet. */
  const open = new Set<number>();
  /** Per stream: the packets that are complete, and whether the last one goes on in the next page. */
  const packets = new Map<number, { done: number; split: boolean }>();
  let p = 0;
  for (let pages = 0; p < b.length && pages < MAX_PAGES; pages++) {
    if (!at(b, p, 'OggS')) {
      // resync: skip to the next capture pattern; the skipped bytes stay unmapped
      let q = b.indexOf(0x4f, p + 1);
      while (q >= 0 && !at(b, q, 'OggS')) q = b.indexOf(0x4f, q + 1);
      if (q < 0) return -1;
      p = q;
    }
    if (p + 27 > b.length) {
      B.group(t('Truncated page', 'Kesik sayfa'));
      B.add(p, b.length - p, 'dat', t('Partial page header', 'Yarım sayfa başlığı'), by(b.length - p));
      B.short(b.length);
      return p;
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
    const pk = packets.get(serial) ?? { done: 0, split: false };
    if (Number(h.f) & 2) pk.done = 0;
    for (let i = p + 27; i < d && i < b.length; i++) if (b[i]! < 255) pk.done++;
    if (n && d <= b.length) pk.split = b[d - 1] === 255;
    packets.set(serial, pk);
    const c = r.u32(p + 22);
    const ok = whole && oggCrc(b, p, end) === c;
    B.add(p + 22, 4, 'chk', 'CRC-32', hx(c) + (!whole ? t(' · page truncated', ' · sayfa kesik') : ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t(
      'CRC-32 (polynomial 0x04C11DB7, not reflected) over the whole page with this field set to zero. This site recomputes and compares it.',
      'Bu alan sıfır sayılarak tüm sayfa üzerinden hesaplanan CRC-32 (polinom 0x04C11DB7, yansıtmasız). Bu site yeniden hesaplayıp karşılaştırır.',
    ));
    if (whole && !ok) B.bad();
    out.push({ p, f: Number(h.f), g: r.big(p + 6), s: serial, q: seqNo, n, L, ok, whole });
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
          B.add(stop, z - stop, 'dat', name, by(z - stop) + (stop === q && done && !(k === 0 && first) && codecs.get(serial) === 'Opus' ? ' · ' + toc(t, b[q]!) : ''), stop > q ? t('Rest of the codec header.', 'Codec başlığının geri kalanı.') : t('Codec data: one compressed audio or video packet, or part of one.', 'Codec verisi: bir sıkıştırılmış ses ya da video paketi veya bir parçası.'));
        }
        q += size;
        size = 0;
        k++;
      }
    }
    if (q < end) B.add(q, end - q, 'dat', t('Packets', 'Paketler'), by(end - q));
    p = end;
    if (!whole) {
      B.short(b.length);
      return -1;
    }
  }
  // a stream that began but never sent its EOS page: an encoder that did not set the flag, when every packet is whole and data follows the headers; else a cut at a page boundary
  if (p >= b.length && open.size) B.short(b.length, [...open].every((s) => !packets.get(s)!.split && packets.get(s)!.done > (HEADERS[codecs.get(s) ?? ''] ?? Infinity)));
  if (p < b.length) {
    B.group(t('Remaining pages', 'Kalan sayfalar'));
    B.add(p, b.length - p, 'dat', t('Not listed', 'Listelenmedi'), by(b.length - p), t('Pages after the page limit of this viewer.', 'Bu görüntüleyicinin sayfa sınırından sonraki sayfalar.'));
  }
  return -1;
}

/** Header packets each codec sends before its data. shortcut: Ogg FLAC can send more than 2, upgrade by reading the count in its first packet. */
const HEADERS: Record<string, number> = { Opus: 2, Vorbis: 3, FLAC: 2, Theora: 3, Speex: 2 };

/** Header packets after the first that the tour describes one by one before it sums up the rest. */
const TOUR_HEADERS = 4;
/** Packets of the stream the tour looks through for the first audio packet. */
const TOUR_PACKETS = 64;
const NO_GRANULE = 0xffffffffffffffffn;
/** Granule positions are signed: from here up they are −1 (no packet ends on the page) or invalid. */
const SIGNED = 1n << 63n;
const FLAC_BLOCKS = ['STREAMINFO', 'PADDING', 'APPLICATION', 'SEEKTABLE', 'VORBIS_COMMENT', 'CUESHEET', 'PICTURE'];

/** A packet of one stream: it runs from `o` to `z` in the file (page headers between its pieces included); `f1` of its `size` bytes lie on its first page, pages `a` to `e`. */
interface Packet { o: number; z: number; size: number; f1: number; done: boolean; cut: boolean; a: number; e: number }

export function ogg(b: Uint8Array, B: Builder) {
  const pages: Page[] = [];
  tour(b, B, pages, walk(b, B, pages));
}

/** Records how a player opens the stream: the first page, the codec headers, the first audio packet, then the last page for the length. */
function tour(b: Uint8Array, B: Builder, pages: Page[], cut: number) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number | bigint) => t(x.toLocaleString('en'), x.toLocaleString('tr')).replace('-', '−');
  const real = (x: number) => { const s = String(Number(x.toPrecision(4))).replace(/^-/, '−'); return t(s, s.replace('.', ',')); };
  const eq = (x: number) => `${Number(x.toPrecision(4)) === x ? '=' : '≈'} ${real(x)}`;
  const and = (a: string[]) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + t(' and ', ' ve ') + a.at(-1));
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => H2[x]).join(' ');
  const text = (o: number, n: number) => `“${r.utf(o, Math.min(n, 60)).replace(/[\u0000-\u001f\u007f]/g, '.')}${n > 60 ? '…' : ''}”`;
  const chs = (n: number) => t(`${n} channel${n === 1 ? '' : 's'}`, `${n} kanal`);
  /** “1 more page”, “3 more pages”; Turkish “1 sayfa daha”. */
  const more = (n: number) => t(`${num(n)} more page${n === 1 ? '' : 's'}`, `${num(n)} sayfa daha`);
  const end = (g: Page) => g.p + 27 + g.n + g.L;
  const gran = (g: bigint) => (g === NO_GRANULE ? t('−1 (no packet ends on it)', '−1 (bu sayfada biten paket yok)') : num(g));
  const flags = (f: number) => {
    const a = [f & 1 ? t('continued packet', 'devam eden paket') : '', f & 2 ? 'BOS' : '', f & 4 ? 'EOS' : ''].filter(Boolean);
    return hx(f) + (a.length ? ` (${a.join(', ')})` : '');
  };

  if (!pages.length) {
    if (cut >= 0) B.step(cut, len - cut, t(`“OggS” is at ${hx(cut)}, but a page header needs 27 bytes and only ${size(t, len - cut)} remain, so there is no page to read.`, `“OggS” ${hx(cut)} konumunda, ama sayfa başlığı 27 byte gerektiriyor ve yalnızca ${size(t, len - cut)} kalıyor; okunacak sayfa yok.`));
    else B.step(0, Math.min(4, len), t('Look for the capture pattern “OggS”: it is nowhere in the file, so there is no page to read.', '“OggS” yakalama desenini ara: dosyanın hiçbir yerinde yok, okunacak sayfa da yok.'));
    return;
  }

  /** The lacing table of a page read as packet sizes, and the page size it gives. */
  const lacing = (g: Page) => {
    const T = 27 + g.n + g.L;
    if (!g.n) return t(`It has no lacing values, so it carries no data: the next page starts at ${hx(g.p)} + 27 = ${hx(g.p + 27)}.`, `Segment değeri yok, yani veri taşımıyor: bir sonraki sayfa ${hx(g.p)} + 27 = ${hx(g.p + 27)} konumunda başlar.`);
    if (g.p + 27 + g.n > len) return t(`The ${g.n} lacing values need ${size(t, g.n)}, but the file ends after ${num(len - g.p - 27)} of them, so the page cannot be read.`, `${g.n} segment değeri ${size(t, g.n)} gerektiriyor, ama dosya bunların ${num(len - g.p - 27)} tanesinden sonra bitiyor; sayfa okunamaz.`);
    const list: string[] = [];
    let cnt = 0, k = 0, z = 0;
    for (let i = g.p + 27; i < g.p + 27 + g.n; i++) {
      const v = b[i]!;
      z += v;
      if (v === 255) { k++; continue; }
      if (list.length < 4) list.push(k ? `255 × ${k} + ${v} = ${num(z)}` : String(v));
      cnt++;
      k = z = 0;
    }
    const more = cnt > list.length;
    const s = [
      g.n === 1 ? t('Read the one lacing value.', 'Tek segment değerini oku.') : t(`Read the ${g.n} lacing values.`, `${g.n} segment değerini oku.`),
      g.f & 1 ? t('The first bytes continue the packet left open on the previous page.', 'İlk byte’lar önceki sayfada açık kalan paketi sürdürür.') : '',
      cnt ? t(`A value below 255 ends a packet, so the page holds ${cnt} packet${cnt === 1 ? '' : 's'}${more ? `; the first ${list.length} are` : ' of'} ${and(list)} bytes.`, `255’ten küçük bir değer paketi bitirir; buna göre ${cnt} paket var${more ? `, ilk ${list.length} tanesi` : ':'} ${and(list)} byte.`) : '',
      k ? t(`${cnt ? `The last ${k === 1 ? 'value is' : `${k} values are`}` : 'All are'} 255, so 255 × ${k} = ${num(z)} bytes of a packet continue on the next page.`, `${cnt ? `Son ${k} değer` : 'Hepsi'} 255; yani bir paketin 255 × ${k} = ${num(z)} byte’ı sonraki sayfada sürüyor.`) : '',
      t(`Page size: 27 + ${g.n} + ${num(g.L)} = ${num(T)} bytes, so the next page starts at ${hx(g.p + T)}`, `Sayfa boyutu: 27 + ${g.n} + ${num(g.L)} = ${num(T)} byte; bir sonraki sayfa ${hx(g.p + T)} konumunda başlar`)
        + (g.p + T === len ? t(', the end of the file.', '; burası dosyanın sonu.') : g.p + T > len ? t(`, past the end of the file at ${hx(len)}: the page is cut short.`, `; ama dosya ${hx(len)} konumunda bitiyor, sayfa kesik.`) : '.'),
    ];
    return s.filter(Boolean).join(' ');
  };

  const shown = new Set<number>();
  /** One step for a page the tour reaches: its header and lacing table. */
  const page = (i: number) => {
    if (shown.has(i)) return;
    shown.add(i);
    const g = pages[i]!;
    const crc = g.ok ? t(', CRC valid', ', CRC doğru') : g.whole ? t(', CRC does not match', ', CRC uyuşmuyor') : '';
    B.step(g.p, 27 + g.n, t(`Page ${num(g.q)} at ${hx(g.p)}: header type ${flags(g.f)}, granule position ${gran(g.g)}${crc}. `, `${hx(g.p)} konumundaki ${num(g.q)} numaralı sayfa: başlık türü ${flags(g.f)}, granül konumu ${gran(g.g)}${crc}. `) + lacing(g));
  };

  const P0 = pages[0]!;
  const s0 = P0.s;
  if (P0.p > 0) B.step(0, Math.min(4, P0.p), t(`The file does not start with “OggS”. A reader scans forward for the capture pattern and finds it at ${hx(P0.p)}, skipping ${size(t, P0.p)}.`, `Dosya “OggS” ile başlamıyor. Okuyucu yakalama desenini ileriye doğru arar ve ${hx(P0.p)} konumunda bulur; önündeki ${size(t, P0.p)} atlanır.`));
  const v = b[P0.p + 4]!;
  B.step(P0.p, 27, t(
    `Read the 27-byte page header at ${hx(P0.p)}: “OggS”, version ${v}, header type ${flags(P0.f)}, granule position ${gran(P0.g)}, serial ${hx(s0)}, page sequence ${num(P0.q)}, then ${P0.n} lacing value${P0.n === 1 ? '' : 's'}.`,
    `${hx(P0.p)} konumundaki 27 byte’lık sayfa başlığını oku: “OggS”, sürüm ${v}, başlık türü ${flags(P0.f)}, granül konumu ${gran(P0.g)}, seri numarası ${hx(s0)}, sayfa sıra numarası ${num(P0.q)}; ardından ${P0.n} segment değeri gelir.`,
  ) + (v ? t(` Version ${v} is not 0; libogg rejects such pages.`, ` Sürüm ${v}, 0 değil; libogg böyle sayfaları reddeder.`) : '')
    + (P0.f & 2 ? '' : t(' The BOS flag is not set, although the first page of a stream must have it.', ' BOS bayrağı açık değil, oysa bir akışın ilk sayfasında açık olmalı.'))
    + (P0.ok ? t(' Recompute the CRC-32 over the whole page with its own 4 bytes as zero: it matches.', ' CRC-32’yi, kendi 4 byte’ı sıfır sayılarak tüm sayfa üzerinden yeniden hesapla: değer tutuyor.')
      : P0.whole ? t(' Recompute the CRC-32 over the whole page with its own 4 bytes as zero: it does not match, so libogg would drop the page as damaged; this tour reads on.', ' CRC-32’yi, kendi 4 byte’ı sıfır sayılarak tüm sayfa üzerinden yeniden hesapla: değer tutmuyor; libogg sayfayı bozuk sayıp atar, bu tur ise okumayı sürdürür.')
        : t(' The page runs past the end of the file, so its CRC-32 cannot be checked.', ' Sayfa dosya sonunu aşıyor; CRC-32’si denetlenemez.')));
  shown.add(0);
  if (P0.n) B.step(P0.p + 27, P0.n, lacing(P0));

  /** Splits the pages of stream `s` into packets, joining pieces across pages, up to `max` packets. */
  const packets = (s: number, max: number) => {
    const out: Packet[] = [];
    let cur: Packet | undefined;
    for (let i = 0; i < pages.length && out.length < max; i++) {
      const g = pages[i]!;
      if (g.s !== s) continue;
      // a packet left open is lost when the next page does not continue it; a continuation with nothing open is dropped
      if (!(g.f & 1)) cur = undefined;
      let skip = !!(g.f & 1) && !cur;
      let q = g.p + 27 + g.n;
      for (let j = g.p + 27; j < g.p + 27 + g.n && j < len && out.length < max; j++) {
        const x = b[j]!;
        if (!skip) {
          cur ??= { o: q, z: q, size: 0, f1: 0, done: false, cut: false, a: i, e: i };
          cur.size += x;
          if (cur.a === i) cur.f1 += x;
          cur.z = Math.min(q + x, len);
          cur.e = i;
          if (q + x > len) cur.cut = true;
        }
        q += x;
        if (x < 255) {
          if (!skip) out.push({ ...cur!, done: true });
          cur = undefined;
          skip = false;
        }
      }
      if (cur && g.p + 27 + g.n > len) cur.cut = true;
      if (!g.whole) break;
    }
    if (cur && out.length < max) out.push(cur);
    return out;
  };
  const list = packets(s0, TOUR_PACKETS);
  const P = list[0];
  if (!P || P.o >= len) {
    B.step(P0.p, 27, P ? t('The file ends before the data of the first packet, so there is no codec header to read.', 'Dosya ilk paketin verisinden önce bitiyor; okunacak codec başlığı yok.') : t('The stream has no packet data, so there is no codec header to read.', 'Akışta paket verisi yok; okunacak codec başlığı da yok.'));
    return;
  }
  const avail = (x: Packet) => Math.max(0, Math.min(x.f1, len - x.o));
  /** Samples at 48 kHz in an Opus packet (RFC 6716 §3.1–3.2), or NaN when the bytes that say it are not on its first page. */
  const opusLen = (x: Packet) => {
    const n = avail(x), c = b[x.o]! >> 3, code = b[x.o]! & 3;
    if (!n || (code === 3 && n < 2)) return NaN;
    return (c < 12 ? [480, 960, 1920, 2880][c & 3]! : c < 16 ? [480, 960][c & 1]! : [120, 240, 480, 960][c & 3]!) * (code === 0 ? 1 : code < 3 ? 2 : b[x.o + 1]! & 63);
  };
  const o = P.o, n = avail(P);
  const first = t('The first packet of the stream names the codec: ', 'Akışın ilk paketi codec’i adlandırır: ');
  const codec = at(b, o, 'OpusHead') ? 'Opus' : b[o] === 1 && at(b, o + 1, 'vorbis') ? 'Vorbis' : at(b, o, '\x7fFLAC') ? 'FLAC' : '';
  const need = codec === 'Opus' ? 19 : codec === 'Vorbis' ? 30 : 51;
  let ps = -1, rate = 0;
  if (codec && n < need) {
    B.step(o, Math.max(1, n), t(
      `The first packet of the stream starts with the ${codec} magic, but this page holds only ${size(t, n)} of the ${need} its header needs${P.cut ? '; the file ends inside it' : ''}. A player cannot set up the decoder.`,
      `Akışın ilk paketi ${codec} imzasıyla başlıyor, ama bu sayfada başlığın gerektirdiği ${need} byte’ın yalnızca ${num(n)} tanesi var${P.cut ? '; dosya paketin içinde bitiyor' : ''}. Oynatıcı çözücüyü kuramaz.`,
    ));
    return;
  }
  if (codec === 'Opus') {
    ps = r.u16(o + 10);
    const gain = real(((r.u16(o + 16) << 16) >> 16) / 256);
    B.step(o, 19, first + t(
      `“OpusHead” means Opus. Version ${b[o + 8]}, ${chs(b[o + 9]!)}, pre-skip ${num(ps)} samples, input rate ${num(r.u32(o + 12))} Hz (for information only: Opus counts its granule positions at 48 kHz whatever the input rate), output gain ${gain} dB, mapping family ${b[o + 18]}.`,
      `“OpusHead” Opus demektir. Sürüm ${b[o + 8]}, ${chs(b[o + 9]!)}, ön atlama ${num(ps)} örnek, giriş hızı ${num(r.u32(o + 12))} Hz (yalnızca bilgi amaçlı: Opus granül konumlarını giriş hızından bağımsız olarak 48 kHz’e göre sayar), çıkış kazancı ${gain} dB, eşleme ailesi ${b[o + 18]}.`,
    ));
  } else if (codec === 'Vorbis') {
    rate = r.u32(o + 12);
    const br = (x: number) => ((x | 0) > 0 ? `${num(x | 0)} bit/s` : t('unset', 'ayarsız'));
    const bs = b[o + 28]!;
    B.step(o, 30, first + t(
      `01 “vorbis” is a Vorbis identification header. Version ${num(r.u32(o + 7))}, ${chs(b[o + 11]!)}, ${num(rate)} Hz, bit rates (maximum, nominal, minimum) ${br(r.u32(o + 16))}, ${br(r.u32(o + 20))}, ${br(r.u32(o + 24))}, block sizes ${num(1 << (bs & 15))} and ${num(1 << (bs >> 4))} samples.`,
      `01 “vorbis” bir Vorbis kimlik başlığıdır. Sürüm ${num(r.u32(o + 7))}, ${chs(b[o + 11]!)}, ${num(rate)} Hz; bit hızları (en yüksek, nominal, en düşük) ${br(r.u32(o + 16))}, ${br(r.u32(o + 20))}, ${br(r.u32(o + 24))}; blok boyutları ${num(1 << (bs & 15))} ve ${num(1 << (bs >> 4))} örnek.`,
    ));
  } else if (codec === 'FLAC') {
    if (!at(b, o + 9, 'fLaC') || (b[o + 13]! & 0x7f) !== 0) {
      B.step(o, n, t('The first packet of the stream starts with 7F “FLAC”, but “fLaC” and a STREAMINFO block do not follow it as they must, so a player cannot learn the stream format.', 'Akışın ilk paketi 7F “FLAC” ile başlıyor, ama ardından gelmesi gereken “fLaC” ve STREAMINFO bloğu yok; oynatıcı akışın biçimini öğrenemez.'));
      return;
    }
    const nh = (b[o + 7]! << 8) | b[o + 8]!;
    const x = o + 27;
    rate = (b[x]! << 12) | (b[x + 1]! << 4) | (b[x + 2]! >> 4);
    const bps = (((b[x + 2]! & 1) << 4) | (b[x + 3]! >> 4)) + 1;
    const total = (b[x + 3]! & 15) * 2 ** 32 + new DataView(b.buffer, b.byteOffset).getUint32(x + 4);
    B.step(o, 51, first + t(
      `7F “FLAC” is FLAC in Ogg, mapping version ${b[o + 5]}.${b[o + 6]}, ${nh ? `${num(nh)} more header packet${nh === 1 ? '' : 's'}` : 'number of header packets not given'}. After “fLaC” comes the STREAMINFO block: ${num(rate)} Hz, ${chs(((b[x + 2]! >> 1) & 7) + 1)}, ${bps} bits per sample, ${total ? `${num(total)} samples in all` : 'total samples not stored'}.`,
      `7F “FLAC”, Ogg içinde FLAC demektir; eşleme sürümü ${b[o + 5]}.${b[o + 6]}, ${nh ? `${num(nh)} başlık paketi daha` : 'başlık paketi sayısı verilmemiş'}. “fLaC” imzasından sonra STREAMINFO bloğu gelir: ${num(rate)} Hz, ${chs(((b[x + 2]! >> 1) & 7) + 1)}, örnek başına ${bps} bit, ${total ? `toplam ${num(total)} örnek` : 'toplam örnek sayısı yazılmamış'}.`,
    ));
  } else {
    const name = at(b, o, '\x80theora') ? 'Theora' : at(b, o, 'Speex   ') ? 'Speex' : '';
    B.step(o, Math.max(1, Math.min(n, 8)), first + t(
      `it starts with ${hex(o, Math.min(n, 8)) || 'no bytes'}${name ? `, the ${name} magic` : ''}. This tour does not decode this codec, so it goes on to the last page.`,
      `${hex(o, Math.min(n, 8)) || 'hiçbir byte'} ile başlıyor${name ? `; bu ${name} imzası` : ''}. Bu tur bu codec’i çözmez, doğrudan son sayfaya geçer.`,
    ));
  }

  const other = pages.find((g) => g.s !== s0);
  // a BOS page after the first stream’s EOS starts the next link of a chain, played after it rather than beside it
  const chained = !!other && !!(other.f & 2) && pages.some((g) => g.s === s0 && g.f & 4 && g.p < other.p);
  const k = new Set(pages.map((g) => g.s)).size;
  if (other && !chained) {
    B.step(other.p, 27, t(
      `The page at ${hx(other.p)} has serial ${hx(other.s)}${other.f & 2 ? ' and the BOS flag' : ''}: this file holds ${k} logical streams. A player picks the stream it can play and reads only that serial’s pages; this tour follows serial ${hx(s0)}.`,
      `${hx(other.p)} konumundaki sayfanın seri numarası ${hx(other.s)}${other.f & 2 ? ' ve BOS bayrağı açık' : ''}: bu dosyada ${k} mantıksal akış var. Oynatıcı çalabildiği akışı seçer ve yalnızca o seri numaralı sayfaları okur; bu tur ${hx(s0)} seri numarasını izler.`,
    ));
  }

  // the packets before the first audio packet: Opus and Vorbis fix their count, FLAC metadata blocks run until a frame's 0xFF sync byte
  let h = codec === 'Opus' ? 2 : codec === 'Vorbis' ? 3 : 1;
  if (codec === 'FLAC') while (h < list.length && b[list[h]!.o] !== 0xff) h++;
  const tail = pages.filter((x) => x.s === s0).at(-1)!;
  const stop = (i: number) => {
    B.step(tail.p, 27, t(`The stream ends before header packet ${i + 1}, so a player cannot set up the decoder.`, `Akış ${i + 1}. başlık paketinden önce bitiyor; oynatıcı çözücüyü kuramaz.`));
  };
  for (let i = 1; codec && i < h; i++) {
    const x = list[i];
    if (!x) return stop(i);
    if (i > TOUR_HEADERS) {
      B.step(x.o, list[h - 1]!.z - x.o, t(`${h - i} more header packets follow, up to ${hx(list[h - 1]!.z)}.`, `${hx(list[h - 1]!.z)} konumuna kadar ${h - i} başlık paketi daha gelir.`));
      break;
    }
    page(x.a);
    const head = t(`Header packet ${i + 1} at ${hx(x.o)}, ${size(t, x.size)}: `, `${hx(x.o)} konumundaki ${i + 1}. başlık paketi, ${size(t, x.size)}: `);
    const span = x.e > x.a ? t(` It goes on over ${more(x.e - x.a)} to ${hx(x.z)}; a reader joins the pieces before decoding it.`, ` Paket ${more(x.e - x.a)} sürüp ${hx(x.z)} konumunda biter; okuyucu çözmeden önce parçaları birleştirir.`) : '';
    if (x.cut || !x.done) {
      B.step(x.o, Math.max(1, x.z - x.o), head + (x.cut ? t('the file ends inside it', 'dosya bu paketin içinde bitiyor') : t('it goes on past the last page of this stream', 'bu akışın son sayfasından sonra da sürüyor')) + t(', so a player cannot finish setting up the decoder.', '; oynatıcı çözücüyü kurmayı tamamlayamaz.'));
      return;
    }
    const e = x.o + avail(x);
    const tags = (c: number) => {
      const vl = c + 4 <= e ? r.u32(c) : -1;
      if (vl < 0 || c + 8 + vl > e) return x.e > x.a ? t('its vendor and comment fields cross onto the next page', 'üretici ve yorum alanları sonraki sayfaya taşıyor') : t('its vendor and comment fields do not fit in the packet', 'üretici ve yorum alanları pakete sığmıyor');
      const m = r.u32(c + 4 + vl);
      return t(`vendor ${text(c + 4, vl)}, ${num(m)} comment${m === 1 ? '' : 's'}`, `üretici ${text(c + 4, vl)}, ${num(m)} yorum`);
    };
    const want = codec === 'Opus' ? 'OpusTags' : codec === 'Vorbis' ? (i === 1 ? '\x03vorbis' : '\x05vorbis') : '';
    if (want && !(at(b, x.o, want) && e >= x.o + want.length)) {
      const exp = codec === 'Opus' ? '“OpusTags”' : `0${i === 1 ? 3 : 5} “vorbis”`;
      B.step(x.o, Math.max(1, x.z - x.o), t(`Header packet ${i + 1} at ${hx(x.o)} should start with ${exp} but starts with ${hex(x.o, Math.min(8, e - x.o)) || 'no bytes'}, so a player rejects the stream here.`, `${hx(x.o)} konumundaki ${i + 1}. başlık paketi ${exp} ile başlamalıydı ama ${hex(x.o, Math.min(8, e - x.o)) || 'hiçbir byte'} ile başlıyor; oynatıcı akışı burada reddeder.`));
      return;
    }
    let say: string;
    if (codec === 'Opus') say = t(`“OpusTags”, ${tags(x.o + 8)}. A player shows the comments as tags; the decoder does not need them.`, `“OpusTags”, ${tags(x.o + 8)}. Oynatıcı yorumları etiket olarak gösterir; çözücünün bunlara ihtiyacı yoktur.`);
    else if (codec === 'Vorbis' && i === 1) say = t(`type 3, the Vorbis comment header, with ${tags(x.o + 7)}.`, `tür 3, Vorbis yorum başlığı; ${tags(x.o + 7)}.`);
    else if (codec === 'Vorbis') say = t('type 5, the setup header with the codebooks, floors, residues and modes. The decoder needs all of it before the first audio packet.', 'tür 5, kod kitaplarını, floor, residue ve modları taşıyan kurulum başlığı. Çözücü ilk ses paketinden önce bunun tamamına ihtiyaç duyar.');
    else if (e < x.o + 4) say = t(`only ${size(t, e - x.o)}, too short for a FLAC metadata block header.`, `yalnızca ${size(t, e - x.o)}; FLAC meta veri bloğu başlığı için çok kısa.`);
    else {
      const ty = b[x.o]! & 0x7f, bl = (b[x.o + 1]! << 16) | (b[x.o + 2]! << 8) | b[x.o + 3]!;
      const nm = FLAC_BLOCKS[ty] ? ` (${FLAC_BLOCKS[ty]})` : '';
      say = t(`FLAC metadata block type ${ty}${nm}, ${size(t, bl)} long${b[x.o]! & 0x80 ? ', marked as the last metadata block' : ''}${ty === 4 ? `, with ${tags(x.o + 4)}` : ''}.`, `FLAC meta veri bloğu, tür ${ty}${nm}, ${size(t, bl)} uzunluğunda${b[x.o]! & 0x80 ? ', son meta veri bloğu olarak işaretli' : ''}${ty === 4 ? `; ${tags(x.o + 4)}` : ''}.`);
    }
    B.step(x.o, Math.max(1, x.z - x.o), head + say + span);
  }

  const A = codec ? list[h] : undefined;
  if (A) {
    page(A.a);
    const n = avail(A), x = b[A.o]!;
    const head = t(`Decode the first audio packet at ${hx(A.o)}, ${size(t, A.size)}`, `${hx(A.o)} konumundaki ilk ses paketini çöz, ${size(t, A.size)}`);
    let say = '';
    if (!n) say = t('. It holds no bytes on this page.', '. Bu sayfada hiçbir byte’ı yok.');
    else if (codec === 'Opus') say = t(`. Its first byte says how it was coded: ${toc(t, x)}.`, `. İlk byte’ı nasıl kodlandığını söyler: ${toc(t, x)}.`);
    else if (codec === 'Vorbis') say = x & 1 ? t('. Its lowest bit is 1, which marks a header, not audio, so the decoder rejects it.', '. En düşük biti 1; bu bir ses paketini değil, başlığı gösterir, çözücü onu reddeder.') : t('. Its lowest bit is 0, which marks an audio packet; the bits after it pick the mode.', '. En düşük biti 0; bu bir ses paketini gösterir, ardından gelen bitler modu seçer.');
    else if (n > 1 && (b[A.o + 1]! & 0xfe) === 0xf8) say = t(`: a FLAC frame. It starts with the sync code ${hex(A.o, 2)}, ${b[A.o + 1]! & 1 ? 'variable' : 'fixed'} block size.`, `: bir FLAC çerçevesi. ${hex(A.o, 2)} eşleme koduyla başlar; blok boyutu ${b[A.o + 1]! & 1 ? 'değişken' : 'sabit'}.`);
    else say = t(`. It starts with ${hex(A.o, Math.min(n, 2))}, not the FF F8 or FF F9 sync code a FLAC frame begins with.`, `. ${hex(A.o, Math.min(n, 2))} ile başlıyor; bu, FLAC çerçevesinin başladığı FF F8 ya da FF F9 eşleme kodu değil.`);
    B.step(A.o, Math.max(1, A.z - A.o), head + say + (A.cut ? t(' The file ends inside it.', ' Dosya bu paketin içinde bitiyor.') : ''));
  }

  const lastListed = end(pages.at(-1)!);
  const capped = pages.length >= MAX_PAGES && lastListed < len;
  let Li = -1;
  for (let i = pages.length - 1; i >= 0 && Li < 0; i--) if (pages[i]!.s === s0 && pages[i]!.whole && pages[i]!.ok && pages[i]!.g < SIGNED) Li = i;
  const from = Math.max(...shown) + 1;
  const rest = pages.map((g, i) => (i >= from && (capped || i < Li) && g.s === s0 ? i : -1)).filter((i) => i >= 0);
  if (rest.length) {
    const a = pages[rest[0]!]!.p, z = Math.min(end(pages[rest.at(-1)!]!), len);
    B.step(a, z - a, t(`Go on decoding page by page: ${more(rest.length)} of serial ${hx(s0)} ${rest.length === 1 ? 'lies' : 'lie'} between ${hx(a)} and ${hx(z)}, each 27 + segments + payload bytes long.`, `Sayfa sayfa çözmeyi sürdür: ${hx(a)} ile ${hx(z)} arasında seri numarası ${hx(s0)} olan akışın ${num(rest.length)} sayfası daha var; her biri 27 + segment sayısı + veri byte’ı uzunluğunda.`));
  }
  if (capped) {
    B.step(lastListed, len - lastListed, t(`This viewer lists only the first ${num(MAX_PAGES)} pages, so this tour cannot reach the last one. A player finds the length by seeking to the end of the file and reading the last page’s granule position.`, `Bu görüntüleyici yalnızca ilk ${num(MAX_PAGES)} sayfayı listeler; bu tur son sayfaya ulaşamaz. Oynatıcı süreyi, dosyanın sonuna gidip son sayfanın granül konumunu okuyarak bulur.`));
    return;
  }

  const notes: string[] = [];
  if (codec && !A) notes.push(list.length >= TOUR_PACKETS ? t(`This tour looks at the first ${TOUR_PACKETS} packets and finds no audio among them.`, `Bu tur ilk ${TOUR_PACKETS} pakete bakar ve aralarında ses bulamaz.`) : t('No audio packet follows the headers.', 'Başlıklardan sonra ses paketi gelmiyor.'));
  if (Li < 0) {
    notes.push(t(`No page of serial ${hx(s0)} is complete, passes its CRC and has a usable granule position, so a player cannot work out the length.`, `Seri numarası ${hx(s0)} olan akışın tam olan, CRC’den geçen ve kullanılabilir granül konumu taşıyan hiçbir sayfası yok; oynatıcı süreyi hesaplayamaz.`));
    B.step(tail.p, 27, notes.join(' '));
    return;
  }
  const L = pages[Li]!;
  const G = L.g;
  // playback starts at the first audio page’s granule minus the samples of the packets that end on it (RFC 7845 §4.5; vorbisfile does the same)
  let start: bigint | undefined, fs = 0;
  const F = A?.done ? pages[A.e]! : undefined;
  if (A && F?.ok && F.g < SIGNED) {
    const on = list.slice(h).filter((x) => x.done && x.e === A.e);
    if (codec === 'Opus' && (list.length < TOUR_PACKETS || list.at(-1)!.e > A.e)) {
      fs = on.reduce((s, x) => s + opusLen(x), 0);
      if (fs === fs) start = F.g > BigInt(fs) ? F.g - BigInt(fs) : 0n;
    }
    // each Vorbis packet after the first gives at least half a short block, so a granule this small leaves no room for a later start
    if (codec === 'Vorbis' && F.g <= BigInt(Math.floor(((on.length - 1) * (1 << (b[o + 28]! & 15))) / 2))) start = 0n;
  }
  // a FLAC frame header carries its frame or sample number; 0 means the stream starts at sample 0
  if (codec === 'FLAC' && A && avail(A) > 4 && b[A.o + 4] === 0) start = 0n;
  const from0 = start === undefined && codec ? t(' This assumes the stream starts at sample 0; its first audio page does not show where it starts.', ' Bu, akışın 0. örnekten başladığını varsayar; ilk ses sayfası nereden başladığını göstermiyor.') : '';
  let dur: string;
  if (codec === 'Opus') {
    const s = start ?? 0n, cut = s + BigInt(ps), minus = s ? `${num(s)} − ` : '';
    dur = (s ? t(`The first audio page at ${hx(F!.p)} has granule position ${num(F!.g)}, but its packets hold ${num(fs)} samples, so the stream starts at sample ${num(s)}. `, `${hx(F!.p)} konumundaki ilk ses sayfasının granül konumu ${num(F!.g)}, ama paketleri ${num(fs)} örnek taşıyor; akış ${num(s)}. örnekten başlıyor. `) : '')
      + (G > cut ? t(`Opus counts it at 48 kHz, so the duration is (${num(G)} − ${minus}${num(ps)}) / ${num(48000)} ${eq(Number(G - cut) / 48000)} s.`, `Opus bunu 48 kHz’de sayar; süre (${num(G)} − ${minus}${num(ps)}) / ${num(48000)} ${eq(Number(G - cut) / 48000)} saniye.`)
        : s ? t(`That leaves no more than the pre-skip of ${num(ps)}, so there is nothing to play.`, `Geriye ${num(ps)} örneklik ön atlamadan fazlası kalmıyor; çalınacak bir şey yok.`)
          : t(`That is not more than the pre-skip of ${num(ps)}, so there is nothing to play.`, `Bu, ${num(ps)} örneklik ön atlamadan fazla değil; çalınacak bir şey yok.`));
  }
  else if (codec === 'Vorbis' || codec === 'FLAC') dur = rate ? t(`It counts samples, so the duration is ${num(G)} / ${num(rate)} ${eq(Number(G) / rate)} s.`, `Granül örnek sayısıdır; süre ${num(G)} / ${num(rate)} ${eq(Number(G) / rate)} saniye.`)
    : t('The header gives a sample rate of 0, so the granule cannot be turned into seconds.', 'Başlık örnekleme hızını 0 veriyor; granül saniyeye çevrilemez.');
  else dur = t('This tour does not know what this codec counts in the granule, so it gives no duration.', 'Bu tur bu codec’in granülde neyi saydığını bilmiyor; süre vermez.');
  notes.push((chained
    ? t(`To show the length of this first link, a player finds the last page of serial ${hx(s0)}`, `Bu ilk halkanın süresini göstermek için oynatıcı seri numarası ${hx(s0)} olan akışın son sayfasını bulur`)
    : t(`To show the length, a player seeks to the end of the file and finds the last page of serial ${hx(s0)}`, `Süreyi göstermek için oynatıcı dosyanın sonuna gider ve seri numarası ${hx(s0)} olan akışın son sayfasını bulur`)) + t(
    `: the page at ${hx(L.p)}${shown.has(Li) ? ', read above' : ''}. Its granule position is ${num(G)}. ${dur}${from0}`,
    `: ${shown.has(Li) ? 'yukarıda okunan, ' : ''}${hx(L.p)} konumundaki sayfa. Granül konumu ${num(G)}. ${dur}${from0}`,
  ));
  if (!(L.f & 4)) notes.push(t('This page lacks the EOS flag: the stream may have been cut short, or its encoder did not set the flag.', 'Bu sayfada EOS bayrağı yok: akış yarıda kesilmiş ya da kodlayıcı bayrağı koymamış olabilir.'));
  const later = pages.slice(Li + 1).filter((g) => g.s === s0).length;
  if (later) notes.push(later === 1
    ? t('The player passes over the page of this stream after it: that page is cut short, fails the CRC or has no usable granule position.', 'Oynatıcı bu akışın ondan sonraki sayfasını atlar: o sayfa ya kesik ya CRC’den geçmiyor ya da kullanılabilir bir granül konumu taşımıyor.')
    : t(`The player passes over the ${num(later)} pages of this stream after it: each is cut short, fails the CRC or has no usable granule position.`, `Oynatıcı bu akışın ondan sonraki ${num(later)} sayfasını atlar: her biri ya kesik ya CRC’den geçmiyor ya da kullanılabilir bir granül konumu taşımıyor.`));
  let junk = cut < 0 ? Math.max(0, len - lastListed) : 0;
  for (let i = 1; i < pages.length; i++) junk += pages[i]!.p - end(pages[i - 1]!);
  if (junk) notes.push(t(`After the first page, ${size(t, junk)} of the file lie outside any page; a reader skips them while it looks for “OggS”.`, `İlk sayfadan sonra dosyanın ${size(t, junk)}’ı hiçbir sayfaya ait değil; okuyucu “OggS” ararken bunları atlar.`));
  if (cut >= 0) notes.push(t(`The file ends in a partial page header at ${hx(cut)}.`, `Dosya ${hx(cut)} konumunda yarım bir sayfa başlığıyla bitiyor.`));
  B.step(L.p + 6, 8, notes.join(' '));
  if (chained) B.step(other!.p, 27, t(
    `At ${hx(other!.p)}, after the EOS page of serial ${hx(s0)}, a new stream begins: serial ${hx(other!.s)} with the BOS flag. This file chains ${k} logical streams one after another; a player plays them in turn and adds up their lengths, and this tour follows only the first.`,
    `${hx(other!.p)} konumunda, seri numarası ${hx(s0)} olan akışın EOS sayfasından sonra yeni bir akış başlıyor: seri numarası ${hx(other!.s)}, BOS bayrağı açık. Bu dosyada ${k} mantıksal akış art arda zincirlenmiş; oynatıcı bunları sırayla çalar ve sürelerini toplar, bu tur yalnızca ilkini izler.`,
  ));
}
