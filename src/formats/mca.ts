import { adler32, at, by, hx, inflate, reader } from '../core/bytes';
import { held } from '../core/listing';
import type { ArchiveEntry } from '../core/listing';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const SECTOR = 4096;
const SLOTS = 1024;
/** Bytes all chunks together are inflated to; the chunks past it are mapped but their data is not checked. */
const INFLATE_ALL = 8 << 20;
/** Chunks the tour walks one by one. */
const DETAIL = 3;

const ZLIB = 2;
const PLAIN = 3;
const CUSTOM = 127;
/** Added to the compression byte when the data is in a .mcc file of its own. */
const EXTERNAL = 128;

interface Chunk {
  /** Index in both tables. */
  i: number;
  /** First sector and sector count, as the location entry gives them. */
  s: number;
  c: number;
}

const used = (b: Uint8Array): Chunk[] => {
  const r = reader(b, false);
  const out: Chunk[] = [];
  for (let i = 0; i < SLOTS && i * 4 + 4 <= b.length; i++) {
    const v = r.u32(i * 4);
    if (v) out.push({ i, s: v >>> 8, c: v & 255 });
  }
  return out;
};

const zlibHead = (b: Uint8Array, o: number) => (b[o]! & 15) === 8 && ((b[o]! << 8) | b[o + 1]!) % 31 === 0;

/** Whether a chunk's data starts the way its compression byte says. */
const starts = (b: Uint8Array, o: number, kind: number, n: number) =>
  kind === 1 ? at(b, o, '\x1f\x8b\x08') : kind === ZLIB ? n > 6 && zlibHead(b, o) : kind === PLAIN ? b[o] === 10 : kind === 4 ? at(b, o, 'LZ4Block') : kind === CUSTOM ? (b[o]! << 8 | b[o + 1]!) + 2 <= n && n > 2 : kind > EXTERNAL && n === 0;

/**
 * No magic: the two 4 KiB tables must be whole, at least one chunk must have a length that fits its sectors and data
 * that starts as its compression byte says, and no more entries may be wrong or share a sector than are right. Entries
 * past the end count for neither, so a cut file is still told. Tables with no chunk at all are just zeros and prove nothing.
 */
export function mcaMatch(b: Uint8Array) {
  if (b.length <= 2 * SECTOR) return false;
  const r = reader(b, false);
  let good = 0;
  let wrong = 0;
  let end = 0;
  for (const { s, c } of used(b).sort((x, y) => x.s - y.s)) {
    const o = s * SECTOR;
    if (s < 2 || !c || s < end) wrong++;
    else if (o + 7 <= b.length) {
      const n = r.u32(o);
      if (n && n + 4 <= c * SECTOR && starts(b, o + 5, b[o + 4]!, n - 1)) good++;
      else wrong++;
    }
    // an entry that points at the tables takes no sector from the chunks
    if (s >= 2) end = Math.max(end, s + c);
  }
  return good > 0 && wrong <= good;
}

/** The xPos and zPos tags of a chunk's NBT, when they agree with its slot; entity and POI chunks have neither. */
function place(nbt: Uint8Array, i: number): [number, number] | null {
  const read = (name: string) => {
    for (let p = nbt.indexOf(0x50); p >= 0; p = nbt.indexOf(0x50, p + 1)) if (p >= 4 && p + 7 <= nbt.length && at(nbt, p - 4, `\x03\0\x04${name}Pos`)) return reader(nbt, false).u32(p + 3) | 0;
    return null;
  };
  const x = read('x');
  const z = read('z');
  return x !== null && z !== null && (x & 31) === i % 32 && (z & 31) === i >> 5 ? [x, z] : null;
}

const date = (x: number) => new Date(x * 1000).toISOString().slice(0, 19).replace('T', ' ') + ' UTC';

