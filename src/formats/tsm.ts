import { by, crc32, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Blocks and index entries mapped one by one; the rest are read and checked too, but shown as one field per run. */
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

/** Nanoseconds since 1970 as an ISO date with every digit; trailing zeros go in groups of three. */
const when = (ns: bigint) => {
  const f = ((ns % 1_000_000_000n) + 1_000_000_000n) % 1_000_000_000n; // BigInt division rounds toward zero; times before 1970 need the floor
  const frac = String(f).padStart(9, '0').replace(/(000){1,3}$/, '');
  return new Date(Number((ns - f) / 1_000_000n)).toISOString().replace('.000Z', (frac && '.' + frac) + 'Z');
};

export function tsm(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const n = b.length;
  tour(b, B);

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
  /** Keeps the block the entry at `o` points to; false when it cannot be one. A block holds at least its CRC, type byte, varint length and one section byte. */
  const keep = (o: number) => {
    const off = r.big(o + 16);
    const sz = r.u32(o + 24);
    const ok = off >= HDR && sz > 6 && off + BigInt(sz) <= io;
    if (ok) blocks.push({ o: Number(off), z: Number(off) + sz });
    return ok;
  };
  /** Reads k entries from `o` without mapping them: how many are whole and how many point to no possible block. */
  const skim = (o: number, k: number) => {
    const whole = Math.min(k, Math.floor((end - o) / ENTRY));
    let bad = 0;
    for (let i = 0; i < whole; i++) if (!keep(o + i * ENTRY)) bad++;
    return [whole, bad] as const;
  };
  /** One field for index bytes [o, z) that were read but not mapped; its colour is a size field’s, as the entries hold offsets and sizes. */
  const rest = (o: number, z: number, name: string, what: string, bad: number, cut: boolean) => {
    B.add(o, z - o, cut || !what ? 'dat' : 'len', name, what ? `${by(z - o)} · ${what}${bad ? t(`, ${bad} with an impossible offset or size`, `, ${bad} tanesinin ofseti ya da boyutu olanaksız`) : ''}` : by(z - o), what ? t('Read and followed to the blocks like the entries before, but not mapped one by one.', 'Önceki girdiler gibi okunur ve blokları izlenir, ama tek tek gösterilmez.') : '');
    if (cut || bad) B.bad();
  };
  while (p < end) {
    if (p + 2 > end) {
      B.add(p, end - p, 'dat', t('More index', 'Dizinin devamı'), by(end - p));
      break;
    }
    if (items >= MAX_ITEMS) {
      let [q, keys, ents, bad, cut] = [p, 0, 0, 0, false];
      while (q < end && !cut) {
        const kl = q + 2 <= end ? r.u16(q) : 0;
        if ((cut = q + 5 + kl > end)) break;
        const cnt = r.u16(q + 3 + kl);
        q += 5 + kl;
        const [whole, wrong] = skim(q, cnt);
        keys++;
        ents += whole;
        bad += wrong;
        cut = whole < cnt;
        q += whole * ENTRY;
      }
      B.group(t('More index', 'Dizinin devamı'));
      rest(p, end, t('More index', 'Dizinin devamı'), t(`${keys} keys, ${ents} entries`, `${keys} anahtar, ${ents} girdi`), bad, cut);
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
        const [whole, bad] = skim(p, cnt - i);
        rest(p, z, t('More index entries', 'Diğer dizin girdileri'), whole ? t(`${whole} entries`, `${whole} girdi`) : '', bad, whole < cnt - i);
        p = z;
        break;
      }
      const [mn, mx, off, sz] = [BigInt.asIntN(64, r.big(p)), BigInt.asIntN(64, r.big(p + 8)), r.big(p + 16), r.u32(p + 24)];
      B.add(p, 8, 'hdr', t('Min time', 'En erken zaman'), when(mn), t('Earliest timestamp in the block, in nanoseconds since 1970 UTC.', 'Bloktaki en erken zaman damgası, 1970 UTC’den beri nanosaniye.'));
      B.add(p + 8, 8, 'hdr', t('Max time', 'En geç zaman'), when(mx));
      B.add(p + 16, 8, 'len', t('Block offset', 'Blok ofseti'), hx(off), t('Where the block’s CRC-32 starts.', 'Bloğun CRC-32’sinin başladığı yer.'));
      if (!keep(p)) B.bad(off + BigInt(sz) > BigInt(n));
      B.add(p + 24, 4, 'len', t('Block size', 'Blok boyutu'), by(sz), t('Bytes of the block, its 4-byte CRC included.', 'Bloğun byte sayısı, 4 byte’lık CRC dahil.'));
      p += ENTRY;
    }
  }

  // Data blocks, in file order; bytes no entry points to stay one field.
  blocks.sort((x, y) => x.o - y.o);
  let cur = HDR;
  let i = 0;
  const stray = (o: number, z: number) => {
    B.group(t('Data blocks', 'Veri blokları'));
    B.add(o, z - o, 'dat', t('Unreferenced block data', 'Başvurulmayan blok verisi'), by(z - o), t('Bytes between the header and the index that no index entry points to.', 'Başlık ile dizin arasında hiçbir dizin girdisinin göstermediği byte’lar.'));
  };
  // blocks past the cap, joined while they touch
  let run: { o: number; z: number; n: number; bad: number; first: number } | undefined;
  const flush = () => {
    if (!run) return;
    const { o, z, n: k, bad, first } = run;
    B.group(t('More blocks', 'Diğer bloklar'));
    B.add(o, z - o, 'dat', t('More blocks', 'Diğer bloklar'), `${by(z - o)} · ` + t(`${k} block${k === 1 ? '' : 's'}, CRC-32 `, `${k} blok, CRC-32 `) + (bad ? t(`MISMATCH in ${bad}, the first at ${hx(first)}`, `${bad} blokta UYUŞMUYOR, ilki ${hx(first)} konumunda`) : t('valid', 'doğru')), t(`Only the first ${MAX_ITEMS} blocks are mapped one by one; the CRC-32 of each of these is checked too.`, `Yalnızca ilk ${MAX_ITEMS} blok tek tek gösterilir; bunların her birinin CRC-32’si de denetlenir.`));
    if (bad) B.bad();
    run = undefined;
  };
  for (const { o, z } of blocks) {
    if (o < cur) continue;
    if (o > cur) {
      flush();
      stray(cur, o);
    }
    if (i < MAX_ITEMS) block(b, B, o, z, ++i);
    else {
      run ??= { o, z, n: 0, bad: 0, first: 0 };
      run.z = z;
      run.n++;
      if (crc32(b, o + 4, z) !== r.u32(o) && !run.bad++) run.first = o;
    }
    cur = z;
  }
  flush();
  if (cur < idx) stray(cur, idx);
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

/** A key as the tour quotes it: a long one is cut, the field keeps it whole. */
const clip = (s: string) => (s.length > 60 ? s.slice(0, 60) + '…' : s);

/** Keys walked one by one and blocks followed one by one in the read-order tour. */
const TOUR_KEYS = 6;
const TOUR_BLOCKS = 4;

/** The read-order tour, as tsm1’s reader works: header, footer, the index key by key, then each entry to its block. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const n = b.length;
  if (n < HDR + FOOTER) return B.step(0, n, t(
    `The file is only ${size(t, n)} long: a TSM file needs the 5-byte header and the 8-byte footer, so there is no index to read.`,
    `Dosya yalnızca ${size(t, n)} uzunluğunda: bir TSM dosyası 5 byte’lık başlığı ve 8 byte’lık alt bilgiyi gerektirir, bu yüzden okunacak dizin yok.`,
  ));
  const magic = r.u32(0) === 0x16d116d1;
  B.step(0, HDR, t(
    `Check the header: the magic is ${magic ? '16 D1 16 D1, as required' : `${hx(r.u32(0))}, not 0x16D116D1`}, and the version byte is ${b[4]}${b[4] === 1 ? ', the only version defined' : ', but 1 is the only version defined'}.`,
    `Başlığı denetle: sihirli sayı ${magic ? 'gerektiği gibi 16 D1 16 D1' : `${hx(r.u32(0))}, 0x16D116D1 değil`}, sürüm byte’ı ${b[4]}${b[4] === 1 ? '; tanımlı tek sürüm budur' : ', ama tanımlı tek sürüm 1'}.`,
  ));
  const end = n - FOOTER;
  const io = r.big(end);
  if (io < HDR || io > end) return B.step(end, FOOTER, t(
    `Read the last 8 bytes, the index offset: ${hx(io)}. It does not fall between the header and the footer at ${hx(end)}, so there is no index to read and the blocks cannot be found.`,
    `Son 8 byte’ı, dizin ofsetini oku: ${hx(io)}. Bu değer başlık ile ${hx(end)} konumundaki alt bilgi arasına düşmüyor; okunacak dizin yok, bloklar bulunamaz.`,
  ));
  const idx = Number(io);
  B.step(end, FOOTER, t(
    `Jump to the end first: the last 8 bytes give the index offset, ${hx(idx)}. The index runs from there to the footer at ${hx(end)}, ${size(t, end - idx)}.` + (idx === end ? ' It is empty: the file holds no keys.' : ''),
    `Önce sona atla: son 8 byte dizin ofsetini verir, ${hx(idx)}. Dizin oradan ${hx(end)} konumundaki alt bilgiye dek uzanır, ${size(t, end - idx)}.` + (idx === end ? ' Dizin boş: dosyada hiç anahtar yok.' : ''),
  ));

  // The index walk: per key a length, the key, the type, a count, then 28-byte entries.
  const follow: { key: string; k: number; e: number; ty: number }[] = [];
  let more = false;
  let p = idx;
  for (let i = 0; p < end; i++) {
    if (i === TOUR_KEYS) {
      B.step(p, end - p, t(
        `The rest of the index, ${size(t, end - p)} up to the footer, is walked the same way, key by key.`,
        `Dizinin geri kalanı, alt bilgiye dek ${size(t, end - p)}, aynı biçimde anahtar anahtar okunur.`,
      ));
      more = true;
      break;
    }
    const kl = p + 2 <= end ? r.u16(p) : 0;
    if (p + 5 + kl > end) {
      B.step(p, end - p, p + 2 > end
        ? t(`Only ${size(t, end - p)} of the index are left before the footer, too few for a key length: the index is cut short.`, `Alt bilgiden önce dizinden yalnızca ${size(t, end - p)} kaldı, bir anahtar uzunluğuna yetmez: dizin kesik.`)
        : t(`Key ${i + 1} says its key is ${size(t, kl)} long, but with its type and entry count it would run past the footer at ${hx(end)}: the index is cut short.`, `${i + 1}. anahtar uzunluğunun ${size(t, kl)} olduğunu söylüyor, ama türü ve girdi sayısıyla birlikte ${hx(end)} konumundaki alt bilgiyi aşar: dizin kesik.`));
      break;
    }
    const key = clip(r.utf(p + 2, kl));
    const ty = b[p + 2 + kl]!;
    const cnt = r.u16(p + 3 + kl);
    B.step(p, 5 + kl, t(
      `${i ? 'Read' : 'Walk the index from its start: read'} key ${i + 1} at ${hx(p)}. Its length says ${size(t, kl)}, the key is “${key}”, then come block type ${ty} (${typeName(t, ty)}) and an entry count of ${cnt}.`,
      `${i ? '' : 'Dizinin başından başla: '}${hx(p)} konumundaki ${i + 1}. anahtarı oku. Uzunluğu ${size(t, kl)}, anahtar “${key}”; ardından blok türü ${ty} (${typeName(t, ty)}) ve girdi sayısı ${cnt} gelir.`,
    ));
    p += 5 + kl;
    if (!cnt) continue;
    const fit = Math.min(cnt, Math.floor((end - p) / ENTRY));
    if (!fit) {
      B.step(p, end - p, t(
        `${cnt === 1 ? 'Its one entry needs' : `Its ${cnt} entries need`} ${size(t, cnt * ENTRY)}, but only ${size(t, end - p)} are left before the footer: not one whole entry, so no block can be found.`,
        `${cnt === 1 ? 'Tek girdisi' : `${cnt} girdisi`} ${size(t, cnt * ENTRY)} ister, ama alt bilgiden önce yalnızca ${size(t, end - p)} kaldı: tek bir tam girdi bile yok, blok bulunamaz.`,
      ));
      break;
    }
    const last = p + (fit - 1) * ENTRY;
    const [mn, mx] = [when(BigInt.asIntN(64, r.big(p))), when(BigInt.asIntN(64, r.big(last + 8)))];
    B.step(p, fit * ENTRY, t(
      `Read ${fit === cnt ? (cnt === 1 ? 'its one entry, 28 bytes' : `its ${cnt} entries, 28 bytes each`) : `only ${fit} of its ${cnt} entries, 28 bytes each, all that fit before the footer`}: min time, max time, block offset, block size. ${fit === 1 ? `Its min time, ${mn}, and max time, ${mx},` : `The first min time, ${mn}, and the last max time, ${mx},`} give the key’s time span.`,
      `${fit === cnt ? (cnt === 1 ? 'Tek girdisini oku, 28 byte' : `${cnt} girdisini oku, her biri 28 byte`) : `${cnt} girdisinden yalnızca alt bilgiden önce sığan ${fit} tanesini oku, her biri 28 byte`}: en erken zaman, en geç zaman, blok ofseti, blok boyutu. ${fit === 1 ? 'En erken' : 'İlk en erken'} zaman (${mn}) ile ${fit === 1 ? 'en geç' : 'son en geç'} zaman (${mx}) anahtarın zaman aralığını verir.`,
    ));
    for (let k = 0; k < fit; k++) {
      if (follow.length < TOUR_BLOCKS) follow.push({ key, k: k + 1, e: p + k * ENTRY, ty });
      else more = true;
    }
    p += fit * ENTRY;
    if (fit < cnt) break;
  }

  for (const { key, k, e, ty } of follow) {
    const off = r.big(e + 16);
    const sz = r.u32(e + 24);
    // a block holds at least its CRC and its type byte
    if (off < HDR || sz < 5 || off + BigInt(sz) > io) {
      B.step(e + 16, 12, t(
        `Entry ${k} of “${key}” puts its block at ${hx(off)}, ${size(t, sz)}, which does not fit between the header and the index at ${hx(idx)}: there is no block to read.`,
        `“${key}” anahtarının ${k}. girdisi bloğunu ${hx(off)} konumuna, ${size(t, sz)} olarak koyuyor; bu, başlık ile ${hx(idx)} konumundaki dizin arasına sığmıyor: okunacak blok yok.`,
      ));
      continue;
    }
    const o = Number(off);
    const z = o + sz;
    const c = r.u32(o);
    const ok = crc32(b, o + 4, z) === c;
    B.step(o, 4, t(
      `Follow entry ${k} of “${key}” to its block at ${hx(o)}, ${size(t, sz)}. The block starts with its CRC-32, ${hx(c)}, over the ${size(t, sz - 4)} after it, ${hx(o + 4)} to ${hx(z)}; recomputed here it ${ok ? 'matches' : 'does NOT match'}.`,
      `“${key}” anahtarının ${k}. girdisini izleyerek ${hx(o)} konumundaki bloğuna git, ${size(t, sz)}. Blok, ardındaki ${size(t, sz - 4)} (${hx(o + 4)} ile ${hx(z)} arası) üzerinden hesaplanan CRC-32 ile başlar: ${hx(c)}; burada yeniden hesaplanan değer ${ok ? 'uyuşuyor' : 'UYUŞMUYOR'}.`,
    ));
    const bt = b[o + 4]!;
    const same = bt === ty ? t(', as the index says', ', dizinin dediği gibi') : t(`, but the index says ${ty}`, `, ama dizin ${ty} diyor`);
    const [tl, ln] = uvarint(b, o + 5, z);
    if (!ln) {
      B.step(o + 4, z - o - 4, t(
        `Block type ${bt} (${typeName(t, bt)})${same}. The varint for the timestamps length does not end inside the block, so its two sections cannot be told apart.`,
        `Blok türü ${bt} (${typeName(t, bt)})${same}. Zaman damgaları uzunluğunun varint’i blok içinde bitmiyor; iki bölüm birbirinden ayrılamaz.`,
      ));
      continue;
    }
    const s = o + 5 + ln;
    const m = s + tl;
    if (m > z) {
      B.step(o + 4, 1 + ln, t(
        `Block type ${bt} (${typeName(t, bt)})${same}. The varint says the timestamps take ${size(t, tl)}, but only ${size(t, z - s)} are left in the block.`,
        `Blok türü ${bt} (${typeName(t, bt)})${same}. Varint, zaman damgalarının ${size(t, tl)} tuttuğunu söylüyor, ama blokta yalnızca ${size(t, z - s)} kaldı.`,
      ));
      continue;
    }
    B.step(o + 4, 1 + ln, t(
      `Block type ${bt} (${typeName(t, bt)})${same}. The varint says the timestamps take ${size(t, tl)}, ${hx(s)} to ${hx(m)}; the values fill the rest of the block, ${size(t, z - m)}.`,
      `Blok türü ${bt} (${typeName(t, bt)})${same}. Varint, zaman damgalarının ${size(t, tl)} tuttuğunu söylüyor (${hx(s)} ile ${hx(m)} arası); değerler bloğun geri kalanını doldurur: ${size(t, z - m)}.`,
    ));
    if (tl) B.step(s, tl, sect(b, B, s, m, true, bt));
    if (m < z) B.step(m, z - m, sect(b, B, m, z, false, bt));
  }
  if (more && idx > HDR) B.step(HDR, idx - HDR, t(
    `The remaining entries lead to their blocks the same way; the blocks lie between the header and the index, ${hx(HDR)} to ${hx(idx)}.`,
    `Kalan girdiler de bloklarına aynı biçimde götürür; bloklar başlık ile dizin arasında, ${hx(HDR)} ile ${hx(idx)} arasındadır.`,
  ));
}

/** Tour sentence for one block section [a, z): its encoding byte and what this page reads of it. */
function sect(b: Uint8Array, B: Builder, a: number, z: number, time: boolean, ty: number) {
  const { t } = B;
  const e = b[a]! >> 4;
  const x = b[a]! & 15;
  const name = encName(t, time, ty, e);
  const what = time ? t('Timestamps', 'Zaman damgaları') : t('Values', 'Değerler');
  let say = t(`${what}: the first byte, ${hx(b[a]!)}, has ${e} in its high 4 bits: ${name}.`, `${what}: ilk byte ${hx(b[a]!)}, üst 4 bitinde ${e} var: ${name}.`);
  // tsm1 stores even uncompressed sections delta-encoded: timestamps as the first one then deltas, integers as zigzag deltas
  if (e === 0 && (time || ty === 1 || ty === 4) && (z - a - 1) % 8 === 0)
    return say + t(
      ` The other ${size(t, z - a - 1)} are (${z - a} − 1) / 8 = ${(z - a - 1) / 8} words of 8 bytes, ${time ? 'the first timestamp, then each the difference from the one before' : 'each value’s difference from the one before, zigzag-encoded'}.`,
      ` Kalan ${size(t, z - a - 1)}, (${z - a} − 1) / 8 = ${(z - a - 1) / 8} adet 8 byte’lık sözcüktür: ${time ? 'ilk zaman damgası, ardından her biri bir öncekinden farkı' : 'her değerin bir öncekinden farkı, zigzag ile kodlanmış'}.`,
    );
  if (time && (e === 1 || e === 2)) say += t(` The low 4 bits, ${x}, say the deltas are stored divided by 10^${x}.`, ` Alt 4 bit (${x}), farkların 10^${x} ile bölünerek saklandığını söyler.`);
  if (time && e === 2 && a + 9 < z) {
    const [d, dl] = uvarint(b, a + 9, z);
    const [k, kl] = dl ? uvarint(b, a + 9 + dl, z) : [0, 0];
    if (kl) return say + t(
      ` Run-length: the first timestamp ${when(BigInt.asIntN(64, reader(b, false).big(a + 1)))}, then every ${(d * 10 ** x) / 1e9} s (${d} × 10^${x} ns), ${k} timestamps in all.`,
      ` Tekrar uzunluğu: ilk zaman damgası ${when(BigInt.asIntN(64, reader(b, false).big(a + 1)))}, ardından ${(d * 10 ** x) / 1e9} saniyede bir (${d} × 10^${x} ns), toplam ${k} zaman damgası.`,
    );
  }
  return say + t(` The other ${size(t, z - a - 1)} are not decoded on this page.`, ` Kalan ${size(t, z - a - 1)} bu sayfada çözülmez.`);
}
