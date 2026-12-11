import { by, crc32, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Blocks and index entries mapped one by one; the rest of each region is one field. */
const MAX_ITEMS = 2_000;
const HDR = 5;
const FOOTER = 8;
const ENTRY = 28;

export const tsmMatch = (b: Uint8Array) => b.length >= HDR && b[0] === 0x16 && b[1] === 0xd1 && b[2] === 0x16 && b[3] === 0xd1 && b[4] === 1;

const typeName = (t: T, x: number) =>
  [t('float', 'float'), t('integer', 'tamsayı'), t('boolean', 'mantıksal'), t('string', 'metin'), t('unsigned', 'işaretsiz')][x] ?? t('unknown', 'bilinmiyor');

/** Encoding in the high nibble of a section's first byte, per block type (tsm1 encoding.go). */
const encName = (t: T, time: boolean, type: number, e: number) => {
  const ints = [t('uncompressed', 'sıkıştırmasız'), 'simple8b', 'RLE'];
  const names = time ? ints : type === 0 ? [undefined, t('Gorilla XOR', 'Gorilla XOR')] : type === 2 ? [undefined, t('bit-packed', 'bit paketli')] : type === 3 ? [undefined, 'Snappy'] : ints;
  return names[e] ?? t('unknown', 'bilinmiyor');
};

/** Unsigned LEB128 varint at o, not past z: [value, length]; length 0 when it does not end in time. */
function uvarint(b: Uint8Array, o: number, z: number): [number, number] {
  let v = 0;
  for (let i = 0; i < 10 && o + i < z; i++) {
    v += (b[o + i]! & 0x7f) * 2 ** (7 * i);
    if (b[o + i]! < 0x80) return [v, i + 1];
  }
  return [0, 0];
}

const when = (ns: bigint) => {
  const ms = Number(ns / 1_000_000n);
  return Math.abs(ms) <= 8.64e15 ? new Date(ms).toISOString().replace('.000Z', 'Z') : `${ns} ns`;
};

export function tsm(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const n = b.length;

  B.group(t('Header', 'Başlık'));
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), '0x16D116D1', t('Every TSM file starts with these 4 bytes.', 'Her TSM dosyası bu 4 byte ile başlar.'));
  B.add(4, 1, 'hdr', t('Version', 'Sürüm'), n > 4 ? b[4] : '', t('Format version; 1 is the only one defined.', 'Biçim sürümü; tanımlı tek sürüm 1’dir.'));
  if (n <= HDR + FOOTER) {
    if (n > HDR) B.add(HDR, n - HDR, 'dat', t('Data blocks', 'Veri blokları'), by(n - HDR));
    return B.short(n);
  }

  const end = n - FOOTER;
  const io = r.big(end);
  B.group(t('Footer', 'Alt bilgi'));
  B.add(end, FOOTER, 'len', t('Index offset', 'Dizin ofseti'), hx(io), t('Where the index starts; the reader seeks here first, then to each block.', 'Dizinin başladığı yer; okuyucu önce buraya, sonra her bloğa gider.'));
  if (io < HDR || io > end) {
    B.bad(io > end);
    B.group(t('Data blocks', 'Veri blokları'));
    B.add(HDR, end - HDR, 'dat', t('Data blocks and index', 'Veri blokları ve dizin'), by(end - HDR), t('Without a valid index offset the blocks cannot be told apart.', 'Geçerli bir dizin ofseti olmadan bloklar birbirinden ayrılamaz.'));
    return;
  }
  const idx = Number(io);

  // Index: per key a length, the key, the block type, an entry count, then 28-byte entries.
  const blocks: { o: number; z: number }[] = [];
  let p = idx;
  let items = 0;
  while (p < end) {
    if (p + 2 > end || items >= MAX_ITEMS) {
      B.add(p, end - p, 'dat', t('More index', 'Dizinin devamı'), by(end - p));
      break;
    }
    const kl = r.u16(p);
    const key = r.utf(p + 2, Math.min(kl, end - p - 2));
    B.group(t(`Index: ${key}`, `Dizin: ${key}`));
    B.add(p, 2, 'len', t('Key length', 'Anahtar uzunluğu'), by(kl));
    if (p + 5 + kl > end) {
      B.bad();
      B.add(p + 2, end - p - 2, 'dat', t('More index', 'Dizinin devamı'), by(end - p - 2));
      break;
    }
    B.add(p + 2, kl, 'str', t('Key', 'Anahtar'), key, t('Series key (measurement and sorted tags), the separator #!~#, then the field name.', 'Seri anahtarı (ölçüm ve sıralı etiketler), #!~# ayırıcısı, ardından alan adı.'));
    const ty = b[p + 2 + kl]!;
    B.add(p + 2 + kl, 1, 'hdr', t('Block type', 'Blok türü'), `${ty} (${typeName(t, ty)})`, t('0 float, 1 integer, 2 boolean, 3 string, 4 unsigned.', '0 float, 1 tamsayı, 2 mantıksal, 3 metin, 4 işaretsiz.'));
    const cnt = r.u16(p + 3 + kl);
    B.add(p + 3 + kl, 2, 'len', t('Entry count', 'Girdi sayısı'), cnt, t('Blocks holding this key, one entry each.', 'Bu anahtarı tutan bloklar, her biri için bir girdi.'));
    p += 5 + kl;
    for (let i = 0; i < cnt && p < end; i++, items++) {
      if (p + ENTRY > end || items >= MAX_ITEMS) {
        const z = Math.min(p + (cnt - i) * ENTRY, end);
        B.add(p, z - p, 'dat', t('More index entries', 'Diğer dizin girdileri'), by(z - p));
        if (p + ENTRY > end) B.bad();
        p = z;
        break;
      }
      const [mn, mx, off, sz] = [BigInt.asIntN(64, r.big(p)), BigInt.asIntN(64, r.big(p + 8)), r.big(p + 16), r.u32(p + 24)];
      B.add(p, 8, 'hdr', t('Min time', 'En erken zaman'), when(mn), t('Earliest timestamp in the block, in nanoseconds since 1970 UTC.', 'Bloktaki en erken zaman damgası, 1970 UTC’den beri nanosaniye.'));
      B.add(p + 8, 8, 'hdr', t('Max time', 'En geç zaman'), when(mx));
      B.add(p + 16, 8, 'len', t('Block offset', 'Blok ofseti'), hx(off), t('Where the block’s CRC-32 starts.', 'Bloğun CRC-32’sinin başladığı yer.'));
      // A block holds at least its CRC, type byte, varint length and one section byte.
      const ok = off >= HDR && sz > 6 && off + BigInt(sz) <= io;
      if (!ok) B.bad(off + BigInt(sz) > BigInt(n));
      B.add(p + 24, 4, 'len', t('Block size', 'Blok boyutu'), by(sz), t('Bytes of the block, its 4-byte CRC included.', 'Bloğun byte sayısı, 4 byte’lık CRC dahil.'));
      if (ok) blocks.push({ o: Number(off), z: Number(off) + sz });
      p += ENTRY;
    }
  }

  // Data blocks, in file order; bytes no entry points to stay one field.
  blocks.sort((x, y) => x.o - y.o);
  let cur = HDR;
  let i = 0;
  const rest = (o: number, z: number) => {
    B.group(t('Data blocks', 'Veri blokları'));
    B.add(o, z - o, 'dat', t('Unreferenced block data', 'Başvurulmayan blok verisi'), by(z - o), t('Bytes between the header and the index that no index entry points to.', 'Başlık ile dizin arasında hiçbir dizin girdisinin göstermediği byte’lar.'));
  };
  for (const { o, z } of blocks) {
    if (o < cur || i >= MAX_ITEMS) continue;
    if (o > cur) rest(cur, o);
    block(b, B, o, z, ++i);
    cur = z;
  }
  if (cur < idx) rest(cur, idx);
}

