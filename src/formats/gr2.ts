import { by, crc32, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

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
  if (b.length < 0x20) return;
  B.add(16, 4, 'len', t('Headers size', 'Başlıklar boyutu'), by(r.u32(16)), t('Size of the magic block, file header and section headers: where section data starts.', 'Sihirli blok, dosya başlığı ve bölüm başlıklarının boyutu: bölüm verisinin başladığı yer.'));
  B.add(20, 4, 'hdr', t('Header format', 'Başlık formatı'), r.u32(20) === 0 ? t('0 · uncompressed', '0 · sıkıştırılmamış') : r.u32(20));
  B.add(24, 8, 'hdr', t('Reserved', 'Ayrılmış'), '');
  if (b.length < 0x34) return;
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
  if (b.length < 0x20 + 0x38) return;
  B.add(0x34, 8, 'hdr', t('Root type', 'Kök tür'), ref(0x34), t('Where the type descriptor of the root object is: a section index and an offset in it.', 'Kök nesnenin tür tanımlayıcısının yeri: bir bölüm dizini ve içindeki konum.'));
  B.add(0x3c, 8, 'hdr', t('Root object', 'Kök nesne'), ref(0x3c));
  B.add(0x44, 4, 'hdr', t('Tag', 'Etiket'), hx(r.u32(0x44)), t('File format tag; tools check it against the type layout they expect (0x80000037 is Divinity: Original Sin).', 'Dosya formatı etiketi; araçlar bunu bekledikleri tür düzeniyle karşılaştırır (0x80000037 Divinity: Original Sin’dir).'));
  B.add(0x48, 16, 'hdr', t('Extra tags', 'Ek etiketler'), Array.from({ length: 4 }, (_, i) => hx(r.u32(0x48 + 4 * i))).join(', '));
  if (version !== 6 && b.length >= 0x68) {
    B.add(0x58, 4, 'chk', t('String table CRC', 'Dize tablosu CRC’si'), hx(r.u32(0x58)));
    B.add(0x5c, 12, 'hdr', t('Reserved', 'Ayrılmış'), '');
  }
  const sp = 0x20 + so;
  const tables: { o: number; n: number; size: number; what: string; sec: number }[] = [];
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
    if (dl && d < b.length) tables.push({ o: d, n: 1, size: Math.min(dl, b.length - d), what: 'data', sec: i });
    // relocation and marshalling tables are compressed too when the section is
    if (comp === 0) {
      if (r.u32(p + 32)) tables.push({ o: r.u32(p + 28), n: r.u32(p + 32), size: 12, what: 'reloc', sec: i });
      if (r.u32(p + 40)) tables.push({ o: r.u32(p + 36), n: r.u32(p + 40), size: 16, what: 'marshal', sec: i });
    }
  }
  for (const x of tables.sort((a, c) => a.o - c.o)) {
    if (x.what === 'data') {
      B.group(t(`Section ${x.sec} data`, `Bölüm ${x.sec} verisi`));
      B.add(x.o, x.size, 'dat', t('Section data', 'Bölüm verisi'), by(x.size), t('Objects and type descriptors laid out as in memory; pointers are filled in from the relocation table.', 'Bellekteki gibi yerleştirilmiş nesneler ve tür tanımlayıcıları; işaretçiler yer değiştirme tablosundan doldurulur.'));
      continue;
    }
    B.group(x.what === 'reloc' ? t(`Section ${x.sec} relocations`, `Bölüm ${x.sec} yer değiştirmeleri`) : t(`Section ${x.sec} marshalling`, `Bölüm ${x.sec} dönüştürmeleri`));
    for (let i = 0; i < Math.min(x.n, MAX_ITEMS) && x.o + x.size * (i + 1) <= b.length; i++) {
      const q = x.o + x.size * i;
      if (x.what === 'reloc') B.add(q, 12, 'dat', t(`Relocation ${i}`, `Yer değiştirme ${i}`), t(`at ${hx(r.u32(q))} → ${ref(q + 4)}`, `${hx(r.u32(q))} konumunda → ${ref(q + 4)}`), i ? '' : t('A pointer slot in this section and the section and offset it must point to once loaded.', 'Bu bölümdeki bir işaretçi yuvası ve yüklendiğinde göstermesi gereken bölüm ile konum.'));
      else B.add(q, 16, 'dat', t(`Marshalling ${i}`, `Dönüştürme ${i}`), t(`${r.u32(q)} × at ${hx(r.u32(q + 4))}, type ${ref(q + 8)}`, `${r.u32(q)} × ${hx(r.u32(q + 4))} konumunda, tür ${ref(q + 8)}`), i ? '' : t('Objects to byte-swap by type when the file is loaded on a machine of the other byte order.', 'Dosya öteki bayt sırasındaki bir makinede yüklenirken türe göre bayt sırası çevrilecek nesneler.'));
    }
  }
}