export function mca(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const len = b.length;
  const all = used(b);
  const kinds: Record<number, string> = { 1: 'gzip', 2: 'zlib', 3: t('uncompressed', 'sıkıştırılmamış'), 4: 'LZ4', 127: t('custom', 'özel') };
  const nameOf = (i: number) => `Chunk ${i % 32}, ${i >> 5}`;
  // chunks that start in a sector another one before them in the file already has
  const shares = new Set<Chunk>();
  const byPlace = [...all].sort((x, y) => x.s - y.s || x.i - y.i);
  for (let k = 0, end = 0; k < byPlace.length; k++) {
    const x = byPlace[k]!;
    if (x.s >= 2 && x.s < end) shares.add(x);
    end = Math.max(end, x.s >= 2 ? x.s + x.c : 0);
  }
  const body = byPlace.filter((x) => x.s >= 2 && x.c && x.s * SECTOR < len && !shares.has(x));

  B.group(t('Chunk locations', 'Chunk konumları'));
  const slots = new Map(all.map((x) => [x.i, x]));
  /** Maps the empty entries from..to of a table as one field. */
  const empty = (table: number, from: number, to: number) => {
    const n = to - from;
    if (n <= 0) return;
    B.add(table + from * 4, n * 4, 'hdr', t(n === 1 ? 'Empty entry' : 'Empty entries', n === 1 ? 'Boş girdi' : 'Boş girdiler'), t(`${n === 1 ? nameOf(from) : `${nameOf(from)} to ${to - 1 & 31}, ${to - 1 >> 5}`} · ${n}`, `${n === 1 ? nameOf(from) : `${nameOf(from)} ile ${to - 1 & 31}, ${to - 1 >> 5} arası`} · ${n}`),
      table ? t('Zero timestamps; the table has one 4-byte entry for each of the 32×32 chunks.', 'Sıfır zaman damgaları; tabloda 32×32 chunk’ın her biri için 4 byte’lık bir girdi vardır.') : t('Zero entries: these chunks are not in the file. The table has one 4-byte entry for each of the 32×32 chunks, at index x + 32 × z.', 'Sıfır girdiler: bu chunk’lar dosyada yok. Tabloda 32×32 chunk’ın her biri için x + 32 × z sırasında 4 byte’lık bir girdi vardır.'));
  };
  const entries = (table: number) => Math.max(0, Math.min(SLOTS, Math.floor((len - table) / 4)));
  let from = 0;
  for (const x of all) {
    empty(0, from, x.i);
    from = x.i + 1;
    const o = x.s * SECTOR;
    B.add(x.i * 4, 3, 'len', `${nameOf(x.i)} · ${t('sector offset', 'sektör ofseti')}`, `${x.s} · ${hx(o)}`, t('Where the chunk starts, in 4096-byte sectors from the start of the file: 3 bytes, big-endian. Sectors 0 and 1 hold the two tables.', 'Chunk’ın başladığı yer; dosyanın başından itibaren 4096 byte’lık sektörlerle sayılır: 3 byte, big-endian. Sektör 0 ve 1 iki tabloyu tutar.'));
    if (x.s < 2 || shares.has(x)) B.bad('error');
    else if (o >= len) B.bad(true);
    B.add(x.i * 4 + 3, 1, 'len', `${nameOf(x.i)} · ${t('sector count', 'sektör sayısı')}`, `${x.c} · ${by(x.c * SECTOR)}`, t('Sectors reserved for the chunk, at most 255.', 'Chunk için ayrılan sektör sayısı, en çok 255.'));
    if (!x.c) B.bad('error');
  }
  empty(0, from, entries(0));
  B.group(t('Timestamps', 'Zaman damgaları'));
  from = 0;
  for (let i = 0; i < entries(SECTOR); i++) {
    const v = r.u32(SECTOR + i * 4);
    if (!v && !slots.has(i)) continue;
    empty(SECTOR, from, i);
    from = i + 1;
    B.add(SECTOR + i * 4, 4, 'hdr', nameOf(i), v ? date(v) : '0', t('When the chunk was last written, in seconds since 1970, big-endian.', 'Chunk’ın son yazıldığı an; 1970’ten beri geçen saniye, big-endian.'));
  }
  empty(SECTOR, from, entries(SECTOR));
  if (len < 2 * SECTOR) B.short(len);

  B.step(0, SECTOR, t(`Read the location table: 1024 entries of 4 bytes, one for each chunk of a 32×32 square. ${all.length} of them ${all.length === 1 ? 'is' : 'are'} not zero, so the file lists ${all.length} chunk${all.length === 1 ? '' : 's'}.`, `Konum tablosunu oku: 32×32’lik karenin her chunk’ı için 4 byte’lık 1024 girdi. Bunların ${all.length} tanesi sıfır değil; dosya ${all.length} chunk listeliyor.`));

  let left = INFLATE_ALL;
  /** The end of the last chunk's sectors, where unused ones may start. */
  let p = 2 * SECTOR;
  /** The first unused run, for the tour. */
  let hole: [number, number] | undefined;
  const unused = (o: number, z: number) => {
    if (z <= o) return;
    const k = Math.floor((z - o) / SECTOR);
    if (k) {
      B.group(t('Unused sectors', 'Kullanılmayan sektörler'));
      B.add(o, k * SECTOR, 'dat', t(k === 1 ? 'Unused sector' : 'Unused sectors', k === 1 ? 'Kullanılmayan sektör' : 'Kullanılmayan sektörler'), `${k} × 4096 byte`, t('No entry of the location table points here. The space is free for a chunk that grows or is new, and may still hold the bytes of an older one.', 'Konum tablosunun hiçbir girdisi burayı göstermiyor. Bu yer büyüyen ya da yeni bir chunk için boştur ve eski bir chunk’ın byte’larını hâlâ tutuyor olabilir.'));
      hole ??= [o, k];
    }
    if (o + k * SECTOR < z) {
      const q = o + k * SECTOR;
      B.group(t('Trailing data', 'Sondaki veri'));
      B.add(q, z - q, 'dat', t('Trailing data', 'Sondaki veri'), by(z - q), t('Bytes after the last whole sector that belong to no chunk.', 'Son tam sektörden sonra gelen, hiçbir chunk’a ait olmayan byte’lar.'));
      B.trailing();
    }
  };

  body.forEach((x, at4) => {
    const o = x.s * SECTOR;
    const end = Math.min(len, o + x.c * SECTOR);
    unused(p, o);
    p = end;
    const detail = at4 < DETAIL;
    B.group(nameOf(x.i));
    if (detail) {
      B.step(x.i * 4, 4, t(`Entry ${x.i} is chunk x = ${x.i} mod 32 = ${x.i % 32}, z = ${x.i} div 32 = ${x.i >> 5}. Its first 3 bytes give sector ${x.s}, and ${x.s} × 4096 = ${hx(o)}; its last byte reserves ${x.c} sector${x.c === 1 ? '' : 's'}, ${size(t, x.c * SECTOR)}.`, `${x.i} numaralı girdi, x = ${x.i} mod 32 = ${x.i % 32}, z = ${x.i} div 32 = ${x.i >> 5} chunk’ıdır. İlk 3 byte’ı ${x.s} numaralı sektörü verir, ${x.s} × 4096 = ${hx(o)}; son byte’ı ${x.c} sektör, yani ${size(t, x.c * SECTOR)} ayırır.`));
      const ts = r.u32(SECTOR + x.i * 4);
      B.step(SECTOR + x.i * 4, 4, t(`The timestamp of the same chunk is 4096 bytes after its location, at 4096 + 4 × ${x.i} = ${hx(SECTOR + x.i * 4)}: ${ts}${ts ? `, ${date(ts)}` : ''}.`, `Aynı chunk’ın zaman damgası, konumundan 4096 byte sonra, 4096 + 4 × ${x.i} = ${hx(SECTOR + x.i * 4)} adresindedir: ${ts}${ts ? `, ${date(ts)}` : ''}.`));
    }
    if (o + 5 > len) {
      B.add(o, len - o, 'len', t('Chunk length', 'Chunk uzunluğu'), t('cut', 'kesik'));
      B.short(len);
      return;
    }
    const n = r.u32(o);
    const kind = b[o + 4]!;
    const outside = kind > EXTERNAL;
    const how = kinds[outside ? kind - EXTERNAL : kind];
    B.add(o, 4, 'len', t('Chunk length', 'Chunk uzunluğu'), by(n), t('Size of the compression byte and the data after it, unsigned 32-bit big-endian. The padding up to the end of the sector is not counted.', 'Sıkıştırma byte’ının ve ardından gelen verinin boyutu, işaretsiz 32 bit big-endian. Sektörün sonuna kadar olan dolgu sayılmaz.'));
    // only a chunk in a .mcc file has no data after its compression byte
    const fits = n > (outside ? 0 : 1) && n + 4 <= x.c * SECTOR;
    if (!fits) B.bad('error');
    B.add(o + 4, 1, 'hdr', t('Compression', 'Sıkıştırma'), `${kind} · ${how ? how + (outside ? t(', in a .mcc file', ', bir .mcc dosyasında') : '') : '?'}`, t('How the chunk’s NBT is stored: 1 gzip, 2 zlib, 3 uncompressed, 4 LZ4, 127 a custom algorithm; 128 is added when the data is in a .mcc file of its own.', 'Chunk’ın NBT verisinin nasıl saklandığı: 1 gzip, 2 zlib, 3 sıkıştırılmamış, 4 LZ4, 127 özel bir algoritma; veri ayrı bir .mcc dosyasındaysa 128 eklenir.'));
    if (!how) B.bad('error');
    const from = o + 5;
    const stop = fits ? o + 4 + n : from;
    const z = Math.min(stop, len);
    let told = '';
    if (z > from) {
      const cut = stop > len;
      const data = stop - from;
      const wrong = !!how && !starts(b, from, kind, data);
      if (kind === ZLIB && !wrong) {
        B.add(from, 2, 'hdr', t('zlib header', 'zlib başlığı'), hx(r.u16(from)), t('CMF and FLG bytes of RFC 1950: method 8, deflate, and check bits that make the pair a multiple of 31.', 'RFC 1950’nin CMF ve FLG byte’ları: yöntem 8, yani deflate, ve çifti 31’in katı yapan denetim bitleri.'));
        const res = !cut && left > 0 ? inflate(b, from + 2, stop - 4, 'deflate', left) : null;
        const over = !!res && res.out.length >= left;
        if (res) left -= res.out.length;
        const pos = res?.end ? place(res.out, x.i) : null;
        // a length that is too large leaves bytes after the stream; its checksum still comes right after it
        const tail = res?.end ? from + 2 + res.used : stop - 4;
        const nbt = !res?.end || res.out[0] === 10;
        told = res?.end ? t(` It inflates to ${size(t, res.out.length)} of NBT${pos ? ` with xPos ${pos[0]} and zPos ${pos[1]}` : ''}.`, ` Açılınca ${size(t, res.out.length)} NBT verir${pos ? `; içinde xPos ${pos[0]} ve zPos ${pos[1]} yazar` : ''}.`) : '';
        B.add(from + 2, tail - from - 2, 'dat', t('Compressed NBT', 'Sıkıştırılmış NBT'), by(tail - from - 2) + (res?.end ? t(` · ${by(res.out.length)} inflated`, ` · açılınca ${by(res.out.length)}`) + (nbt ? '' : t(' · not NBT', ' · NBT değil')) : res && !over ? t(' · does not inflate', ' · açılamıyor') : '') + (pos ? ` · xPos ${pos[0]}, zPos ${pos[1]}` : ''),
          t('The chunk as big-endian NBT, compressed as one deflate stream.', 'Big-endian NBT olarak chunk, tek bir deflate akışı hâlinde sıkıştırılmış.') + (!res || over ? t(' This page inflates the first 8 MiB of chunk data only, or none when the chunk is cut.', ' Bu sayfa chunk verisinin yalnızca ilk 8 MiB’ını açar; kesik chunk açılmaz.') : ''));
        if (res && !over && !res.end) B.bad();
        else if (!nbt) B.bad('warn');
        if (!cut || len > stop - 4) {
          const sum = !cut ? r.u32(tail) : 0;
          const ok = res?.end ? adler32(res.out) === sum : null;
          B.add(tail, 4, 'chk', 'Adler-32', cut ? t('cut', 'kesik') : hx(sum) + (ok === null ? t(' · not checked', ' · denetlenmedi') : ok ? t(' · valid', ' · geçerli') : t(' · MISMATCH', ' · UYUŞMUYOR')), t('Checksum of the uncompressed data, big-endian.', 'Sıkıştırılmamış verinin sağlaması, big-endian.'));
          if (ok === false) B.bad();
          if (tail + 4 < stop) {
            B.add(tail + 4, stop - tail - 4, 'dat', t('Extra data', 'Fazladan veri'), by(stop - tail - 4), t('The chunk’s length counts these bytes, but the zlib stream ends before them.', 'Chunk’ın uzunluğu bu byte’ları da sayıyor, ama zlib akışı bunlardan önce bitiyor.'));
            B.bad('warn');
          }
        }
      } else if (kind === CUSTOM && data >= 2 && !cut && !wrong) {
        const k = r.u16(from);
        B.add(from, 2, 'len', t('Algorithm name length', 'Algoritma adının uzunluğu'), by(k), t('Unsigned 16-bit big-endian.', 'İşaretsiz 16 bit big-endian.'));
        if (k) B.add(from + 2, k, 'str', t('Algorithm name', 'Algoritma adı'), r.utf(from + 2, k), t('Namespaced name of the custom compression algorithm.', 'Özel sıkıştırma algoritmasının ad alanlı adı.'));
        if (stop > from + 2 + k) B.add(from + 2 + k, stop - from - 2 - k, 'dat', t('Compressed NBT', 'Sıkıştırılmış NBT'), by(data - 2 - k), t('The chunk’s NBT as that algorithm wrote it.', 'O algoritmanın yazdığı hâliyle chunk’ın NBT verisi.'));
      } else {
        B.add(from, data, 'dat', kind === PLAIN ? t('NBT data', 'NBT verisi') : t('Compressed NBT', 'Sıkıştırılmış NBT'), by(data) + (wrong && !outside ? t(` · does not start as ${kind === PLAIN ? 'NBT' : how}`, ` · ${kind === PLAIN ? 'NBT' : how} gibi başlamıyor`) : ''),
          outside ? t('The chunk’s data is in a .mcc file, so its length should be 1 and nothing should follow.', 'Chunk’ın verisi bir .mcc dosyasında; bu yüzden uzunluğu 1 olmalı ve ardından veri gelmemeli.') : kind === PLAIN ? t('The chunk as big-endian NBT, not compressed; it starts with 0A, the root TAG_Compound.', 'Big-endian NBT olarak chunk, sıkıştırılmamış; kök TAG_Compound olan 0A ile başlar.') : kind === 1 ? t('The chunk as big-endian NBT in one gzip file, which starts 1F 8B.', 'Big-endian NBT olarak chunk, 1F 8B ile başlayan tek bir gzip dosyası içinde.') : kind === 4 ? t('The chunk as big-endian NBT in the block stream of the lz4-java library; each block starts with the text LZ4Block.', 'Big-endian NBT olarak chunk, lz4-java kütüphanesinin blok akışında; her blok LZ4Block metniyle başlar.') : '');
        if (wrong) B.bad(outside ? 'warn' : 'error');
      }
      if (cut) B.short(len);
    }
    if (detail) {
      B.step(o, 5, t(`At ${hx(o)}, read the chunk’s length, ${n}, and its compression byte, ${kind}${how ? `: ${how}` : ', which names no method'}.${!fits ? ` With that length no data can be read from the ${size(t, x.c * SECTOR)} reserved.` : outside ? ' The 128 in it says the data is in a .mcc file next to this one.' : ` The byte is counted in the length, so ${n} - 1 = ${n - 1} bytes of data follow.`}`, `${hx(o)} adresinde chunk’ın uzunluğunu, ${n}, ve sıkıştırma byte’ını, ${kind}, oku${how ? `: ${how}` : '; bu değer hiçbir yöntemi göstermez'}.${!fits ? ` Bu uzunlukla, ayrılan ${size(t, x.c * SECTOR)} yerden veri okunamaz.` : outside ? ' İçindeki 128, verinin bu dosyanın yanındaki bir .mcc dosyasında olduğunu söyler.' : ` Bu byte uzunluğa dahildir; ardından ${n} - 1 = ${n - 1} byte veri gelir.`}`));
      if (z > from) B.step(from, z - from, t(`Read the data up to ${hx(z)}${stop > len ? ', where the file ends: the chunk is cut short' : ''}.${told}`, `${hx(z)} adresine kadar veriyi oku${stop > len ? '; dosya burada biter, chunk kesik kalmış' : ''}.${told}`));
    }
    if (end > z) B.add(z, end - z, 'dat', fits ? t('Padding', 'Dolgu') : t('Unread chunk data', 'Okunmayan chunk verisi'), by(end - z), fits ? t('Rest of the chunk’s sectors; it is not part of the chunk.', 'Chunk’ın sektörlerinden artan yer; chunk’a dahil değildir.') : t('The chunk’s length is wrong, so where its data ends is not known.', 'Chunk’ın uzunluğu yanlış; verisinin nerede bittiği bilinmiyor.'));
    // the padding of the last sector is missing, all data is there
    if (end < o + x.c * SECTOR && z === stop) B.short(len, true);
  });
  unused(p, len);

  const more = body.slice(DETAIL);
  if (more.length) {
    const o = more[0]!.s * SECTOR;
    B.step(o, p - o, t(`The other ${more.length === 1 ? 'chunk is' : `${more.length} chunks are`} found and read the same way, between ${hx(o)} and ${hx(p)}.`, `Kalan ${more.length} chunk da aynı şekilde bulunup okunur: ${hx(o)} ile ${hx(p)} arasında.`));
  }
  if (hole) B.step(hole[0], hole[1] * SECTOR, t(`No location entry points at the ${hole[1] === 1 ? 'sector' : `${hole[1]} sectors`} from ${hx(hole[0])}: ${hole[1] === 1 ? 'it is' : 'they are'} free, and whatever is there is not read.`, `${hx(hole[0])} adresinden başlayan ${hole[1]} sektörü hiçbir konum girdisi göstermiyor: boştur ve içindekiler okunmaz.`));
  const lost = all.length - body.length;
  if (lost) {
    const x = all.find((y) => !body.includes(y))!;
    B.step(x.i * 4, 4, t(`${lost === 1 ? '1 entry leads' : `${lost} entries lead`} to no readable chunk; the first is this one, chunk ${x.i % 32}, ${x.i >> 5}, with sector ${x.s} and count ${x.c}. ${x.s < 2 ? 'Sectors 0 and 1 are the tables.' : !x.c ? 'A count of 0 reserves nothing.' : shares.has(x) ? 'Another chunk already has that sector.' : `Sector ${x.s} would start at ${hx(x.s * SECTOR)}, past the end of the file.`}`, `${lost} girdi okunabilir bir chunk’a götürmüyor; ilki bu, chunk ${x.i % 32}, ${x.i >> 5}: sektör ${x.s}, sayı ${x.c}. ${x.s < 2 ? 'Sektör 0 ve 1 tablolardır.' : !x.c ? '0 sayısı hiç yer ayırmaz.' : shares.has(x) ? 'O sektör zaten başka bir chunk’ın.' : `Sektör ${x.s}, dosyanın sonundan sonra, ${hx(x.s * SECTOR)} adresinde başlardı.`}`));
  }
}

/** The chunks as a list, by their x and z in the region; the size is known only for uncompressed ones. */
export function mcaEntries(b: Uint8Array): ArchiveEntry[] {
  return used(b).filter((x) => x.s >= 2 && x.c && x.s * SECTOR + 5 <= b.length).map(({ i, s, c }) => {
    const o = s * SECTOR;
    const kind = b[o + 4]!;
    const n = Math.max(0, reader(b, false).u32(o) - 1); // a wrong length must not reach into the next chunk
    const size = kind === PLAIN ? n : -1;
    const codec = kind === 1 ? 'gzip' : kind === ZLIB ? 'zlib' : kind === PLAIN ? 'stored' : null;
    return { path: `chunk ${i % 32}, ${i >> 5}.nbt`, size, o, dir: false, ...(codec ? held(b, codec, [[o + 5, Math.min(n, c * SECTOR - 5)]], size) : { no: kind > EXTERNAL ? 'external' : kind === CUSTOM ? 'custom' : kind === 4 ? 'LZ4' : '#' + kind }) };
  });
}
