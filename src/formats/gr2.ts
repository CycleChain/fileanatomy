import { by, crc32, hx, reader } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size as sz } from '../core/model';

const MAX_ITEMS = 10_000;

/** The 16-byte signatures Granny writes, by byte order and pointer size (from LSLib). */
const MAGICS: [string, string][] = [
  ['29de6cc0baa4532b25f5b7a5f666e2ee', 'little-endian, 32-bit'],
  ['29753182ba021177253a602ff66a8c2e', 'little-endian, 32-bit'],
  ['b867b0caf86db10f84728c7e5e19001e', 'little-endian, 32-bit (version 6)'],
  ['0e1195b56aa5b54beb2828502578b304', 'big-endian, 32-bit'],
  ['0e74a20a6aebeb64eb4e1eab2591db8f', 'big-endian, 32-bit'],
  ['e59b495e6f631f141e13eba990beedc4', 'little-endian, 64-bit'],
  ['e52f4ae16fc28aee1ed2b44c90d755af', 'little-endian, 64-bit'],
  ['3195d4e320dc4f62cc36d03ab182ff89', 'big-endian, 64-bit'],
  ['31c24e7c2040a325cce1c27ab13249f3', 'big-endian, 64-bit'],
];

const sig = (b: Uint8Array) => {
  const h = Array.from(b.subarray(0, 16), (x) => x.toString(16).padStart(2, '0')).join('');
  return MAGICS.find(([m]) => m === h)?.[1];
};

export const gr2Match = (b: Uint8Array) => b.length >= 0x20 && sig(b) !== undefined;

const COMPRESSION: Record<number, string> = { 0: 'none', 1: 'Oodle0', 2: 'Oodle1', 3: 'BitKnit1', 4: 'BitKnit2' };