function block(b: Uint8Array, B: Builder, o: number, z: number, i: number) {
  const { t } = B;
  const r = reader(b, false);
  const ty = b[o + 4]!;
  B.group(t(`Block ${i} (${typeName(t, ty)})`, `Blok ${i} (${typeName(t, ty)})`));
  const c = r.u32(o);
  const ok = crc32(b, o + 4, z) === c;
  B.add(o, 4, 'chk', 'CRC-32', hx(c) + (ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t('CRC-32 (IEEE) over the block bytes that follow. This site recomputes and compares it.', 'Ardından gelen blok byte’ları üzerinden CRC-32 (IEEE). Bu site yeniden hesaplayıp karşılaştırır.'));
  if (!ok) B.bad();
  B.add(o + 4, 1, 'hdr', t('Block type', 'Blok türü'), `${ty} (${typeName(t, ty)})`);
  const [tl, ln] = uvarint(b, o + 5, z);
  if (!ln) {
    B.add(o + 5, z - o - 5, 'dat', t('Block data', 'Blok verisi'), by(z - o - 5));
    return B.bad();
  }
  B.add(o + 5, ln, 'len', t('Timestamps length', 'Zaman damgaları uzunluğu'), by(tl), t('Varint: bytes of the timestamp section; the values section fills the rest of the block.', 'Varint: zaman damgası bölümünün byte sayısı; değer bölümü bloğun geri kalanını doldurur.'));
  const s = o + 5 + ln;
  const m = Math.min(s + tl, z);
  if (s + tl > z) B.bad();
  section(b, B, s, m, true, ty);
  section(b, B, m, z, false, ty);
}

function section(b: Uint8Array, B: Builder, a: number, z: number, time: boolean, ty: number) {
  const { t } = B;
  if (a >= z) return;
  const e = b[a]! >> 4;
  const name = encName(t, time, ty, e);
  B.add(a, 1, 'hdr', time ? t('Timestamp encoding', 'Zaman damgası kodlaması') : t('Value encoding', 'Değer kodlaması'), `${hx(b[a]!)}: ${name}`, t('High 4 bits: the encoding of this section.', 'Üst 4 bit: bu bölümün kodlaması.'));
  B.bits([
    { at: 4, w: 4, name: t('Encoding', 'Kodlama'), desc: name },
    time
      ? { at: 0, w: 4, name: t('Divisor exponent', 'Bölen üssü'), desc: t('Deltas are stored divided by 10 to this power.', 'Farklar 10’un bu kuvvetine bölünerek saklanır.') }
      : { at: 0, w: 4, name: t('Unused', 'Kullanılmıyor') },
  ]);
  let p = a + 1;
  if (time && e === 2 && p + 8 < z) {
    // RLE timestamps: first value, one delta, how many timestamps
    B.add(p, 8, 'hdr', t('First timestamp', 'İlk zaman damgası'), when(BigInt.asIntN(64, reader(b, false).big(p))));
    p += 8;
    const [d, dl] = uvarint(b, p, z);
    if (dl) {
      B.add(p, dl, 'hdr', t('Interval', 'Aralık'), `${(d * 10 ** (b[a]! & 15)) / 1e9} s`, t('Varint delta between timestamps, times 10 to the divisor exponent, in nanoseconds.', 'Zaman damgaları arasındaki varint fark; bölen üssü kadar 10 ile çarpılır, nanosaniye.'));
      p += dl;
      const [k, kl] = uvarint(b, p, z);
      if (kl) p = B.add(p, kl, 'len', t('Timestamp count', 'Zaman damgası sayısı'), k);
    }
  }
  if (p < z)
    B.add(p, z - p, 'dat', time ? t('Encoded timestamps', 'Kodlanmış zaman damgaları') : t('Encoded values', 'Kodlanmış değerler'), by(z - p), t(`${name}-encoded data, shown without decoding.`, `${name} ile kodlanmış veri, çözülmeden gösterilir.`));
}
