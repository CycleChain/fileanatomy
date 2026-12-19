import { by, crc32, hx, inflate, INFLATE_MAX, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq, size } from '../core/model';
import type { Bit, Builder } from '../core/model';

const OS: Record<number, string> = { 0: 'FAT (MS-DOS)', 1: 'Amiga', 2: 'VMS', 3: 'Unix', 4: 'VM/CMS', 5: 'Atari TOS', 6: 'HPFS (OS/2)', 7: 'Macintosh', 8: 'Z-System', 9: 'CP/M', 10: 'TOPS-20', 11: 'NTFS', 12: 'QDOS', 13: 'Acorn RISC OS' };
const btype = (t: T): Record<number, string> => ({ 0: t('stored', 'sıkıştırmasız'), 1: t('fixed Huffman', 'sabit Huffman'), 2: t('dynamic Huffman', 'dinamik Huffman'), 3: t('invalid', 'geçersiz') });

const MAX_SUBFIELDS = 1024;
/** Members the read-order tour walks one by one before it sums up the rest; the last one is walked too. */
const TOUR_MEMBERS = 2;

/** What the parser learned about one member, for the read-order tour. */
interface Member { q: number; s: number; res: ReturnType<typeof inflate>; crc?: number }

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
  const ms: Member[] = [];
  for (let q = 0, k = 1; q >= 0 && b[q] === 0x1f && b[q + 1] === 0x8b; k++) q = member(q, k);
  if (ms.length) tour(b, B, ms);

  /** Maps the member at q; returns the offset after its trailer, or -1 when nothing after it can be placed. */
  function member(q: number, k: number) {
    const g = (s: string) => (k > 1 ? `${s} ${k}` : s);
    const m: Member = { q, s: -1, res: null };
    ms.push(m);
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
    m.s = p;
    m.res = res;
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
    const cv = check((out) => (m.crc = crc32(out, 0, out.length)) === crc);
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

/** Records how gunzip walks the members: each header field it reads, the first DEFLATE block, the trailer it finds after inflating. */
function tour(b: Uint8Array, B: Builder, ms: Member[]) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  const cutAt = (q: number, en: string, tr: string) => B.step(q, len - q, t(
    `The file ends at ${hx(len)} before ${en}: the member is cut, and gunzip stops with an unexpected end of file.`,
    `Dosya ${hx(len)} konumunda, ${tr} gelmeden bitiyor: üye yarıda kesilmiş; gunzip “unexpected end of file” hatasıyla durur.`,
  ));
  const text = (o: number, n: number) => r.str(o, Math.min(n, 60)).replace(/[\0-\x1f\x7f]/g, '·') + (n > 60 ? '…' : '');
  const total = () => ms.reduce((s, m) => s + (m.res?.out.length ?? 0), 0);

  /** Walks one member; false when gunzip cannot go past it. */
  const walk = (m: Member, k: number): boolean => {
    const { q } = m;
    if (len - q < 10) {
      B.step(q, len - q, t(
        `Check 1F 8B at ${hx(q)}. The fixed header takes 10 bytes, but only ${size(t, len - q)} are left: the file is cut inside the header, and gunzip stops with an unexpected end of file.`,
        `${hx(q)} konumunda 1F 8B’yi denetle. Sabit başlık 10 byte tutar, ama yalnızca ${size(t, len - q)} kaldı: dosya başlığın içinde kesilmiş; gunzip “unexpected end of file” hatasıyla durur.`,
      ));
      return false;
    }
    const cm = b[q + 2]!;
    const open = k === 1
      ? t(`Check the first two bytes, 1F 8B, then CM at ${hx(q + 2)}: `, `İlk iki byte’ın 1F 8B olduğunu, ardından ${hx(q + 2)} konumundaki CM’yi denetle: `)
      : t(`Another member starts at ${hx(q)} with 1F 8B: gunzip reads it the same way. CM is `, `${hx(q)} konumunda 1F 8B ile yeni bir üye başlıyor: gunzip onu da aynı biçimde okur. CM: `);
    B.step(q, 3, open + (cm === 8
      ? t('8, DEFLATE, the only method gunzip knows.', '8, yani DEFLATE; gunzip’in bildiği tek yöntem.') + (k > 1 ? t(' Its output is appended to what came before.', ' Çıktısı öncekinin arkasına eklenir.') : '')
      : t(`${cm}, not 8 (DEFLATE): gunzip rejects the member as an unknown method and stops.`, `${cm}; 8 (DEFLATE) değil: gunzip üyeyi bilinmeyen yöntem diye reddeder ve durur.`)));
    if (cm !== 8) return false;

    const fl = b[q + 3]!;
    const opt = ([[4, 'FEXTRA'], [8, 'FNAME'], [16, 'FCOMMENT'], [2, 'FHCRC']] as const).filter(([bit]) => fl & bit).map(([, n]) => n);
    const list = (and: string) => (opt.length > 1 ? opt.slice(0, -1).join(', ') + and + opt.at(-1) : opt[0]!);
    B.step(q + 3, 1, fl & 0xe0
      ? t(`Read FLG at ${hx(q + 3)}: ${hx(fl)} sets reserved bits 5–7 (${hx(fl & 0xe0)}), so gunzip rejects the member and stops.`, `${hx(q + 3)} konumundaki FLG’yi oku: ${hx(fl)}; ayrılmış 5–7. bitler dolu (${hx(fl & 0xe0)}), bu yüzden gunzip üyeyi reddeder ve durur.`)
      : (!opt.length
        ? t(`Read FLG at ${hx(q + 3)}: ${hx(fl)}, no optional fields, so the DEFLATE stream starts right after the 10-byte header.`, `${hx(q + 3)} konumundaki FLG’yi oku: ${hx(fl)}; isteğe bağlı alan yok, DEFLATE akışı 10 byte’lık başlığın hemen ardından başlar.`)
        : opt.length === 1
          ? t(`Read FLG at ${hx(q + 3)}: ${hx(fl)}, so ${opt[0]} follows the 10-byte header.`, `${hx(q + 3)} konumundaki FLG’yi oku: ${hx(fl)}; 10 byte’lık başlığı ${opt[0]} izler.`)
          : t(`Read FLG at ${hx(q + 3)}: ${hx(fl)}, so ${list(' and ')} follow the 10-byte header, in this order.`, `${hx(q + 3)} konumundaki FLG’yi oku: ${hx(fl)}; 10 byte’lık başlığı bu sırayla ${list(' ve ')} izler.`))
        + (fl & 1 ? t(' Bit 0 (FTEXT) is only a hint that the data is text.', ' Bit 0 (FTEXT) yalnızca verinin metin olduğuna dair bir ipucu.') : ''));
    if (fl & 0xe0) return false;

    const mt = r.u32(q + 4);
    const xf = b[q + 8]!;
    const os = b[q + 9]!;
    const when = mt ? `${num(mt)} = ${new Date(mt * 1000).toISOString().replace('T', ' ').slice(0, 19)} UTC` : t('0 (no time stamp)', '0 (zaman damgası yok)');
    const xs = xf === 2 ? t(' (maximum compression)', ' (en yüksek sıkıştırma)') : xf === 4 ? t(' (fastest)', ' (en hızlı)') : '';
    B.step(q + 4, 6, t(
      `Skip MTIME, XFL and OS: MTIME ${when}, XFL ${xf}${xs}, OS ${os} (${OS[os] ?? 'unknown'}). Only gunzip -N uses MTIME, to restore the file time; none of them change how the data is read.`,
      `MTIME, XFL ve OS’u geç: MTIME ${when}, XFL ${xf}${xs}, OS ${os} (${OS[os] ?? 'bilinmiyor'}). MTIME’ı yalnızca gunzip -N dosya zamanını geri yüklemek için kullanır; hiçbiri verinin okunuşunu değiştirmez.`,
    ));

    let p = q + 10;
    if (fl & 4) {
      if (p + 2 > len) return cutAt(q, 'its XLEN', 'XLEN'), false;
      const xlen = r.u16(p);
      const z = p + 2 + xlen;
      B.step(p, 2, t(
        `Read XLEN at ${hx(p)}: ${num(xlen)}. Skip that many bytes of extra subfields: ${hx(p + 2)} + ${num(xlen)} = ${hx(z)}.`,
        `${hx(p)} konumundaki XLEN’i oku: ${num(xlen)}. Ek alt alanların o kadar byte’ını geç: ${hx(p + 2)} + ${num(xlen)} = ${hx(z)}.`,
      ) + (z > len ? t(` That is past the end of the file at ${hx(len)}: the header is cut.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: başlık yarıda kesilmiş.`) : ''));
      if (z > len) return false;
      p = z;
    }
    for (const [bit, en, tr] of [[8, 'original file name', 'özgün dosya adını'], [16, 'comment', 'yorumu']] as const) {
      if (!(fl & bit)) continue;
      if (p >= len) return cutAt(q, `the ${en}`, bit === 8 ? 'özgün dosya adı' : 'yorum'), false;
      const z = b.indexOf(0, p);
      if (z < 0) {
        B.step(p, len - p, t(`Read the ${en} from ${hx(p)} up to its zero byte: there is none before the end of the file, so the header is cut.`, `${tr[0]!.toUpperCase() + tr.slice(1)} ${hx(p)} konumundan sıfır byte’ına kadar oku: dosya bitene dek sıfır byte yok; başlık yarıda kesilmiş.`));
        return false;
      }
      B.step(p, z - p + 1, t(`Read the ${en} up to its zero byte at ${hx(z)}: “${text(p, z - p)}”.`, `${tr[0]!.toUpperCase() + tr.slice(1)} ${hx(z)} konumundaki sıfır byte’ına kadar oku: “${text(p, z - p)}”.`));
      p = z + 1;
    }
    if (fl & 2) {
      if (p + 2 > len) return cutAt(q, 'its header CRC-16', 'başlık CRC-16’sı'), false;
      const c = r.u16(p);
      const v = crc32(b, q, p) & 0xffff;
      B.step(p, 2, t(
        `Check the header CRC-16 at ${hx(p)}: the low 16 bits of the CRC-32 of bytes ${hx(q)} to ${hx(p - 1)} are ${hx(v)}, and the field holds ${hx(c)}: ${v === c ? 'they match.' : 'they differ, so the header is damaged, and gunzip reports a header checksum error and stops.'}`,
        `${hx(p)} konumundaki başlık CRC-16’sını denetle: ${hx(q)}–${hx(p - 1)} byte’larının CRC-32’sinin alt 16 biti ${hx(v)}, alan ise ${hx(c)} tutuyor: ${v === c ? 'eşleşiyorlar.' : 'eşleşmiyorlar; başlık bozuk, gunzip başlık sağlama hatası verir ve durur.'}`,
      ));
      if (v !== c) return false;
      p += 2;
    }
    if (p >= len) return cutAt(q, 'the DEFLATE stream', 'DEFLATE akışı'), false;

    // the first block header, read from the low bits of the first byte (RFC 1951 section 3.2.3)
    const h = b[p]!;
    const bf = h & 1;
    const bt = (h >> 1) & 3;
    const BT = [t('stored', 'sıkıştırmasız'), t('fixed Huffman', 'sabit Huffman'), t('dynamic Huffman', 'dinamik Huffman'), t('reserved', 'ayrılmış')][bt]!;
    let say = t(
      `The DEFLATE stream starts at ${hx(p)}. Its first byte ${hx(h)} holds BFINAL = ${bf} (${bf ? 'the last block' : 'more blocks follow'}) and BTYPE = ${bt.toString(2).padStart(2, '0')} (${BT}).`,
      `DEFLATE akışı ${hx(p)} konumunda başlar. İlk byte’ı ${hx(h)}: BFINAL = ${bf} (${bf ? 'son blok' : 'ardından başka bloklar gelir'}), BTYPE = ${bt.toString(2).padStart(2, '0')} (${BT}).`,
    );
    let n = 1;
    if (bt === 0) {
      if (p + 5 > len) {
        n = len - p;
        say += t(' LEN and NLEN, which should follow, are cut off.', ' Ardından gelmesi gereken LEN ve NLEN kesilmiş.');
      } else {
        n = 5;
        const L = r.u16(p + 1);
        const N = r.u16(p + 3);
        say += (L ^ 0xffff) === N
          ? t(` The rest of that byte is skipped. LEN = ${num(L)} and NLEN = ${hx(N)}, its ones’ complement: copy the next ${size(t, L)} as they are.`, ` O byte’ın kalanı atlanır. LEN = ${num(L)}, NLEN = ${hx(N)}, yani LEN’in birler tümleyeni: sonraki ${num(L)} byte’ı olduğu gibi kopyala.`)
          : t(` The rest of that byte is skipped. LEN = ${num(L)}, but NLEN = ${hx(N)} is not its ones’ complement: the block is damaged.`, ` O byte’ın kalanı atlanır. LEN = ${num(L)}, ama NLEN = ${hx(N)} onun birler tümleyeni değil: blok bozuk.`);
      }
    } else if (bt === 1) say += t(' The codes are the fixed ones from RFC 1951, so compressed codes follow right after these 3 bits.', ' Kodlar RFC 1951’deki sabit kodlardır; sıkıştırılmış kodlar bu 3 bitin hemen ardından gelir.');
    else if (bt === 2) {
      if (p + 3 <= len) {
        n = 3;
        const hl = h >> 3;
        const hd = b[p + 1]! & 31;
        const hc = (b[p + 1]! >> 5) | ((b[p + 2]! & 1) << 3);
        say += t(
          ` The block first sends its own code tables: HLIT ${hl} + 257 = ${hl + 257} literal/length codes, HDIST ${hd} + 1 = ${hd + 1} distance code${hd ? 's' : ''}, HCLEN ${hc} + 4 = ${hc + 4} code length codes.`,
          ` Blok önce kendi kod tablolarını gönderir: HLIT ${hl} + 257 = ${hl + 257} literal/uzunluk kodu, HDIST ${hd} + 1 = ${hd + 1} uzaklık kodu, HCLEN ${hc} + 4 = ${hc + 4} kod uzunluğu kodu.`,
        );
      } else say += t(' Its code tables, which should follow, are cut off.', ' Ardından gelmesi gereken kod tabloları kesilmiş.');
    } else say += t(' BTYPE 11 is reserved: the stream is invalid.', ' BTYPE 11 ayrılmıştır: akış geçersiz.');
    B.step(p, n, say);

    const res = m.res;
    if (!res || m.s !== p) return false;
    const tail = len - p >= 8 ? len - 8 : len;
    if (!res.end) {
      if (res.out.length >= INFLATE_MAX) {
        B.step(p, tail - p, t(
          'Inflate block after block. This site stops after 64 MiB of output without reaching the end of the stream, so it cannot tell where the trailer starts.',
          'Blokları sırayla aç. Bu site 64 MiB çıktıdan sonra akışın sonuna varmadan durur; bu yüzden kapanışın nerede başladığını bilemez.',
        ));
        if (tail < len) B.step(tail, 8, t(
          `Take the last 8 bytes as the trailer, as gzip -l did before version 1.12: CRC-32 ${hx(r.u32(tail))} and ISIZE ${num(r.u32(tail + 4))}, the output size mod 2^32. That holds only if the file has one member; neither value is checked here.`,
          `gzip -l’nin 1.12 sürümünden önce yaptığı gibi son 8 byte’ı kapanış say: CRC-32 ${hx(r.u32(tail))}, ISIZE ${num(r.u32(tail + 4))} (çıktı boyutu, 2^32 modunda). Bu yalnızca dosyada tek üye varsa doğrudur; iki değer de burada denetlenmez.`,
        ));
      } else if (res.err) B.step(p, tail - p, t(
        'Inflate block after block: the DEFLATE data is invalid inside these bytes, so gunzip stops with an error and the trailer cannot be found.',
        'Blokları sırayla aç: DEFLATE verisi bu byte’ların içinde geçersiz; gunzip hatayla durur, kapanış da bulunamaz.',
      ));
      else B.step(p, len - p, t(
        `Inflate block after block: the input runs out at ${hx(len)} before the block with BFINAL = 1 ends. The file is cut inside the stream, so there is no trailer.`,
        `Blokları sırayla aç: girdi, BFINAL = 1 olan blok bitmeden ${hx(len)} konumunda tükeniyor. Dosya akışın içinde kesilmiş; kapanış yok.`,
      ));
      return false;
    }
    const e = p + res.used;
    const out = res.out.length;
    B.step(p, res.used, t(
      `Inflate block after block until the block with BFINAL = 1 ends: after ${size(t, res.used)}, at ${hx(e)}. That gives ${size(t, out)} of output`,
      `BFINAL = 1 olan blok bitene dek blokları sırayla aç: akış ${size(t, res.used)} sonra, ${hx(e)} konumunda biter. Çıktı ${size(t, out)} tutar`,
    ) + (e === len
      ? t('; the file ends there, so the 8-byte trailer is missing.', '; dosya orada bittiği için 8 byte’lık kapanış yok.')
      : t(', and the trailer starts right there.', '; kapanış tam orada başlar.')));
    if (e === len) return false;
    if (len - e < 8) {
      B.step(e, len - e, t(`Only ${size(t, len - e)} of the 8-byte trailer are here: CRC-32 and ISIZE are cut off and cannot be checked.`, `8 byte’lık kapanışın yalnızca ${size(t, len - e)} burada: CRC-32 ve ISIZE kesilmiş, denetlenemez.`));
      return false;
    }
    const crc = r.u32(e);
    const isz = r.u32(e + 4);
    const okc = m.crc === crc;
    const oks = out >>> 0 === isz;
    const next = e + 8;
    let zeros = next;
    while (zeros < len && !b[zeros]) zeros++;
    const all = ms.length > 1 ? ms.map((x) => x.res?.out.length ?? 0) : [];
    B.step(e, 8, t(
      `Read the trailer: CRC-32 ${hx(crc)} and ISIZE ${num(isz)}, the output size mod 2^32. The inflated output has CRC-32 ${hx(m.crc ?? 0)} and ${size(t, out)}: ${okc && oks ? 'both match' : !okc ? 'the CRC-32 differs, so gunzip reports a CRC error and stops' : 'the size differs, so gunzip reports a length error and stops'}.`,
      `Kapanışı oku: CRC-32 ${hx(crc)}, ISIZE ${num(isz)} (çıktı boyutu, 2^32 modunda). Açılan çıktının CRC-32’si ${hx(m.crc ?? 0)}, boyutu ${size(t, out)}: ${okc && oks ? 'ikisi de eşleşiyor' : !okc ? 'CRC-32 farklı; gunzip CRC hatası verir ve durur' : 'boyut farklı; gunzip uzunluk hatası verir ve durur'}.`,
    ) + (ms.length === 1 && next === len ? t(' These are also the last 8 bytes of the file, which is where gzip -l read the size without inflating before version 1.12; newer versions inflate the data and count.', ' Bunlar aynı zamanda dosyanın son 8 byte’ı; gzip -l, 1.12 sürümünden önce boyutu açmadan buradan okurdu, yeni sürümler veriyi açıp sayar.') : '')
      + (!okc || !oks || next < len ? '' : !all.length ? t(' The file ends here.', ' Dosya burada biter.')
        : t(
          ` The file ends here: gunzip has joined the output of ${all.length} members, ${all.length <= 4 ? all.map(num).join(' + ') + ' = ' : ''}${size(t, total())}.`,
          ` Dosya burada biter: gunzip ${all.length} üyenin çıktısını birleştirdi: ${all.length <= 4 ? all.map(num).join(' + ') + ' = ' : ''}${size(t, total())}.`,
        )));
    // gunzip aborts on a CRC or length error, so nothing after this trailer is read
    if (!okc || !oks) return false;
    if (next < len && !(b[next] === 0x1f && b[next + 1] === 0x8b)) {
      B.step(next, len - next, (zeros === len
        ? t(`${size(t, len - next)} of zeros follow the trailer, not another member: gunzip ignores them, and warns only with -v.`, `Kapanışın ardından başka bir üye değil, ${size(t, len - next)} sıfır geliyor: gunzip bunları yok sayar, yalnızca -v ile uyarır.`)
        : t(`The ${size(t, len - next)} after the trailer do not start with 1F 8B: gunzip ignores this trailing data with a warning.`, `Kapanıştan sonraki ${size(t, len - next)} 1F 8B ile başlamıyor: gunzip bu artık veriyi bir uyarıyla yok sayar.`))
        + t(` Its output is ${size(t, total())}.`, ` Çıktısı ${size(t, total())}.`));
      return false;
    }
    return next < len;
  };

  /** Whether gunzip reads this member and goes on to the next: known method, no reserved bits, header CRC and trailer right. */
  const clean = (m: Member) => {
    const fl = b[m.q + 3]!;
    if (b[m.q + 2] !== 8 || fl & 0xe0 || !m.res?.end) return false;
    if (fl & 2 && r.u16(m.s - 2) !== (crc32(b, m.q, m.s - 2) & 0xffff)) return false;
    const e = m.s + m.res.used;
    return m.crc === r.u32(e) && m.res.out.length >>> 0 === r.u32(e + 4);
  };

  const last = ms.length - 1;
  for (let i = 0; i <= last; i++) {
    if (i === TOUR_MEMBERS && last > TOUR_MEMBERS) {
      // the clean members between are summed up; the first one gunzip stops at, or else the last, is walked
      let k = i;
      while (k < last && clean(ms[k]!)) k++;
      if (k > i) {
        const sum = ms.slice(i, k).reduce((s, m) => s + m.res!.out.length, 0);
        B.step(ms[i]!.q, ms[k]!.q - ms[i]!.q, k - i === 1
          ? t(`Member ${i + 1} is read the same way: header, stream and trailer; it gives ${size(t, sum)}.`, `${i + 1}. üye de aynı biçimde okunur: başlık, akış ve kapanış; ${size(t, sum)} verir.`)
          : t(`Members ${i + 1} to ${k} are read the same way, header, stream and trailer in turn, up to ${hx(ms[k]!.q)}; together they give ${size(t, sum)}.`, `${i + 1}. ile ${k}. arasındaki üyeler aynı biçimde okunur: sırayla başlık, akış ve kapanış, ${hx(ms[k]!.q)} konumuna dek; hepsi birlikte ${size(t, sum)} verir.`));
        i = k;
      }
    }
    if (!walk(ms[i]!, i + 1)) break;
  }
}