/** Granny 3D: a 32-byte magic block, the file header, section headers, then section data, relocation and marshalling tables. */
export function gr2(b: Uint8Array, B: Builder) {
  const { t } = B;
  const kind = sig(b);
  if (!kind) return;
  const r = reader(b, !kind.startsWith('big'));
  const ref = (o: number) => (r.u32(o) === 0xffffffff ? t('none', 'yok') : t(`section ${r.u32(o)} + ${hx(r.u32(o + 4))}`, `bölüm ${r.u32(o)} + ${hx(r.u32(o + 4))}`));
  B.group(t('Magic block', 'Sihirli blok'));
  B.add(0, 16, 'sig', t('Signature', 'İmza'), kind, t('One of nine 16-byte values; it says the byte order and pointer size the file was written for.', 'Dokuz 16 byte’lık değerden biri; dosyanın yazıldığı bayt sırasını ve işaretçi boyutunu söyler.'));
  if (b.length < 0x20) return walk(b, B, r, kind, null);
  B.add(16, 4, 'len', t('Headers size', 'Başlıklar boyutu'), by(r.u32(16)), t('Size of the magic block, file header and section headers: where section data starts.', 'Sihirli blok, dosya başlığı ve bölüm başlıklarının boyutu: bölüm verisinin başladığı yer.'));
  B.add(20, 4, 'hdr', t('Header format', 'Başlık formatı'), r.u32(20) === 0 ? t('0 · uncompressed', '0 · sıkıştırılmamış') : r.u32(20));
  B.add(24, 8, 'hdr', t('Reserved', 'Ayrılmış'), '');
  if (b.length < 0x34) return walk(b, B, r, kind, null);
  B.group(t('File header', 'Dosya başlığı'));
  const version = r.u32(0x20);
  const hs = version === 6 ? 0x38 : 0x48;
  B.add(0x20, 4, 'hdr', t('Version', 'Sürüm'), version, t('6 or 7; version 7 adds a string table CRC and reserved fields.', '6 ya da 7; 7. sürüm bir dize tablosu CRC’si ve ayrılmış alanlar ekler.'));
  const size = r.u32(0x24);
  B.add(0x24, 4, 'len', t('File size', 'Dosya boyutu'), by(size) + (size !== b.length ? t(` · file is ${b.length}`, ` · dosya ${b.length}`) : ''));
  if (size !== b.length) B.bad(size > b.length);
  const end = 0x20 + hs;
  const crc = r.u32(0x28);
  const ok = size === b.length && end <= b.length ? crc32(b, end, b.length) === crc : null;
  B.add(0x28, 4, 'chk', 'CRC-32', `${hx(crc)}${ok === null ? '' : ok ? t(' · matches', ' · tutuyor') : t(' · does not match', ' · tutmuyor')}`, t('CRC-32 of everything after the file header.', 'Dosya başlığından sonraki her şeyin CRC-32’si.'));
  if (ok === false) B.bad();
  const so = r.u32(0x2c);
  B.add(0x2c, 4, 'hdr', t('Sections offset', 'Bölümler konumu'), hx(so), t('Where the section headers start, counted from the file header.', 'Bölüm başlıklarının başladığı yer, dosya başlığından sayılır.'));
  const ns = r.u32(0x30);
  B.add(0x30, 4, 'len', t('Section count', 'Bölüm sayısı'), ns);
  if (b.length < 0x20 + 0x38) return walk(b, B, r, kind, ok);
  B.add(0x34, 8, 'hdr', t('Root type', 'Kök tür'), ref(0x34), t('Where the type descriptor of the root object is: a section index and an offset in it.', 'Kök nesnenin tür tanımlayıcısının yeri: bir bölüm dizini ve içindeki konum.'));
  B.add(0x3c, 8, 'hdr', t('Root object', 'Kök nesne'), ref(0x3c));
  B.add(0x44, 4, 'hdr', t('Tag', 'Etiket'), hx(r.u32(0x44)), t('File format tag; tools check it against the type layout they expect (0x80000037 is Divinity: Original Sin).', 'Dosya formatı etiketi; araçlar bunu bekledikleri tür düzeniyle karşılaştırır (0x80000037 Divinity: Original Sin’dir).'));
  B.add(0x48, 16, 'hdr', t('Extra tags', 'Ek etiketler'), Array.from({ length: 4 }, (_, i) => hx(r.u32(0x48 + 4 * i))).join(', '));
  if (version !== 6 && b.length >= 0x68) {
    B.add(0x58, 4, 'chk', t('String table CRC', 'Dize tablosu CRC’si'), hx(r.u32(0x58)));
    B.add(0x5c, 12, 'hdr', t('Reserved', 'Ayrılmış'), '');
  }
  const sp = 0x20 + so;
  const tables: { o: number; n: number; size: number; what: string; sec: number; comp: number }[] = [];
  for (let i = 0; i < Math.min(ns, MAX_ITEMS) && sp + 44 * (i + 1) <= b.length; i++) {
    const p = sp + 44 * i;
    B.group(t(`Section ${i}`, `Bölüm ${i}`));
    const comp = r.u32(p);
    B.add(p, 4, 'hdr', t('Compression', 'Sıkıştırma'), `${comp} · ${COMPRESSION[comp] ?? '?'}`, i ? '' : t('0 none; Oodle and BitKnit are RAD Game Tools compressors.', '0 yok; Oodle ve BitKnit RAD Game Tools sıkıştırıcılarıdır.'));
    B.add(p + 4, 4, 'hdr', t('Data offset', 'Veri konumu'), hx(r.u32(p + 4)));
    B.add(p + 8, 4, 'len', t('Size on disk', 'Diskteki boyut'), by(r.u32(p + 8)));
    B.add(p + 12, 4, 'len', t('Uncompressed size', 'Açılmış boyut'), by(r.u32(p + 12)));
    B.add(p + 16, 4, 'hdr', t('Alignment', 'Hizalama'), r.u32(p + 16));
    B.add(p + 20, 8, 'hdr', t('Oodle stops', 'Oodle durakları'), `${hx(r.u32(p + 20))}, ${hx(r.u32(p + 24))}`, i ? '' : t('Where 16-bit and 8-bit data start, for the Oodle1 compressor.', 'Oodle1 sıkıştırıcısı için 16 bit ve 8 bit verinin başladığı yerler.'));
    B.add(p + 28, 4, 'hdr', t('Relocations offset', 'Yer değiştirmeler konumu'), hx(r.u32(p + 28)));
    B.add(p + 32, 4, 'len', t('Relocation count', 'Yer değiştirme sayısı'), r.u32(p + 32));
    B.add(p + 36, 4, 'hdr', t('Marshalling offset', 'Dönüştürme konumu'), hx(r.u32(p + 36)));
    B.add(p + 40, 4, 'len', t('Marshalling count', 'Dönüştürme sayısı'), r.u32(p + 40));
    const d = r.u32(p + 4);
    const dl = r.u32(p + 8);
    if (dl && d < b.length) tables.push({ o: d, n: 1, size: Math.min(dl, b.length - d), what: 'data', sec: i, comp });
    if (r.u32(p + 32)) tables.push({ o: r.u32(p + 28), n: r.u32(p + 32), size: 12, what: 'reloc', sec: i, comp });
    if (r.u32(p + 40)) tables.push({ o: r.u32(p + 36), n: r.u32(p + 40), size: 16, what: 'marshal', sec: i, comp });
  }
  tables.sort((a, c) => a.o - c.o);
  for (const [k, x] of tables.entries()) {
    if (x.what === 'data') {
      B.group(t(`Section ${x.sec} data`, `Bölüm ${x.sec} verisi`));
      B.add(x.o, x.size, 'dat', t('Section data', 'Bölüm verisi'), by(x.size), t('Objects and type descriptors laid out as in memory; pointers are filled in from the relocation table.', 'Bellekteki gibi yerleştirilmiş nesneler ve tür tanımlayıcıları; işaretçiler yer değiştirme tablosundan doldurulur.'));
      continue;
    }
    B.group(x.what === 'reloc' ? t(`Section ${x.sec} relocations`, `Bölüm ${x.sec} yer değiştirmeleri`) : t(`Section ${x.sec} marshalling`, `Bölüm ${x.sec} dönüştürmeleri`));
    if (x.comp === 4) {
      // BitKnit2 packs the table too: a byte count, then that many bytes
      if (x.o + 4 > b.length) continue;
      const c = r.u32(x.o);
      B.add(x.o, 4, 'len', t('Compressed table size', 'Sıkıştırılmış tablo boyutu'), by(c), t('Size of the BitKnit2 data that follows.', 'Ardından gelen BitKnit2 verisinin boyutu.'));
      B.add(x.o + 4, c, 'dat', t('Compressed table', 'Sıkıştırılmış tablo'), by(c), t(`${x.n} entries of ${x.size} bytes, compressed; not unpacked here.`, `Sıkıştırılmış, ${x.size} byte’lık ${x.n} girdi; burada açılmaz.`));
      continue;
    }
    if (x.comp) {
      // whether other methods pack the table is not known here, so it is one block that stops where the next known part starts
      if (tables[k - 1]?.o === x.o) continue;
      let j = k + 1;
      while (tables[j]?.o === x.o) j++;
      const n = Math.min(x.n * x.size, (tables[j]?.o ?? b.length) - x.o, b.length - x.o);
      if (n > 0) B.add(x.o, n, 'dat', t('Table of a compressed section', 'Sıkıştırılmış bölümün tablosu'), by(n), t(`Room for ${x.n} entries of ${x.size} bytes; not read one by one, because the section is compressed.`, `${x.size} byte’lık ${x.n} girdinin yeri; bölüm sıkıştırılmış olduğundan tek tek okunmaz.`));
      continue;
    }
    for (let i = 0; i < Math.min(x.n, MAX_ITEMS) && x.o + x.size * (i + 1) <= b.length; i++) {
      const q = x.o + x.size * i;
      if (x.what === 'reloc') B.add(q, 12, 'dat', t(`Relocation ${i}`, `Yer değiştirme ${i}`), t(`at ${hx(r.u32(q))} → ${ref(q + 4)}`, `${hx(r.u32(q))} konumunda → ${ref(q + 4)}`), i ? '' : t('A pointer slot in this section and the section and offset it must point to once loaded.', 'Bu bölümdeki bir işaretçi yuvası ve yüklendiğinde göstermesi gereken bölüm ile konum.'));
      else B.add(q, 16, 'dat', t(`Marshalling ${i}`, `Dönüştürme ${i}`), t(`${r.u32(q)} × at ${hx(r.u32(q + 4))}, type ${ref(q + 8)}`, `${r.u32(q)} × ${hx(r.u32(q + 4))} konumunda, tür ${ref(q + 8)}`), i ? '' : t('Objects to byte-swap by type when the file is loaded on a machine of the other byte order.', 'Dosya öteki bayt sırasındaki bir makinede yüklenirken türe göre bayt sırası çevrilecek nesneler.'));
    }
    if (x.n > MAX_ITEMS) B.add(x.o + x.size * MAX_ITEMS, x.size * (x.n - MAX_ITEMS), 'dat', t('More entries', 'Diğer girdiler'), by(x.size * (x.n - MAX_ITEMS)), t('Entries past the first 10 000 are not mapped one by one.', 'İlk 10 000 girdiden sonrakiler tek tek eşlenmez.'));
  }
  walk(b, B, r, kind, ok);
}

