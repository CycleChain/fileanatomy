import { by, crc32, hx, inflate, INFLATE_MAX, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Bit, Builder } from '../core/model';

const OS: Record<number, string> = { 0: 'FAT (MS-DOS)', 1: 'Amiga', 2: 'VMS', 3: 'Unix', 4: 'VM/CMS', 5: 'Atari TOS', 6: 'HPFS (OS/2)', 7: 'Macintosh', 8: 'Z-System', 9: 'CP/M', 10: 'TOPS-20', 11: 'NTFS', 12: 'QDOS', 13: 'Acorn RISC OS' };
const btype = (t: T): Record<number, string> => ({ 0: t('stored', 'sıkıştırmasız'), 1: t('fixed Huffman', 'sabit Huffman'), 2: t('dynamic Huffman', 'dinamik Huffman'), 3: t('invalid', 'geçersiz') });

const MAX_SUBFIELDS = 1024;

export function gzip(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const flags = (x: Int) => {
    const f = Number(x);
    const a: string[] = [];
    if (f & 1) a.push('FTEXT');
    if (f & 2) a.push('FHCRC');
    if (f & 4) a.push('FEXTRA');
    if (f & 8) a.push('FNAME');
    if (f & 16) a.push('FCOMMENT');
    if (f & 0xe0) a.push(t('reserved bits set', 'ayrılmış bitler dolu'));
    return hx(f) + (a.length ? ' · ' + a.join(', ') : '');
  };
  const mtime = (x: Int) => (Number(x) ? new Date(Number(x) * 1000).toISOString().replace('T', ' ').slice(0, 19) + ' UTC' : t('0 · not set', '0 · belirtilmemiş'));
  const xfl = (x: Int) => x + ({ 2: t(' · maximum compression', ' · en yüksek sıkıştırma'), 4: t(' · fastest compression', ' · en hızlı sıkıştırma') }[Number(x)] ?? '');

  // RFC 1952 section 2.3.1; bits 5 to 7 are reserved
  const FL = t('Flags (FLG)', 'Bayraklar (FLG)');
  const FLG: Bit[] = [
    { at: 0, name: 'FTEXT', desc: t('The data is probably ASCII text; only a hint.', 'Veri büyük olasılıkla ASCII metin; yalnızca bir ipucu.') },
    { at: 1, name: 'FHCRC', desc: t('A CRC-16 of the header comes before the compressed data.', 'Sıkıştırılmış veriden önce başlığın CRC-16’sı gelir.') },
    { at: 2, name: 'FEXTRA', desc: t('An extra field with subfields follows the header.', 'Başlıktan sonra alt alanlı bir ek alan gelir.') },
    { at: 3, name: 'FNAME', desc: t('A zero-terminated original file name follows.', 'Sıfırla biten özgün dosya adı gelir.') },
    { at: 4, name: 'FCOMMENT', desc: t('A zero-terminated comment follows.', 'Sıfırla biten bir yorum gelir.') },
  ];
  // seq adds the flags byte, so its bits are attached as it is added
  const S: Builder = { ...B, add: (o, n, k, name, val, desc) => {
    const e = B.add(o, n, k, name, val, desc);
    if (name === FL) B.bits(FLG);
    return e;
  } };

  // members follow each other (cat a.gz b.gz, BGZF); after the last one, zeros are padding and anything else appended data
  for (let q = 0, k = 1; q >= 0 && b[q] === 0x1f && b[q + 1] === 0x8b; k++) q = member(q, k);

  /** Maps the member at q; returns the offset after its trailer, or -1 when nothing after it can be placed. */
  function member(q: number, k: number) {
    const g = (s: string) => (k > 1 ? `${s} ${k}` : s);
    B.group(g(t('Member header', 'Üye başlığı')));
    const v = seq(r, S, q, [
      ['id', 2, 'sig', t('Signature (ID1 ID2)', 'İmza (ID1 ID2)'), () => '1F 8B', t('Fixed bytes 0x1F 0x8B that mark a gzip member (RFC 1952).', 'Bir gzip üyesini işaretleyen sabit 0x1F 0x8B byte’ları (RFC 1952).')],
      ['cm', 1, 'hdr', t('Compression method (CM)', 'Sıkıştırma yöntemi (CM)'), (x) => x + (Number(x) === 8 ? ' · deflate' : t(' · reserved', ' · ayrılmış')), t('8 is DEFLATE; 0–7 are reserved.', '8 DEFLATE demektir; 0–7 ayrılmıştır.')],
      ['fl', 1, 'hdr', FL, flags, t('Bit 0 text hint, bit 1 header CRC, bit 2 extra field, bit 3 file name, bit 4 comment; bits 5–7 must be zero.', 'Bit 0 metin ipucu, bit 1 başlık CRC’si, bit 2 ek alan, bit 3 dosya adı, bit 4 yorum; bit 5–7 sıfır olmalı.')],
      ['mt', 4, 'hdr', t('Modification time (MTIME)', 'Değişiklik zamanı (MTIME)'), mtime, t('Unix time of the original file (little-endian); 0 means no time stamp.', 'Özgün dosyanın Unix zamanı (little-endian); 0 zaman damgası olmadığını gösterir.')],
      ['xf', 1, 'hdr', t('Extra flags (XFL)', 'Ek bayraklar (XFL)'), xfl, t('Hint from the compressor: 2 slowest/best, 4 fastest.', 'Sıkıştırıcının ipucu: 2 en yavaş/en iyi, 4 en hızlı.')],
      ['os', 1, 'hdr', t('Operating system (OS)', 'İşletim sistemi (OS)'), (x) => x + ' · ' + (OS[Number(x)] ?? t('unknown', 'bilinmiyor')), t('File system on which compression took place; 255 means unknown.', 'Sıkıştırmanın yapıldığı dosya sistemi; 255 bilinmiyor demektir.')],
    ]);
    let p = v._end;
    // a member that stops in its header: the file was cut
    const cut = () => (B.short(b.length), -1);
    if (p < q + 10) return cut();
    const fl = Number(v.fl);

    if (fl & 4 && p + 2 <= b.length) {
      B.group(g(t('Extra field (FEXTRA)', 'Ek alan (FEXTRA)')));
      const xlen = r.u16(p);
      p = B.add(p, 2, 'len', t('Extra length (XLEN)', 'Ek alan uzunluğu (XLEN)'), by(xlen), t('Total size of the subfields that follow.', 'Ardından gelen alt alanların toplam boyutu.'));
      const xend = p + xlen;
      const z = Math.min(xend, b.length);
      for (let i = 0; i < MAX_SUBFIELDS && p + 4 <= z; i++) {
        const len = r.u16(p + 2);
        B.add(p, 2, 'hdr', t('Subfield ID (SI1 SI2)', 'Alt alan kimliği (SI1 SI2)'), r.str(p, 2), t('Two letters naming the subfield, e.g. “AP” for Apollo or “RA” for random access.', 'Alt alanı adlandıran iki harf, ör. Apollo için “AP”, rastgele erişim için “RA”.'));
        B.add(p + 2, 2, 'len', t('Subfield length', 'Alt alan uzunluğu'), by(len), t('Size of the subfield data that follows.', 'Ardından gelen alt alan verisinin boyutu.'));
        if (len) B.add(p + 4, Math.min(len, z - p - 4), 'dat', t('Subfield data', 'Alt alan verisi'), by(len));
        p += 4 + len;
      }
      if (p < z) B.add(p, z - p, 'dat', t('Extra data', 'Ek veri'), by(z - p), t('Bytes that do not form a whole subfield.', 'Tam bir alt alan oluşturmayan byte’lar.'));
      p = xend;
      B.group(g(t('Member header', 'Üye başlığı')));
    }

    const cstr = (bit: number, name: string, desc: string) => {
      if (!(fl & bit) || p >= b.length) return;
      let z = b.indexOf(0, p);
      if (z < 0) z = b.length;
      // the builder cuts values at 160 chars, so never build a longer string from an unterminated name
      if (z > p) B.add(p, z - p, 'str', name, r.str(p, Math.min(z - p, 200)), desc);
      if (z < b.length) B.add(z, 1, 'hdr', t('Terminator', 'Sonlandırıcı'), '0x00');
      p = z + 1;
    };
    cstr(8, t('Original file name (FNAME)', 'Özgün dosya adı (FNAME)'), t('Name of the compressed file, ISO 8859-1, without directory.', 'Sıkıştırılan dosyanın adı, ISO 8859-1, dizinsiz.'));
    cstr(16, t('Comment (FCOMMENT)', 'Yorum (FCOMMENT)'), t('Free text for humans, ISO 8859-1.', 'İnsanlar için serbest metin, ISO 8859-1.'));
    if (fl & 2 && p + 2 <= b.length) {
      const c = r.u16(p);
      const ok = (crc32(b, q, p) & 0xffff) === c;
      B.add(p, 2, 'chk', t('Header CRC-16 (FHCRC)', 'Başlık CRC-16 (FHCRC)'), hx(c) + (ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t(
        'Low 16 bits of the CRC-32 of every header byte before it. This site recomputes and compares it.',
        'Kendisinden önceki tüm başlık byte’larının CRC-32’sinin alt 16 biti. Bu site yeniden hesaplayıp karşılaştırır.',
      ));
      if (!ok) B.bad();
      p += 2;
    }
    if (p >= b.length) return cut();

    // the gzip parser and the archive listing inflate the same range up to the last 8 bytes, so the result is shared
    const tail = b.length - p >= 8 ? b.length - 8 : b.length;
    let res = inflate(b, p, tail, 'deflate');
    // the stream may end inside those 8 bytes when the trailer is cut
    if (res && !res.end && !res.err && res.out.length < INFLATE_MAX && tail < b.length) res = inflate(b, p, b.length, 'deflate');
    const ended = !!res?.end;
    const end = res?.end ? p + res.used : !res || res.err || res.out.length >= INFLATE_MAX ? tail : b.length;
    B.group(g(t('Compressed data', 'Sıkıştırılmış veri')));
    if (end > p) {
      const h = b[p]!;
      B.add(p, end - p, 'dat', t('DEFLATE stream', 'DEFLATE akışı'), by(end - p) + t(' · first block: ', ' · ilk blok: ') + btype(t)[(h >> 1) & 3] + (h & 1 ? t(', final', ', son') : ''), t(
        'DEFLATE blocks (RFC 1951). The low 3 bits of the first byte give BFINAL and BTYPE of the first block.',
        'DEFLATE blokları (RFC 1951). İlk byte’ın alt 3 biti ilk bloğun BFINAL ve BTYPE değerini verir.',
      ));
      // input ran out before the last block: the file was cut inside the stream
      if (end === b.length && res && !ended) B.bad(true);
    }
    if (end === b.length) {
      // a whole or damaged stream with no trailer after it
      if (ended || res?.err) B.short(end);
      return -1;
    }
    B.group(g(t('Member trailer', 'Üye kapanışı')));
    if (end + 8 > b.length) {
      B.add(end, 8, 'chk', t('CRC-32 and size', 'CRC-32 ve boyut'), '', t('The member trailer: CRC-32 and size of the uncompressed data.', 'Üye kapanışı: sıkıştırılmamış verinin CRC-32’si ve boyutu.'));
      return -1;
    }
    const crc = r.u32(end);
    const size = r.u32(end + 4);
    const check = verdict(t, res);
    const cv = check((out) => crc32(out, 0, out.length) === crc);
    B.add(end, 4, 'chk', 'CRC-32', hx(crc) + cv, t(
      'CRC-32 of the uncompressed data. This site inflates the stream, recomputes it and compares.',
      'Sıkıştırılmamış verinin CRC-32’si. Bu site akışı açar, yeniden hesaplayıp karşılaştırır.',
    ));
    if (/MISMATCH|UYUŞMUYOR/.test(cv)) B.bad();
    const sv = check((out) => out.length >>> 0 === size);
    B.add(end + 4, 4, 'len', t('Uncompressed size (ISIZE)', 'Açık boyut (ISIZE)'), by(size) + sv, t('Size of the original data modulo 2^32, compared with the inflated size.', 'Özgün verinin boyutu, 2^32 modunda; açılan boyutla karşılaştırılır.'));
    // damaged data fails both checks; one finding is enough
    if (ended && /MISMATCH|UYUŞMUYOR/.test(sv)) B.bad();
    // without a known stream end the trailer is a guess, so nothing after it is read
    return ended ? end + 8 : -1;
  }
}

/** Suffix for a trailer value: valid or MISMATCH against the inflated data, or why it was not checked. */
const verdict = (t: T, res: ReturnType<typeof inflate>) => (ok: (out: Uint8Array) => boolean) => {
  if (!res) return '';
  if (res.end) return ok(res.out) ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR');
  if (res.out.length >= INFLATE_MAX) return t(' · not checked, over 64 MiB inflated', ' · denetlenmedi, açılınca 64 MiB’ı aşıyor');
  return t(' · MISMATCH, the DEFLATE stream is damaged', ' · UYUŞMUYOR, DEFLATE akışı bozuk');
};
