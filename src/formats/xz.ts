import { at, by, crc32, hx, H2, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { inside } from '../core/listing';
import type { ArchiveEntry } from '../core/listing';
import { crc64, unxz } from '../core/lzma';
import type { Unxz } from '../core/lzma';
import { size } from '../core/model';
import type { Bit, Builder } from '../core/model';

const MAGIC = '\xfd7zXZ\0';
/** Chunks mapped one by one per file; a chunk packs at most 64 KB, so a large file has many thousands of them. */
const CHUNKS_MAX = 4000;
/** Blocks and streams the read-order tour walks one by one before it sums up the rest. */
const TOUR_MAX = 2;

const CHECK: Record<number, string> = { 0: 'None', 1: 'CRC-32', 4: 'CRC-64', 10: 'SHA-256' };
const FILTER: Record<number, string> = { 3: 'Delta', 4: 'BCJ x86', 5: 'BCJ PowerPC', 6: 'BCJ IA-64', 7: 'BCJ ARM', 8: 'BCJ ARM Thumb', 9: 'BCJ SPARC', 10: 'BCJ ARM64', 11: 'BCJ RISC-V', 33: 'LZMA2' };

/** The map and the listing unpack the same file, so the result is kept as long as its bytes are. */
const results = new WeakMap<Uint8Array, Unxz>();
function unpacked(b: Uint8Array) {
  let r = results.get(b);
  if (!r) results.set(b, (r = unxz(b)));
  return r;
}

/** The files of an .xz-compressed tar, or the one file any other .xz holds; null when no block starts. */
export function xzEntries(b: Uint8Array): ArchiveEntry[] | null {
  const r = unpacked(b);
  if (r.no && !r.out.length) return [{ path: '', size: -1, o: 0, dir: false, no: 'LZMA2 + ' + r.no }];
  if (!r.starts.length && !r.end) return null;
  return inside(b, 'xz', { ...r, bad: !r.over && (r.err || !r.end) });
}

/** The LZMA2 chunks from p up to the 00 byte that ends them, read by their headers alone. */
function chunksOf(b: Uint8Array, p: number, max: number) {
  const c = { list: [] as number[], n: 0, end: p, made: 0, stop: '' as '' | 'cut' | 'bad' };
  let props = false;
  for (let dict = false; ; c.n++) {
    c.end = p;
    if (p >= b.length) return { ...c, stop: 'cut' as const };
    const x = b[p]!;
    if (!x) return c;
    // the first chunk resets the dictionary, and new properties come before the first LZMA data after a reset
    if (x === 1) props = false;
    if ((x > 2 && x < 0x80) || (!dict && x !== 1 && x < 0xe0) || (x >= 0x80 && !props && x < 0xc0)) return { ...c, stop: 'bad' as const };
    if (c.n < max) c.list.push(p);
    const { head, made, packed } = chunk(b, p);
    if (p + head > b.length) return { ...c, n: c.n + 1, stop: 'cut' as const };
    if (x >= 0xc0 && !lcLpPb(b[p + 5]!)) return { ...c, n: c.n + 1, stop: 'bad' as const };
    dict = true;
    props ||= x >= 0xc0;
    c.made += made;
    p += head + packed;
    if (p > b.length) return { ...c, n: c.n + 1, stop: 'cut' as const };
  }
}

/** Sizes of the chunk at p: its header, what it unpacks to and its data. */
function chunk(b: Uint8Array, p: number) {
  const x = b[p]!;
  const be = (o: number) => ((b[o] ?? 0) << 8) | (b[o + 1] ?? 0);
  if (x < 0x80) return { head: 3, made: be(p + 1) + 1, packed: be(p + 1) + 1 };
  return { head: x >= 0xc0 ? 6 : 5, made: (((x & 31) << 16) | be(p + 1)) + 1, packed: be(p + 3) + 1 };
}

/** The LZMA properties byte in words, or '' when it is not a valid one. */
function lcLpPb(x: number) {
  const [lc, lp, pb] = [x % 9, Math.floor(x / 9) % 5, Math.floor(x / 45)];
  return x < 225 && lc + lp <= 4 ? `lc ${lc}, lp ${lp}, pb ${pb}` : '';
}

const control = (t: T, x: number) =>
  !x ? t('end of the chunks', 'parçaların sonu')
  : x === 1 ? t('stored, dictionary reset', 'sıkıştırılmamış, sözlük sıfırlanır')
  : x === 2 ? t('stored', 'sıkıştırılmamış')
  : x < 0x80 ? t('not a valid chunk type', 'geçerli bir parça türü değil')
  : 'LZMA' + [t(', state kept', ', durum korunur'), t(', state reset', ', durum sıfırlanır'), t(', state reset, new properties', ', durum sıfırlanır, yeni özellikler'), t(', dictionary and state reset, new properties', ', sözlük ve durum sıfırlanır, yeni özellikler')][(x >> 5) & 3];

const dictSize = (x: number) => (x > 40 ? -1 : x === 40 ? 2 ** 32 - 1 : (2 | (x & 1)) * 2 ** ((x >> 1) + 11));

export function xz(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  // where only the end of the file matters, its structure and CRC-32s tell enough
  const res = B.quick ? null : unpacked(b);
  /** Whether each check has to be computed again: when all was well, unpacking compared them all. */
  const doubt = !!res && (res.err || !res.end);
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  let blocks = 0;
  let streams = 0;
  let mapped = 0;
  let total = 0;
  let p = 0;
  /** xz stopped at damage, though the map can go on; the tour stops with it. */
  let halted = false;
  const step: Builder['step'] = (o, n, say) => halted || B.step(o, n, say);
  const HALT = t(' xz stops here with “Compressed data is corrupt”.', ' xz burada “Compressed data is corrupt” hatasıyla durur.');

  /** Adds a field, which may be cut; false when the file ends in or before it. */
  const put = (n: number, k: Parameters<Builder['add']>[2], name: string, val: () => string, desc: string) => {
    if (p >= len) return B.short(len), false;
    const whole = p + n <= len;
    p = B.add(p, n, k, name, whole ? val() : '', desc);
    return whole;
  };
  /** What follows damage: without a sound structure before it, nothing in it can be placed. */
  const rest = () => {
    if (p >= len) return;
    B.group(t('Rest of the file', 'Dosyanın kalanı'));
    B.add(p, len - p, 'dat', t('Bytes after the damage', 'Hasardan sonraki byte’lar'), by(len - p), t('The structure breaks before these bytes, so nothing says what they are.', 'Yapı bu byte’lardan önce bozuluyor; bu yüzden ne olduklarını hiçbir şey söylemiyor.'));
  };
  const cutStep = (o: number) => step(Math.min(o, len - 1), len, t(
    `The file ends at ${hx(len)}, before this part is complete: xz stops with “Unexpected end of input”.`,
    `Dosya, bu kısım tamamlanmadan ${hx(len)} konumunda bitiyor: xz “Unexpected end of input” hatasıyla durur.`,
  ));
  const badStep = (o: number, en: string, tr: string) => step(o, 1, t(`${en} xz stops here with an error.`, `${tr} xz burada hatayla durur.`));
  /** A number of 7 bits per byte, low ones first, before z; -1 when there is none. */
  const vli = (o: number, z: number): [v: number, n: number] => {
    for (let k = 0, v = 0; k < 9 && o + k < z; k++) {
      const c = b[o + k]!;
      v += (c & 127) * 2 ** (7 * k);
      if (c < 128) return [c || !k ? v : -1, k + 1];
    }
    return [-1, 0];
  };
  const crcField = (a: number, name: string, what: string) => {
    const ok = p + 4 <= len && crc32(b, a, p) === r.u32(p);
    const whole = put(4, 'chk', name, () => hx(r.u32(p)) + (ok ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), what);
    if (whole && !ok) B.bad();
    return ok;
  };

  while (p < len) {
    const q = p;
    if (!stream(++streams)) return;
    let z = p;
    while (z < len && !b[z]) z++;
    const more = at(b, z, MAGIC);
    if (z > p && (more || z === len)) {
      B.group(t('Stream padding', 'Akış dolgusu'));
      const odd = (z - p) % 4;
      B.add(p, z - p, 'hdr', t('Stream padding', 'Akış dolgusu'), by(z - p) + (odd ? t(' · not a multiple of 4', ' · 4’ün katı değil') : ''), t('Zero bytes between or after streams; their number must be a multiple of 4.', 'Akışların arasındaki ya da sonrasındaki sıfır byte’lar; sayıları 4’ün katı olmalıdır.'));
      if (odd) B.bad('error');
      p = z;
    }
    if (more) continue;
    if (p < len) {
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(p, len - p, 'dat', t('Trailing data', 'Sondaki veri'), by(len - p), t('Bytes after the last stream that do not start another one. xz unpacks what comes before them, then reports an error.', 'Son akıştan sonra gelen ve yeni bir akış başlatmayan byte’lar. xz öncesini açar, ardından hata verir.'));
      B.bad('warn');
      B.trailing();
      step(p, len - p, t(`The ${size(t, len - p)} after the last stream start no other one: xz reports an error after unpacking what comes before them.`, `Son akıştan sonraki ${size(t, len - p)} yeni bir akış başlatmıyor: xz öncesini açtıktan sonra hata verir.`));
    } else if (streams > TOUR_MAX) {
      step(q, len - q, t(`The streams from number ${TOUR_MAX + 1} to ${num(streams)} are read the same way. All of them give ${size(t, total)}, joined in order.`, `${TOUR_MAX + 1}. akıştan ${num(streams)}. akışa kadar olanlar aynı biçimde okunur. Hepsi birlikte, sırayla eklenmiş ${size(t, total)} verir.`));
    }
    return;
  }

  /** Maps the stream at p; false when the rest of the file cannot be placed. */
  function stream(k: number): boolean {
    const g = (s: string) => (k > 1 ? `${s} ${k}` : s);
    const told = k <= TOUR_MAX;
    const q = p;
    B.group(g(t('Stream header', 'Akış başlığı')));
    if (!put(6, 'sig', t('Signature', 'İmza'), () => 'FD 37 7A 58 5A 00', t('FD, “7zXZ” and a zero byte: every XZ stream starts with them.', 'FD, “7zXZ” ve bir sıfır byte’ı: her XZ akışı bunlarla başlar.'))) return cutStep(q), false;
    const id = b[q + 7] ?? 0;
    const width = id && 4 << (((id - 1) / 3) | 0);
    const kind = CHECK[id] ?? '#' + id;
    const fine = !b[q + 6] && id < 16;
    const flags = () => `${H2[b[p]!]} ${H2[b[p + 1]!]} · ` + (fine ? (id ? kind : t('no check', 'sağlama yok')) : t('not a valid value', 'geçerli bir değer değil'));
    if (!put(2, 'hdr', t('Stream flags', 'Akış bayrakları'), flags, t('The first byte is 0. The low half of the second names the check of the unpacked data in every block: 0 none, 1 CRC-32, 4 CRC-64, A SHA-256; the other values are reserved.', 'İlk byte 0’dır. İkincinin düşük yarısı her bloktaki açılmış verinin sağlamasını belirtir: 0 yok, 1 CRC-32, 4 CRC-64, A SHA-256; öteki değerler ayrılmıştır.'))) return cutStep(q), false;
    if (!fine) B.bad('error');
    const sound = crcField(q + 6, t('Header CRC-32', 'Başlık CRC-32'), t('CRC-32 of the two stream flags bytes. This site recomputes and compares it.', 'İki akış bayrağı byte’ının CRC-32’si. Bu site yeniden hesaplayıp karşılaştırır.'));
    if (p > len || len < q + 12) return cutStep(q), false;
    if (told) step(q, 12, t(
      `${k > 1 ? `Stream ${k} starts at ${hx(q)}: check` : 'Check'} the 6-byte signature FD 37 7A 58 5A 00, then read the stream flags at ${hx(q + 6)}: ${H2[b[q + 6]!]} ${H2[id]}, ${!fine ? 'which is not valid' : id ? `so every block ends with a ${CHECK[id] ? kind : 'reserved'} check of ${size(t, width)}` : 'so the blocks carry no check'}. The CRC-32 of the flags ${sound ? 'matches.' : 'does not match: the header is damaged.' + HALT}`,
      `${k > 1 ? `${k}. akış ${hx(q)} konumunda başlıyor: 6` : '6'} byte’lık FD 37 7A 58 5A 00 imzasını denetle, sonra ${hx(q + 6)} konumundaki akış bayraklarını oku: ${H2[b[q + 6]!]} ${H2[id]}; ${!fine ? 'bu değer geçerli değil' : id ? `her blok ${size(t, width)} tutan ${CHECK[id] ? `bir ${kind} sağlamasıyla` : 'ayrılmış türde bir sağlamayla'} biter` : 'bloklarda sağlama yok'}. Bayrakların CRC-32 değeri ${sound ? 'eşleşiyor.' : 'eşleşmiyor: başlık bozuk.' + HALT}`,
    ));
    halted ||= !sound;
    if (!fine) return rest(), false;

    const records: number[] = [];
    let first = p;
    const before = total;
    while (b[p]) {
      const n = records.length / 2 + 1;
      if (!block(id, width, kind, records, told && n <= TOUR_MAX)) return false;
      if (n === TOUR_MAX) first = p;
    }
    if (p >= len) return B.short(len), cutStep(q), false;
    const count = records.length / 2;
    if (told && count > TOUR_MAX) step(first, p - first, t(`The other ${num(count - TOUR_MAX)} blocks of the stream are read the same way, up to ${hx(p)}.`, `Akışın öteki ${num(count - TOUR_MAX)} bloğu ${hx(p)} konumuna kadar aynı biçimde okunur.`));

    // the index: every block again, so that a reader finds them from the end of the file
    const index = p;
    B.group(g(t('Index', 'Dizin')));
    put(1, 'hdr', t('Index indicator', 'Dizin göstergesi'), () => '0x00', t('Zero where a block header would have its size: the blocks are over and the index starts.', 'Blok başlığının boyutunun duracağı yerde sıfır: bloklar bitti, dizin başlıyor.'));
    const value = (name: string, want: number, desc: string): boolean => {
      const [v, n] = vli(p, len);
      if (v < 0) {
        const cut = p + 9 > len;
        if (p < len) B.add(p, Math.min(9, len - p), 'len', name, t('no number ends here', 'burada biten bir sayı yok'), desc), cut || B.bad('error');
        p = Math.min(len, p + 9);
        if (cut) B.short(len), cutStep(index);
        else badStep(index, 'The index is damaged.', 'Dizin bozuk.'), rest();
        return false;
      }
      p = B.add(p, n, 'len', name, (name === COUNT ? String(v) : by(v)) + (v === want ? '' : t(` · MISMATCH, the blocks give ${want}`, ` · UYUŞMUYOR, bloklara göre ${want}`)), desc);
      if (v !== want) B.bad('error');
      return true;
    };
    const COUNT = t('Number of records', 'Kayıt sayısı');
    const at0 = p;
    if (!value(COUNT, count, t('One record for each block of the stream.', 'Akışın her bloğu için bir kayıt.'))) return false;
    if (vli(at0, len)[0] !== count) return badStep(at0, `The index counts another number of blocks than the ${num(count)} read.`, `Dizin, okunan ${num(count)} bloktan farklı bir sayı veriyor.`), rest(), false;
    for (let i = 0; i < count; i++) {
      const n = blocks - count + i + 1;
      if (!value(t(`Block ${n}: unpadded size`, `Blok ${n}: dolgusuz boyut`), records[2 * i]!, t('Size of the block in the file: its header, compressed data and check, without the padding.', 'Bloğun dosyadaki boyutu: başlığı, sıkıştırılmış verisi ve sağlaması; dolgu sayılmaz.'))) return false;
      if (!value(t(`Block ${n}: unpacked size`, `Blok ${n}: açık boyut`), records[2 * i + 1]!, t('Size of the block’s data after unpacking.', 'Blok verisinin açıldıktan sonraki boyutu.'))) return false;
    }
    if ((p - index) % 4 && !zeros(4 - ((p - index) % 4), t('Index padding', 'Dizin dolgusu'))) return cutStep(index), false;
    const okIndex = crcField(index, t('Index CRC-32', 'Dizin CRC-32'), t('CRC-32 of the index from its indicator to its padding. This site recomputes and compares it.', 'Göstergesinden dolgusuna kadar dizinin CRC-32’si. Bu site yeniden hesaplayıp karşılaştırır.'));
    if (p >= len) return B.short(len), cutStep(index), false;
    const foot = p;
    if (told) step(index, foot - index, t(
      `The byte at ${hx(index)} is 00, not a block size: the index starts. It lists ${num(count)} block${count === 1 ? '' : 's'}, ${size(t, total - before)} unpacked, and must agree with what was read. Its CRC-32 ${okIndex ? 'matches.' : 'does not match: the index is damaged.' + HALT}`,
      `${hx(index)} konumundaki byte 00; bir blok boyutu değil, dizin başlıyor. Dizin ${num(count)} blok listeler (açılınca ${size(t, total - before)}) ve okunanla uyuşmalıdır. CRC-32 değeri ${okIndex ? 'eşleşiyor.' : 'eşleşmiyor: dizin bozuk.' + HALT}`,
    ));
    halted ||= !okIndex;

    // the footer: its CRC-32 comes first and covers the six bytes after it
    B.group(g(t('Stream footer', 'Akış kapanışı')));
    const okFoot = foot + 10 <= len && crc32(b, foot + 4, foot + 10) === r.u32(foot);
    if (!put(4, 'chk', t('Footer CRC-32', 'Kapanış CRC-32'), () => hx(r.u32(p)) + (foot + 10 > len ? '' : okFoot ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')), t('CRC-32 of the backward size and the stream flags after it. This site recomputes and compares it.', 'Ardından gelen geri boyutun ve akış bayraklarının CRC-32’si. Bu site yeniden hesaplayıp karşılaştırır.'))) return cutStep(foot), false;
    if (foot + 10 <= len && !okFoot) B.bad();
    const back = foot + 8 <= len ? (r.u32(foot + 4) + 1) * 4 : 0;
    if (!put(4, 'len', t('Backward size', 'Geri boyut'), () => by(back) + (back === foot - index ? '' : t(` · MISMATCH, the index has ${by(foot - index)}`, ` · UYUŞMUYOR, dizin ${by(foot - index)}`)), t('Size of the index, stored as a quarter of it minus 1: a reader that starts at the end of the file steps back this far.', 'Dizinin boyutu; dörtte birinin 1 eksiği olarak saklanır. Dosyanın sonundan başlayan bir okuyucu bu kadar geri gider.'))) return cutStep(foot), false;
    if (back !== foot - index) B.bad('error');
    const same = b[foot + 8] === b[q + 6] && b[foot + 9] === id;
    if (!put(2, 'hdr', t('Stream flags (copy)', 'Akış bayrakları (kopya)'), () => `${H2[b[p]!]} ${H2[b[p + 1]!]}` + (same ? t(' · as in the header', ' · başlıktakiyle aynı') : t(' · MISMATCH, not as in the header', ' · UYUŞMUYOR, başlıktakinden farklı')), t('The same two bytes as in the stream header.', 'Akış başlığındaki iki byte’ın aynısı.'))) return cutStep(foot), false;
    if (!same) B.bad('error');
    const closed = at(b, foot + 10, 'YZ');
    if (!put(2, 'sig', t('Footer signature', 'Kapanış imzası'), () => (closed ? '59 5A · YZ' : `${H2[b[p]!]} ${H2[b[p + 1]!]}` + t(' · not YZ', ' · YZ değil')), t('“YZ” ends every XZ stream.', '“YZ” her XZ akışını bitirir.'))) return cutStep(foot), false;
    if (!closed) B.bad('error');
    const good = okFoot && back === foot - index && same && closed;
    if (told) step(foot, 12, t(
      `Read the 12-byte footer: ${good ? `its CRC-32 matches, the backward size ${num(back)} is the size of the index, the flags repeat those of the header, and “YZ” ends the stream.` : 'it does not agree with the stream before it, so the footer is damaged.' + HALT}`,
      `12 byte’lık kapanışı oku: ${good ? `CRC-32 değeri eşleşiyor, geri boyut ${num(back)} dizinin boyutu, bayraklar başlıktakilerin aynısı ve “YZ” akışı bitiriyor.` : 'öncesindeki akışla uyuşmuyor; kapanış bozuk.' + HALT}`,
    ));
    halted ||= !good;
    if (!closed) return rest(), false;
    return true;
  }

  function zeros(n: number, name: string) {
    const dirty = b.subarray(p, p + n).some((x) => x);
    if (!put(n, 'hdr', name, () => by(n) + (dirty ? t(' · not zero', ' · sıfır değil') : ''), t('Zero bytes up to a multiple of 4.', '4’ün katına kadar sıfır byte’lar.'))) return false;
    if (dirty) B.bad('error');
    return true;
  }

  /** Maps the block at p: header, chunks, padding and check. */
  function block(id: number, width: number, kind: string, records: number[], told: boolean): boolean {
    const k = ++blocks;
    const h = p;
    const data = h + (b[h]! + 1) * 4;
    const z = data - 4;
    B.group(t(`Block ${k}: header`, `Blok ${k}: başlık`));
    put(1, 'len', t('Header size', 'Başlık boyutu'), () => by(data - h), t('Size of the block header with its CRC-32, stored as a quarter of it minus 1.', 'CRC-32’siyle birlikte blok başlığının boyutu; dörtte birinin 1 eksiği olarak saklanır.'));
    if (data > len) {
      if (p < len) B.add(p, data - p, 'hdr', t('Cut block header', 'Kesik blok başlığı'), by(data - p), t('The file ends inside this header.', 'Dosya bu başlığın içinde bitiyor.'));
      else B.short(len);
      return cutStep(h), false;
    }
    const flags = b[p]!;
    const nf = (flags & 3) + 1;
    put(1, 'hdr', t('Block flags', 'Blok bayrakları'), () => hx(flags) + ' · ' + t(`${nf} filter${nf > 1 ? 's' : ''}`, `${nf} filtre`) + (flags & 0x40 ? t(', compressed size', ', sıkıştırılmış boyut') : '') + (flags & 0x80 ? t(', unpacked size', ', açık boyut') : '') + (flags & 0x3c ? t(', reserved bits set', ', ayrılmış bitler dolu') : ''), t('How many filters the data went through, and which sizes this header gives.', 'Verinin kaç filtreden geçtiği ve bu başlığın hangi boyutları verdiği.'));
    B.bits([
      { at: 0, w: 2, name: t('Filters', 'Filtreler'), desc: t('Number of filters minus 1.', 'Filtre sayısının 1 eksiği.') },
      { at: 2, w: 4, name: t('Reserved', 'Ayrılmış'), desc: t('Must be zero.', 'Sıfır olmalı.') },
      { at: 6, name: t('Compressed size', 'Sıkıştırılmış boyut'), desc: t('The header gives the size of the compressed data.', 'Başlık sıkıştırılmış verinin boyutunu verir.') },
      { at: 7, name: t('Unpacked size', 'Açık boyut'), desc: t('The header gives the size after unpacking.', 'Başlık açıldıktan sonraki boyutu verir.') },
    ]);
    const c = chunksOf(b, data, CHUNKS_MAX - mapped);
    const packed = c.end + 1 - data;
    /** The header is broken at p: its rest is one field, and nothing after it is read. */
    const broken = (en: string, tr: string) => {
      if (p < data) p = B.add(p, data - p, 'hdr', t('Damaged block header', 'Bozuk blok başlığı'), by(data - p), t(en, tr));
      B.bad('error');
      badStep(h, en, tr);
      rest();
      return false;
    };
    if (flags & 0x3c) return broken('The block flags use reserved bits.', 'Blok bayrakları ayrılmış bitleri kullanıyor.');
    for (const [bit, name, real] of [[0x40, t('Compressed size', 'Sıkıştırılmış boyut'), packed], [0x80, t('Unpacked size', 'Açık boyut'), c.made]] as const) {
      if (!(flags & bit)) continue;
      const [v, n] = vli(p, z);
      if (v < 0) return broken('A size in the block header does not end.', 'Blok başlığındaki bir boyut bitmiyor.');
      const ok = c.stop || v === real;
      p = B.add(p, n, 'len', name, by(v) + (ok ? '' : t(` · MISMATCH, the chunks give ${real}`, ` · UYUŞMUYOR, parçalara göre ${real}`)), t('Optional; must agree with the LZMA2 chunks. Seven bits per byte, low ones first.', 'İsteğe bağlıdır ve LZMA2 parçalarıyla uyuşmalıdır. Byte başına yedi bit, düşük olanlar önce.'));
      if (!ok) B.bad('error');
    }
    const names: string[] = [];
    for (let i = 1; i <= nf; i++) {
      const [f, n] = vli(p, z);
      const [plen, m] = f < 0 ? [-1, 0] : vli(p + n, z);
      if (plen < 0 || p + n + m + plen > z) return broken('The list of filters does not fit into the block header.', 'Filtre listesi blok başlığına sığmıyor.');
      const last = i === nf;
      const known = FILTER[f];
      names.push(known ?? hx(f));
      p = B.add(p, n, 'hdr', t(`Filter ${i}: ID`, `Filtre ${i}: kimlik`), hx(f) + ' · ' + (known ?? t('unknown', 'bilinmiyor')) + (last === (f === 33) ? '' : last ? t(', but LZMA2 must come last', '; ama son filtre LZMA2 olmalı') : t(', which can only come last', '; yalnızca en sonda durabilir')), t('Filters are listed in the order of compressing. LZMA2 comes last; Delta and the BCJ filters before it only rearrange the data so that it packs better.', 'Filtreler sıkıştırma sırasıyla dizilir. LZMA2 en sondadır; ondan önceki Delta ve BCJ filtreleri veriyi yalnızca daha iyi sıkışacak hâle getirir.'));
      if (last !== (f === 33)) B.bad('error');
      else if (!known) B.bad('warn');
      // LZMA2 and Delta have one byte of properties; a BCJ filter has none, or a start offset
      const fits = !known || (f === 33 || f === 3 ? plen === 1 : !plen || plen === 4);
      p = B.add(p, m, 'len', t(`Filter ${i}: size of properties`, `Filtre ${i}: özelliklerin boyutu`), by(plen) + (fits ? '' : t(' · not a size this filter allows', ' · bu filtrenin izin verdiği bir boyut değil')), t('Bytes of properties that follow.', 'Ardından gelen özelliklerin byte sayısı.'));
      if (!fits) B.bad('error');
      if (plen) {
        const x = b[p]!;
        const dict = dictSize(x);
        // code starts at a multiple of the size of its instructions
        const align = [1, 4, 16, 4, 2, 4, 4, 2][f - 4] ?? 1;
        const said = f === 33 && plen === 1 ? (dict < 0 ? hx(x) + t(' · not a valid size', ' · geçerli bir boyut değil') : t(`dictionary of ${by(dict)}`, `${by(dict)} sözlük`))
          : f === 3 && plen === 1 ? t(`distance ${x + 1} byte`, `uzaklık ${x + 1} byte`)
          : f >= 4 && f <= 11 && plen === 4 ? t(`start offset ${r.u32(p)}`, `başlangıç ofseti ${r.u32(p)}`) + (r.u32(p) % align ? t(` · not a multiple of ${align}`, ` · ${align} sayısının katı değil`) : '') : by(plen);
        p = B.add(p, plen, 'hdr', t(`Filter ${i}: properties`, `Filtre ${i}: özellikler`), said, t('For LZMA2, the size of the dictionary a reader needs; for Delta, how far back the byte to add stands; for BCJ, the address the code is taken to start at.', 'LZMA2’de okuyucunun gerek duyduğu sözlük boyutu, Delta’da eklenecek byte’ın ne kadar geride durduğu, BCJ’de kodun başladığı varsayılan adres.'));
        if ((f === 33 && dict < 0) || (plen === 4 && r.u32(p - 4) % align)) B.bad('error');
      }
    }
    if (p < z) zeros(z - p, t('Header padding', 'Başlık dolgusu'));
    const sound = crcField(h, t('Block header CRC-32', 'Blok başlığı CRC-32'), t('CRC-32 of the block header before it. This site recomputes and compares it.', 'Kendisinden önceki blok başlığının CRC-32’si. Bu site yeniden hesaplayıp karşılaştırır.'));
    if (told) step(h, data - h, t(
      `Block ${k}: the first byte ${H2[b[h]!]} gives a header of (${b[h]} + 1) × 4 = ${size(t, data - h)}. The data went through ${names.join(', then ')}; to unpack, undo ${names.length > 1 ? 'them in reverse order' : 'it'}. The header’s CRC-32 ${sound ? 'matches.' : 'does not match: the header is damaged.' + HALT}`,
      `Blok ${k}: ilk byte ${H2[b[h]!]}, başlığın (${b[h]} + 1) × 4 = ${size(t, data - h)} olduğunu söyler. Veri şu ${names.length > 1 ? 'filtrelerden' : 'filtreden'} geçmiş: ${names.join(', sonra ')}; açarken ${names.length > 1 ? 'ters sırayla geri alınırlar' : 'geri alınır'}. Başlığın CRC-32 değeri ${sound ? 'eşleşiyor.' : 'eşleşmiyor: başlık bozuk.' + HALT}`,
    ));
    halted ||= !sound;

    // what unpacking made of this block; res.starts has the output and data offset of each block it began
    const i = 2 * (k - 1);
    const from = res?.starts[i + 1] === data ? res.starts[i]! : -1;
    const out = from < 0 ? null : res!.out.subarray(from, res!.starts[i + 2] ?? res!.out.length);
    // all of its output may be out though its last chunk does not end as it should
    const whole = !!out && !c.stop && out.length === c.made && (res!.end || res!.used > c.end);
    B.group(t(`Block ${k}: data`, `Blok ${k}: veri`));
    for (const [j, o] of c.list.entries()) {
      p = o;
      const x = b[o]!;
      const { head, made, packed: n } = chunk(b, o);
      const name = (en: string, tr: string) => t(`Chunk ${j + 1}: ${en}`, `Parça ${j + 1}: ${tr}`);
      put(1, 'hdr', name('control', 'denetim'), () => hx(x) + ' · ' + control(t, x), t('What the chunk holds: 01 and 02 are stored data; from 80 on it is LZMA data, bits 5 and 6 say what to reset, and the low 5 bits start the unpacked size.', 'Parçanın ne tuttuğu: 01 ve 02 sıkıştırılmamış veridir; 80’den başlayarak LZMA verisidir, 5. ve 6. bitler neyin sıfırlanacağını söyler, düşük 5 bit açık boyutun başıdır.'));
      if (x >= 0x80) B.bits(controlBits(t));
      let ok = put(2, 'len', name('unpacked size', 'açık boyut'), () => by(made), t('Big-endian, minus 1. In LZMA chunks the low 5 bits of the control byte come before it, so a chunk unpacks to at most 2 MB.', 'Big-endian, 1 eksiğiyle. LZMA parçalarında denetim byte’ının düşük 5 biti bunun önüne gelir; yani bir parça en çok 2 MB açılır.'));
      if (ok && x >= 0x80) ok = put(2, 'len', name('packed size', 'paketli boyut'), () => by(n), t('Big-endian, minus 1: at most 64 KB.', 'Big-endian, 1 eksiğiyle: en çok 64 KB.'));
      if (ok && x >= 0xc0) {
        const w = p < len ? lcLpPb(b[p]!) : '';
        ok = put(1, 'hdr', name('LZMA properties', 'LZMA özellikleri'), () => hx(b[p]!) + ' · ' + (w || t('not a valid value', 'geçerli bir değer değil')), t('lc, lp and pb in one byte, (pb × 5 + lp) × 9 + lc: how much of the previous byte and of the position the coder looks at.', 'lc, lp ve pb tek byte’ta, (pb × 5 + lp) × 9 + lc: kodlayıcının önceki byte’a ve konuma ne kadar baktığı.'));
        if (ok && !w) return B.bad('error'), badStep(o, `The LZMA properties byte at ${hx(p - 1)} is not valid.`, `${hx(p - 1)} konumundaki LZMA özellikleri byte’ı geçerli değil.`), rest(), false;
      }
      if (ok) put(n, 'dat', x >= 0x80 ? name('LZMA data', 'LZMA verisi') : name('stored data', 'sıkıştırılmamış veri'), () => by(n), x >= 0x80 ? t('Range-coded LZMA: single bytes and copies of what the dictionary holds.', 'Aralık kodlamalı LZMA: tek byte’lar ve sözlükte duranların kopyaları.') : t('Data that would not have become smaller, kept as it is.', 'Sıkıştırınca küçülmeyecek veri, olduğu gibi durur.'));
      if (told && !j) step(o, head, t(
        `The first LZMA2 chunk at ${hx(o)} starts with the control byte ${H2[x]}: ${control(t, x)}. ${x < 0x80 ? `Copy the ${size(t, n)} after its header.` : `Decode the ${size(t, n)} after its ${head}-byte header into ${size(t, made)}.`}`,
        `${hx(o)} konumundaki ilk LZMA2 parçası ${H2[x]} denetim byte’ıyla başlıyor: ${control(t, x)}. ${x < 0x80 ? `Başlığından sonraki ${num(n)} byte’ı kopyala.` : `${head} byte’lık başlığından sonraki ${num(n)} byte’ı çöz; ${size(t, made)} çıkar.`}`,
      ));
    }
    mapped += c.list.length;
    if (c.n > c.list.length) {
      const z2 = c.stop === 'cut' ? len : c.end;
      if (z2 > p) p = B.add(p, z2 - p, 'dat', t('More chunks', 'Öteki parçalar'), t(`${c.n - c.list.length} chunks, ${by(z2 - p)}`, `${c.n - c.list.length} parça, ${by(z2 - p)}`), t('The chunks after the last one shown, as one field; their headers were read, but not mapped.', 'Gösterilen son parçadan sonrakiler tek alan olarak; başlıkları okundu, ama eşlenmedi.'));
      B.partial(t(`Only the first ${CHUNKS_MAX} LZMA2 chunks are shown one by one; the others of a block are one field.`, `Yalnızca ilk ${CHUNKS_MAX} LZMA2 parçası tek tek gösteriliyor; bir bloğun ötekileri tek alandır.`));
    }
    if (c.stop === 'cut') return B.short(len), cutStep(data), false;
    if (c.stop) {
      p = B.add(c.end, 1, 'hdr', t(`Chunk ${c.n + 1}: control`, `Parça ${c.n + 1}: denetim`), hx(b[c.end]!) + t(' · no chunk can start like this here', ' · burada böyle başlayan bir parça olamaz'), t('The first chunk must reset the dictionary and set the LZMA properties; 03 to 7F are not used.', 'İlk parça sözlüğü sıfırlamalı ve LZMA özelliklerini vermelidir; 03–7F kullanılmaz.'));
      B.bad('error');
      badStep(c.end, `The byte at ${hx(c.end)} starts no valid LZMA2 chunk: the data is damaged.`, `${hx(c.end)} konumundaki byte geçerli bir LZMA2 parçası başlatmıyor: veri bozuk.`);
      return rest(), false;
    }
    /** The data does not unpack to its end, for a reason that lies in it. */
    const damaged = !!out && !whole && !res!.over && !res!.no;
    p = B.add(p, 1, 'hdr', t('End of the chunks', 'Parçaların sonu'), '0x00' + (damaged && !id ? t(' · the data before it is damaged', ' · öncesindeki veri bozuk') : ''), t('A zero control byte ends the LZMA2 data.', 'Sıfır denetim byte’ı LZMA2 verisini bitirir.'));
    if (damaged && !id) B.bad('error');
    const unpadded = p - h + width;
    const pads = (p - h) % 4 !== 0;
    if (pads && !zeros(4 - ((p - h) % 4), t('Block padding', 'Blok dolgusu'))) return cutStep(h), false;
    let said = '';
    let bad = damaged;
    if (width) {
      B.group(t(`Block ${k}: check`, `Blok ${k}: sağlama`));
      const known = id === 1 || id === 4;
      const right = whole && known && p + width <= len && (!doubt || (id === 1 ? crc32(out, 0, out.length) === r.u32(p) : crc64(out).every((v, n) => v === r.u32(p + 4 * n))));
      const wrong = damaged || (whole && known && !right);
      const why = !res ? '' : damaged ? t(' · MISMATCH, the LZMA2 data is damaged', ' · UYUŞMUYOR, LZMA2 verisi bozuk')
        : wrong ? t(' · MISMATCH', ' · UYUŞMUYOR') : right ? t(' · valid', ' · doğru')
        : !known ? t(' · not checked, this page does not compute it', ' · denetlenmedi, bu sayfa onu hesaplamıyor')
        : res.no ? t(` · not checked, the ${res.no} filter is not undone here`, ` · denetlenmedi, ${res.no} filtresi burada geri alınmıyor`)
        : res.over ? t(' · not checked, over 64 MiB unpacked', ' · denetlenmedi, açılınca 64 MiB’ı aşıyor') : t(' · not checked', ' · denetlenmedi');
      const value = () => (id === 1 ? hx(r.u32(p)) : id === 4 ? hx(r.big(p)) : Array.from(b.subarray(p, p + width), (x) => H2[x]).join(' ')) + why;
      const o = p;
      if (!put(width, 'chk', CHECK[id] ?? t('Reserved check', 'Ayrılmış sağlama'), value, t(`${CHECK[id] ? kind : 'Check'} of the block’s unpacked data${known ? '. This site unpacks the block, recomputes it and compares.' : ', shown as stored.'}`, `Bloğun açılmış verisinin ${CHECK[id] ? kind : 'sağlama'} değeri${known ? '. Bu site bloğu açar, yeniden hesaplayıp karşılaştırır.' : '; saklandığı gibi gösterilir.'}`))) return cutStep(h), false;
      if (wrong) B.bad();
      bad = wrong;
      said = t(` The ${CHECK[id] ? kind : 'check'} at ${hx(o)} `, ` ${hx(o)} konumundaki ${CHECK[id] ? kind : 'sağlama'} `) + (wrong ? t('does not match: the data is damaged.', 'eşleşmiyor: veri bozuk.') + HALT : right ? t('matches.', 'eşleşiyor.') : t('was not compared here.', 'burada karşılaştırılmadı.'));
    }
    if (told) step(c.end, p - c.end, t(
      `The 00 at ${hx(c.end)} ends the block after ${num(c.n)} chunk${c.n === 1 ? '' : 's'}, ${size(t, packed)} packed and ${size(t, c.made)} unpacked.${pads ? ' Padding brings it to a multiple of 4.' : ''}`,
      `${hx(c.end)} konumundaki 00, bloğu ${num(c.n)} parçadan sonra bitirir: paketli ${size(t, packed)}, açılınca ${size(t, c.made)}.${pads ? ' Dolgu onu 4’ün katına tamamlar.' : ''}`,
    ) + said);
    halted ||= bad;
    records.push(unpadded, c.made);
    total += c.made;
    return true;
  }
}

const controlBits = (t: T): Bit[] => [
  { at: 0, w: 5, name: t('High bits of the unpacked size', 'Açık boyutun yüksek bitleri'), desc: t('Bits 16 to 20 of the unpacked size minus 1.', 'Açık boyutun 1 eksiğinin 16–20. bitleri.') },
  { at: 5, w: 2, name: t('Reset', 'Sıfırlama'), vals: { 0: t('nothing', 'yok'), 1: t('state', 'durum'), 2: t('state, new properties', 'durum, yeni özellikler'), 3: t('dictionary and state, new properties', 'sözlük ve durum, yeni özellikler') } },
  { at: 7, name: 'LZMA', desc: t('The chunk holds LZMA data.', 'Parça LZMA verisi tutar.') },
];