/** Sections the tour follows one by one; the rest are summed up to stay inside 40 steps. */
const SEC = 6;

/** The read-order tour: the magic block, the file header, the section table, each section's data and fix-up tables, then the root. */
function walk(b: Uint8Array, B: Builder, r: Reader, kind: string, ok: boolean | null) {
  const { t } = B;
  const len = b.length;
  const order = kind.startsWith('big') ? 'big-endian' : 'little-endian';
  const bits = kind.includes('64') ? 64 : 32;
  const pl = (n: number, one: string, many: string) => (n === 1 ? `1 ${one}` : `${n} ${many}`);
  const cut = (o: number, en: string, tr: string) => B.step(o < len ? o : len - 1, o < len ? len - o : 1, t(en, tr));
  B.step(0, 16, t(`Read the 16-byte signature: it is a known ${order}, ${bits}-bit Granny signature, so every field after it is read ${order}.`, `16 byte’lık imzayı oku: bilinen bir ${order}, ${bits} bit Granny imzası. Ardından gelen her alan ${order} okunur.`));
  if (len < 0x20) return cut(16, `The magic block stops after ${sz(t, len)}: the headers size and header format are missing, so a reader stops here.`, `Sihirli blok ${sz(t, len)} sonra bitiyor: başlıklar boyutu ve başlık formatı eksik, okuyucu burada durur.`);
  const hsz = r.u32(16);
  B.step(16, 4, t(`Read the headers size, ${sz(t, hsz)}: it says the magic block, file header and section headers end at ${hx(hsz)}.`, `Başlıklar boyutunu oku: ${sz(t, hsz)}. Bu alana göre sihirli blok, dosya başlığı ve bölüm başlıkları ${hx(hsz)} konumunda biter.`));
  const fmt = r.u32(20);
  B.step(20, 4, fmt === 0 ? t('Read the header format: 0, the headers are stored uncompressed.', 'Başlık formatını oku: 0, başlıklar sıkıştırılmadan saklanmış.') : t(`The header format is ${fmt}, not 0 (uncompressed); this page reads the headers as plain bytes anyway.`, `Başlık formatı ${fmt}, 0 (sıkıştırılmamış) değil; bu sayfa başlıkları yine de düz bayt olarak okur.`));
  if (len < 0x34) return cut(0x20, `The file header stops after ${sz(t, len - 0x20)}; a reader needs 20 bytes for the version, file size, CRC and section table, so it stops here.`, `Dosya başlığı ${sz(t, len - 0x20)} sonra bitiyor; okuyucunun sürüm, dosya boyutu, CRC ve bölüm tablosu için 20 byte’a ihtiyacı var, burada durur.`);
  const version = r.u32(0x20);
  const hs = version === 6 ? 0x38 : 0x48;
  const end = 0x20 + hs;
  B.step(0x20, 4, version === 6 || version === 7
    ? t(`Read the version, ${version}: the file header is ${hs} bytes, so it ends at ${hx(end)}.`, `Sürümü oku: ${version}. Dosya başlığı ${hs} byte, yani ${hx(end)} konumunda biter.`)
    : t(`The version is ${version}, neither 6 nor 7, the only versions with a known layout; this page reads the rest as the ${hs}-byte version 7 header, which ends at ${hx(end)}.`, `Sürüm ${version}; düzeni bilinen sürümler yalnızca 6 ve 7. Bu sayfa gerisini ${hs} byte’lık 7. sürüm başlığı olarak okur; başlık ${hx(end)} konumunda biter.`));
  const fs = r.u32(0x24);
  B.step(0x24, 4, fs === len
    ? t(`Read the file size, ${sz(t, fs)}: it matches the file.`, `Dosya boyutunu oku: ${sz(t, fs)}. Dosyayla tutuyor.`)
    : fs > len
      ? t(`The file size field says ${sz(t, fs)}, but only ${sz(t, len)} are here: the file is cut.`, `Dosya boyutu alanı ${sz(t, fs)} diyor, ama burada yalnızca ${sz(t, len)} var: dosya kesilmiş.`)
      : t(`The file size field says ${sz(t, fs)}, but the file has ${sz(t, len)}: the last ${sz(t, len - fs)} are extra.`, `Dosya boyutu alanı ${sz(t, fs)} diyor, ama dosyada ${sz(t, len)} var: son ${sz(t, len - fs)} fazladan.`));
  const crc = hx(r.u32(0x28));
  B.step(0x28, 4, ok === null
    ? fs !== len
      ? t(`Read the CRC-32, ${crc}, of everything after the file header; the file size is wrong, so it is not checked here.`, `Dosya başlığından sonraki her şeyin CRC-32’sini oku: ${crc}. Dosya boyutu yanlış, bu yüzden burada denetlenmiyor.`)
      : t(`Read the CRC-32, ${crc}; the file ends inside the file header, so there is nothing after it to check.`, `CRC-32’yi oku: ${crc}. Dosya, dosya başlığının içinde bitiyor; sonrasında denetlenecek bir şey yok.`)
    : t(`Read the CRC-32, ${crc}, and compute it over the ${sz(t, len - end)} from ${hx(end)} to the end: ${ok ? 'it matches' : 'it does not match, so those bytes are not the ones written'}.`, `CRC-32’yi oku: ${crc}. Onu ${hx(end)} konumundan sona kadar olan ${sz(t, len - end)} üzerinden hesapla: ${ok ? 'tutuyor' : 'tutmuyor, yani o baytlar yazılanlar değil'}.`));
  const so = r.u32(0x2c);
  const sp = 0x20 + so;
  B.step(0x2c, 4, sp < len
    ? t(`Read the sections offset, ${hx(so)}: counted from the file header, the section headers start at 0x20 + ${hx(so)} = ${hx(sp)}.`, `Bölümler konumunu oku: ${hx(so)}. Dosya başlığından sayılınca bölüm başlıkları 0x20 + ${hx(so)} = ${hx(sp)} konumunda başlar.`)
    : t(`The sections offset, ${hx(so)}, puts the section headers at ${hx(sp)}, past the end of the file at ${hx(len)}.`, `Bölümler konumu ${hx(so)}, bölüm başlıklarını ${hx(sp)} konumuna koyuyor; bu, ${hx(len)} konumundaki dosya sonunun ötesi.`));
  const ns = r.u32(0x30);
  const te = sp + 44 * ns;
  const note = te === hsz ? ['', ''] : [` The headers size says ${hx(hsz)}.`, ` Başlıklar boyutu ise ${hx(hsz)} diyor.`];
  B.step(0x30, 4, ns
    ? t(`Read the section count, ${ns}: ${ns} headers of 44 bytes, ${hx(sp)} to ${hx(te)}.${note[0]}`, `Bölüm sayısını oku: ${ns}. 44 byte’lık ${ns} başlık, ${hx(sp)} ile ${hx(te)} arasında.${note[1]}`)
    : t('Read the section count: 0, so there is no section data to load.', 'Bölüm sayısını oku: 0, yüklenecek bölüm verisi yok.'));
  if (len < 0x58) return cut(0x34, `The file header stops at ${hx(len)}: the root references and the tag are cut, so a reader stops here.`, `Dosya başlığı ${hx(len)} konumunda bitiyor: kök başvuruları ve etiket kesilmiş, okuyucu burada durur.`);
  B.step(0x44, 4, t(`Read the tag, ${hx(r.u32(0x44))}: it names the type layout the objects were written with.`, `Etiketi oku: ${hx(r.u32(0x44))}. Nesnelerin hangi tür düzeniyle yazıldığını belirtir.`));
  const k = sp < len ? Math.min(ns, Math.floor((len - sp) / 44)) : 0;
  const sec = (i: number) => {
    const p = sp + 44 * i;
    return { p, comp: r.u32(p), d: r.u32(p + 4), dl: r.u32(p + 8), ul: r.u32(p + 12), ro: r.u32(p + 28), nr: r.u32(p + 32), mo: r.u32(p + 36), nm: r.u32(p + 40) };
  };
  const how = (c: number) => (c === 0 ? t('stored as is', 'olduğu gibi saklanmış') : t(`compressed with ${COMPRESSION[c] ?? `method ${c}`}`, `${COMPRESSION[c] ?? `${c}. yöntem`} ile sıkıştırılmış`));
  const show = Array.from({ length: Math.min(k, SEC) }, (_, i) => sec(i));
  for (const [i, s] of show.entries()) {
    const past = s.dl && s.d >= len ? t(' Its data offset is past the end of the file.', ' Veri konumu dosya sonunun ötesinde.') : '';
    B.step(s.p, 44, t(`Read section ${i}’s header at ${hx(s.p)}: ${how(s.comp)}, ${sz(t, s.dl)} on disk at ${hx(s.d)}, ${sz(t, s.ul)} once loaded. It lists ${s.nr ? `${pl(s.nr, 'relocation', 'relocations')} at ${hx(s.ro)}` : 'no relocations'} and ${s.nm ? `${pl(s.nm, 'marshalling entry', 'marshalling entries')} at ${hx(s.mo)}` : 'no marshalling entries'}.${past}`, `${hx(s.p)} konumundaki bölüm ${i} başlığını oku: ${how(s.comp)}, diskte ${hx(s.d)} konumunda ${sz(t, s.dl)}, yüklenince ${sz(t, s.ul)}. ${s.nr ? `${hx(s.ro)} konumunda ${s.nr} yer değiştirme var` : 'Yer değiştirme yok'}, ${s.nm ? `${hx(s.mo)} konumunda ${s.nm} dönüştürme girdisi var` : 'dönüştürme girdisi yok'}.${past}`));
  }
  if (k > SEC) B.step(sp + 44 * SEC, 44 * (k - SEC), t(`Read the other ${k - SEC} section headers the same way; this tour follows only the first ${SEC} sections.`, `Kalan ${k - SEC} bölüm başlığını da aynı biçimde oku; bu tur yalnızca ilk ${SEC} bölümü izler.`));
  if (k < ns && sp < len) cut(sp + 44 * k, k ? `Only ${k} of the ${ns} section headers are in the file; the rest are cut.` : `The file ends before the first of the ${ns} section headers.`, k ? `${ns} bölüm başlığının yalnızca ${k} tanesi dosyada; gerisi kesilmiş.` : `Dosya, ${ns} bölüm başlığının ilkinden önce bitiyor.`);
  for (const [i, s] of show.entries()) {
    if (!s.dl || s.d >= len) continue;
    const part = s.d + s.dl > len ? t(` Only ${sz(t, len - s.d)} of them are in the file.`, ` Bunların yalnızca ${sz(t, len - s.d)} kadarı dosyada.`) : '';
    B.step(s.d, s.dl, s.comp
      ? t(`Section ${i}’s ${sz(t, s.dl)} at ${hx(s.d)} are ${how(s.comp)}; this page does not decompress them, so its objects and fix-up tables stay unread.${part}`, `Bölüm ${i} verisi, ${hx(s.d)} konumundaki ${sz(t, s.dl)}: ${how(s.comp)}. Bu sayfa bunları açmaz; nesneleri ve düzeltme tabloları okunmadan kalır.${part}`)
      : s.nr
        ? t(`Load section ${i}: its ${sz(t, s.dl)} at ${hx(s.d)} are the objects as laid out in memory, with pointers still to fill in.${part}`, `Bölüm ${i} verisini yükle: ${hx(s.d)} konumundaki ${sz(t, s.dl)}, bellekteki gibi yerleştirilmiş nesneler; işaretçiler henüz doldurulmamış.${part}`)
        : t(`Load section ${i}: its ${sz(t, s.dl)} at ${hx(s.d)} are the objects as laid out in memory; it has no relocations, so no pointer in it needs filling in.${part}`, `Bölüm ${i} verisini yükle: ${hx(s.d)} konumundaki ${sz(t, s.dl)}, bellekteki gibi yerleştirilmiş nesneler; yer değiştirmesi olmadığından içinde doldurulacak işaretçi yok.${part}`));
  }
  const ref = (s: number, o: number) => (s === 0xffffffff ? t('nothing', 'hiçbir yer') : t(`section ${s} + ${hx(o)}`, `bölüm ${s} + ${hx(o)}`));
  const table = (i: number, o: number, n: number, w: number, field: number, en: string, tr: string, first: () => [string, string]) => {
    if (o >= len) return B.step(field, 8, t(`Section ${i}’s ${en} offset, ${hx(o)}, is past the end of the file.`, `Bölüm ${i} ${tr}nun konumu ${hx(o)}, dosya sonunun ötesinde.`));
    const here = Math.min(n, Math.floor((len - o) / w));
    const rest = here === n ? '' : here ? t(` Only ${here} of its ${n} entries are in the file.`, ` ${n} girdisinin yalnızca ${here} tanesi dosyada.`) : t(` None of its ${pl(n, 'entry', 'entries')} fits in the file.`, ` ${n} girdisinden hiçbiri dosyaya sığmıyor.`);
    const [fe, ft] = here ? first() : [`Section ${i}’s ${en} at ${hx(o)} is cut.`, `Bölüm ${i} ${tr} ${hx(o)} konumunda kesilmiş.`];
    B.step(o, w * n, t(`${fe}${rest}`, `${ft}${rest}`));
  };
  for (const [i, s] of show.entries()) {
    if (s.comp || !s.nr) continue;
    table(i, s.ro, s.nr, 12, s.p + 28, 'relocation table', 'yer değiştirme tablosu', () => {
      const [at, ts, to] = [r.u32(s.ro), r.u32(s.ro + 4), r.u32(s.ro + 8)];
      return [`Apply section ${i}’s ${pl(s.nr, 'relocation', 'relocations')} of 12 bytes at ${hx(s.ro)}. The first fills the pointer at ${hx(at)} in section ${i} with the address of ${ref(ts, to)}.`, `Bölüm ${i} için ${hx(s.ro)} konumundaki 12 byte’lık ${s.nr} yer değiştirmeyi uygula. İlki, bölüm ${i} içindeki ${hx(at)} konumunda bulunan işaretçiyi ${ref(ts, to)} adresiyle doldurur.`];
    });
  }
  for (const [i, s] of show.entries()) {
    if (s.comp || !s.nm) continue;
    table(i, s.mo, s.nm, 16, s.p + 36, 'marshalling table', 'dönüştürme tablosu', () => {
      const [n, at, ts, to] = [r.u32(s.mo), r.u32(s.mo + 4), r.u32(s.mo + 8), r.u32(s.mo + 12)];
      return [`Read section ${i}’s ${pl(s.nm, 'marshalling entry', 'marshalling entries')} of 16 bytes at ${hx(s.mo)}; marshalling matters only when the file’s byte order differs from the machine’s. The first byte-swaps ${pl(n, 'object', 'objects')} at ${hx(at)} in section ${i} by the type at ${ref(ts, to)}.`, `Bölüm ${i} için ${hx(s.mo)} konumundaki 16 byte’lık ${s.nm} dönüştürme girdisini oku; yalnızca dosyanın bayt sırası makineninkinden farklıysa gerekir. İlki, bölüm ${i} içindeki ${hx(at)} konumunda bulunan ${n} nesnenin bayt sırasını ${ref(ts, to)} konumundaki türe göre çevirir.`];
    });
  }
  for (const [o, en, tr] of [[0x34, 'root type', 'kök tür'], [0x3c, 'root object', 'kök nesne']] as const) {
    const [s, off] = [r.u32(o), r.u32(o + 4)];
    const at = (e: string, x: string) => B.step(o, 8, t(`The ${en} reference, ${ref(s, off)}: ${e}`, `${tr[0]!.toUpperCase() + tr.slice(1)} başvurusu, ${ref(s, off)}: ${x}`));
    if (s === 0xffffffff) at('it is empty.', 'boş.');
    else if (s >= ns) at(ns ? `there are only ${ns} sections.` : 'there are no sections.', ns ? `yalnızca ${ns} bölüm var.` : 'hiç bölüm yok.');
    else if (s >= k) at(`section ${s}’s header is not in the file.`, `bölüm ${s} başlığı dosyada yok.`);
    else {
      const x = sec(s);
      if (x.comp) at('that section is compressed, so the offset lies in data this page does not decompress.', 'o bölüm sıkıştırılmış, yani konum bu sayfanın açmadığı verinin içinde.');
      else if (off >= x.dl || x.d + off >= len) at(`the offset is outside section ${s}’s data in the file.`, `konum, bölüm ${s} verisinin dosyadaki kısmının dışında.`);
      else B.step(x.d + off, x.dl - off, t(`Resolve the ${en}, ${ref(s, off)}: section ${s}’s data starts at ${hx(x.d)}, so the ${en === 'root type' ? 'type' : 'object'} starts at ${hx(x.d)} + ${hx(off)} = ${hx(x.d + off)}, within the ${sz(t, x.dl - off)} left in that section.`, `${tr[0]!.toUpperCase() + tr.slice(1)} başvurusunu çöz: ${ref(s, off)}. Bölüm ${s} verisi ${hx(x.d)} konumunda başlar, yani ${en === 'root type' ? 'tür' : 'nesne'} ${hx(x.d)} + ${hx(off)} = ${hx(x.d + off)} konumunda, o bölümde kalan ${sz(t, x.dl - off)} içinde başlar.`));
    }
  }
}
