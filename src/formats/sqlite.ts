import { by, hx, reader, typed } from '../core/bytes';
import type { Int } from '../core/bytes';
import { seq, size } from '../core/model';
import type { Builder, Spec } from '../core/model';

const MAX_TRUNKS = 100_000;
// Cells plus decoded columns; past the builder's field cap more work only burns time.
const MAX_WORK = 400_000;
const MAX_COLUMNS = 128;
const MAX_FREEBLOCKS = 1000;
const MAX_OVERFLOW_STEPS = 1_000_000;
const PREVIEW = 200;
// Schema rows and columns the read-order tour spells out.
const TOUR_ROWS = 6;
const TOUR_COLS = 6;

// Page roles; 0 means "not identified yet".
const TRUNK = 1;
const FREE_LEAF = 2;
const PTRMAP = 3;
const OVERFLOW = 4;
const BTREE = 5;

const SCHEMA_COLS = ['type', 'name', 'tbl_name', 'rootpage', 'sql'];

export function sqlite(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const n = b.length;

  B.group(t('Database header', 'Veritabanı başlığı'));
  if (n < 16) return;
  B.add(0, 16, 'sig', t('Header string', 'Başlık dizgesi'), 'SQLite format 3\\0', t('Every SQLite 3 database starts with this 16-byte string, NUL included.', 'Her SQLite 3 veritabanı NUL dahil bu 16 byte’lık dizgeyle başlar.'));
  B.step(0, 16, t('Check the first 16 bytes: “SQLite format 3” and a NUL. This is an SQLite 3 database.', 'İlk 16 byte’ı denetle: “SQLite format 3” ve bir NUL. Bu bir SQLite 3 veritabanı.'));
  const pageSize = (x: Int) => (Number(x) === 1 ? '65536 byte' : by(x));
  const encName = (x: Int) => x + ' · ' + ({ 1: 'UTF-8', 2: 'UTF-16le', 3: 'UTF-16be' }[Number(x)] ?? t('invalid', 'geçersiz'));
  const version = (x: Int) => {
    const v = Number(x);
    return `${v} · ${Math.floor(v / 1_000_000)}.${Math.floor(v / 1000) % 1000}.${v % 1000}`;
  };
  const journal = (x: Int) => x + ' · ' + (Number(x) === 1 ? t('legacy (rollback journal)', 'eski (geri alma günlüğü)') : Number(x) === 2 ? 'WAL' : t('unknown', 'bilinmiyor'));
  const pageNo = (x: Int) => (Number(x) ? t('page ', 'sayfa ') + x : t('0 · none', '0 · yok'));
  const h = seq(r, B, 16, [
    ['ps', 2, 'hdr', t('Page size', 'Sayfa boyutu'), pageSize, t('Power of two between 512 and 65536; the value 1 means 65536.', '512 ile 65536 arasında ikinin kuvveti; 1 değeri 65536 demektir.')],
    ['wv', 1, 'hdr', t('File format write version', 'Yazma biçimi sürümü'), journal],
    ['rv', 1, 'hdr', t('File format read version', 'Okuma biçimi sürümü'), journal],
    ['res', 1, 'len', t('Reserved space per page', 'Sayfa başına ayrılmış alan'), by, t('Bytes at the end of each page kept for extensions such as encryption or checksums.', 'Her sayfanın sonunda şifreleme ya da sağlama gibi eklentilere ayrılan byte’lar.')],
    ['maxf', 1, 'hdr', t('Maximum embedded payload fraction', 'Azami gömülü yük oranı'), String, t('Must be 64.', '64 olmalıdır.')],
    ['minf', 1, 'hdr', t('Minimum embedded payload fraction', 'Asgari gömülü yük oranı'), String, t('Must be 32.', '32 olmalıdır.')],
    ['leaff', 1, 'hdr', t('Leaf payload fraction', 'Yaprak yük oranı'), String, t('Must be 32.', '32 olmalıdır.')],
    ['cc', 4, 'hdr', t('File change counter', 'Dosya değişiklik sayacı'), String, t('Incremented on each committed transaction in rollback-journal mode.', 'Geri alma günlüğü kipinde her kayıtlı işlemde bir artar.')],
    ['pages', 4, 'len', t('Database size in pages', 'Sayfa cinsinden veritabanı boyutu'), String, t('Valid only when the version-valid-for number equals the change counter.', 'Yalnızca “geçerli sürüm” sayısı değişiklik sayacına eşitse geçerlidir.')],
    ['trunk', 4, 'len', t('First freelist trunk page', 'İlk boş liste gövde sayfası'), pageNo],
    ['free', 4, 'len', t('Total freelist pages', 'Toplam boş sayfa'), String],
    ['cookie', 4, 'hdr', t('Schema cookie', 'Şema çerezi'), String, t('Incremented whenever the schema changes; prepared statements check it.', 'Şema her değiştiğinde artar; hazırlanmış sorgular bunu kontrol eder.')],
    ['sf', 4, 'hdr', t('Schema format number', 'Şema biçim numarası'), String, t('1 to 4; 4 adds descending indexes and boolean constants.', '1 ile 4 arası; 4 azalan dizinleri ve boolean sabitleri ekler.')],
    ['cache', 4, 'hdr', t('Default page cache size', 'Varsayılan sayfa önbelleği'), String],
    ['root', 4, 'len', t('Largest root b-tree page', 'En büyük kök b-tree sayfası'), pageNo, t('Non-zero only in auto-vacuum or incremental-vacuum databases, which have pointer-map pages.', 'Yalnızca işaretçi haritası sayfaları olan auto-vacuum ya da artımlı vacuum veritabanlarında sıfırdan farklıdır.')],
    ['enc', 4, 'hdr', t('Text encoding', 'Metin kodlaması'), encName],
    ['uv', 4, 'hdr', t('User version', 'Kullanıcı sürümü'), String, t('Free for the application; read and set with PRAGMA user_version.', 'Uygulamaya ait; PRAGMA user_version ile okunur ve yazılır.')],
    ['iv', 4, 'hdr', t('Incremental vacuum mode', 'Artımlı vacuum kipi'), (x) => (Number(x) ? t('on', 'açık') : t('off', 'kapalı'))],
    ['app', 4, 'hdr', t('Application ID', 'Uygulama kimliği'), hx, t('Identifies the file format built on SQLite (PRAGMA application_id).', 'SQLite üzerine kurulu dosya biçimini tanımlar (PRAGMA application_id).')],
  ]);
  if (n < 100) {
    B.step(Math.min(16, n - 1), 84, t(`The header needs 100 bytes, but the file ends after ${n}. The walk stops here.`, `Başlık 100 byte ister, ama dosya ${n} byte sonra biter. Okuma burada durur.`));
    return B.short(n);
  }
  B.add(72, 20, 'hdr', t('Reserved for expansion', 'Genişleme için ayrılmış'), '20 byte', t('Must be zero.', 'Sıfır olmalıdır.'));
  const vvf = r.u32(92);
  B.add(92, 4, 'hdr', t('Version-valid-for number', 'Geçerli sürüm numarası'), vvf + (vvf === Number(h.cc) ? t(' · matches change counter', ' · değişiklik sayacıyla aynı') : t(' · stale', ' · eski')), t('Change counter value when the SQLite version below last wrote the file.', 'Aşağıdaki SQLite sürümünün dosyaya son yazdığı andaki değişiklik sayacı.'));
  B.add(96, 4, 'hdr', t('SQLite version number', 'SQLite sürüm numarası'), version(r.u32(96)), t('SQLITE_VERSION_NUMBER of the library that last wrote the file.', 'Dosyaya son yazan kütüphanenin SQLITE_VERSION_NUMBER değeri.'));

  const PS = Number(h.ps) === 1 ? 65536 : Number(h.ps);
  if (PS < 512 || PS > 65536 || PS & (PS - 1)) {
    B.step(16, 2, t(`The page size at 0x10 is ${PS}, not a power of two from 512 to 65536. Without it no page can be found, so the walk stops here.`, `0x10 konumundaki sayfa boyutu ${PS}; 512 ile 65536 arasında ikinin bir kuvveti değil. O olmadan hiçbir sayfa bulunamaz, okuma burada durur.`));
    return;
  }
  const reserved = Number(h.res);
  const U = PS - reserved;
  if (U < 480) {
    B.step(16, 5, t(`The page size is ${PS} and ${reserved} bytes of each page are reserved (0x14). That leaves ${U}, below the 480 a page needs, so the walk stops here.`, `Sayfa boyutu ${PS}, her sayfanın ayrılmış alanı ${reserved} byte (0x14). Geriye ${U} byte kalır; bir sayfa en az 480 ister, okuma burada durur.`));
    return;
  }
  // a partial last page, or fewer pages than the header counts (when that count is valid): the file was cut
  if (n % PS || (vvf === Number(h.cc) && Number(h.pages) * PS > n)) B.short(n);
  // shortcut: the lock-byte page at 1 GiB is not special-cased, upgrade when such files load in the browser
  const pages = Math.ceil(n / PS);
  const role = new Uint8Array(pages + 1);
  const enc = Number(h.enc);
  const dec = new TextDecoder(enc === 2 ? 'utf-16le' : enc === 3 ? 'utf-16be' : 'utf-8');
  const pageAt = (p: number) => (p - 1) * PS;
  // Page 1 is always the sqlite_schema root, never a freelist or overflow page.
  const validPage = (p: number) => p >= 2 && p <= pages;

  // Freelist trunk pages list leaf pages whose old content is stale, so they must be known before guessing b-tree pages.
  let trunk = Number(h.trunk ?? 0);
  for (let i = 0; i < MAX_TRUNKS && validPage(trunk) && !role[trunk]; i++) {
    role[trunk] = TRUNK;
    const o = pageAt(trunk);
    if (o + 8 > n) break;
    const cnt = Math.min(r.u32(o + 4), (U - 8) >> 2);
    for (let k = 0; k < cnt && o + 12 + k * 4 <= n; k++) {
      const leaf = r.u32(o + 8 + k * 4);
      if (validPage(leaf) && !role[leaf]) role[leaf] = FREE_LEAF;
    }
    trunk = r.u32(o);
  }
  if (Number(h.root ?? 0)) for (let p = 2; p <= pages; p += Math.floor(U / 5) + 1) if (!role[p]) role[p] = PTRMAP;

  const overflows: [number, number, string][] = [];
  // sqlite_schema b-tree pages; children are added as page 1 and its interior pages are parsed.
  const schemaPages = new Set([1]);
  let work = 0;

  const varint = (p: number, lim: number): [number, number] | null => {
    let v = 0;
    for (let i = 0; i < 9; i++) {
      if (p + i >= lim) return null;
      const c = b[p + i]!;
      if (i === 8) return [v * 256 + c, 9];
      v = v * 128 + (c & 0x7f);
      if (c < 0x80) return [v, i + 1];
    }
    return null;
  };
  /** Exact signed text of a varint; 8- and 9-byte ones (above 2^49, or negative) need BigInt. */
  const varintText = (p: number, v: [number, number]) => {
    if (v[1] < 8) return String(v[0]);
    let x = 0n;
    for (let i = 0; i < 8; i++) x = (x << 7n) | BigInt(b[p + i]! & 0x7f);
    return BigInt.asIntN(64, v[1] === 9 ? (x << 8n) | BigInt(b[p + 8]!) : x).toString();
  };
  const typeName = (s: number) =>
    s === 0 ? 'NULL' : s <= 6 ? 'INTEGER' : s === 7 ? 'REAL' : s === 8 ? '0' : s === 9 ? '1' : s < 12 ? '?' : s & 1 ? 'TEXT' : 'BLOB';
  const typeSize = (s: number) => (s < 5 ? s : s === 5 ? 6 : s < 8 ? 8 : s < 12 ? 0 : (s - 12 - (s & 1)) / 2);
  const intAt = (p: number, sz: number) => {
    if (sz === 8) return dv.getBigInt64(p).toString();
    let v = 0;
    for (let i = 0; i < sz; i++) v = v * 256 + b[p + i]!;
    return String(b[p]! & 0x80 ? v - 2 ** (8 * sz) : v);
  };
  const value = (s: number, p: number, sz: number) => {
    if (s >= 1 && s <= 6) return intAt(p, sz);
    if (s === 7) return sz === 8 ? typed(t, dv.getFloat64(p)) : '…';
    if (s & 1) return JSON.stringify(dec.decode(b.subarray(p, p + Math.min(sz, PREVIEW))));
    return by(sz);
  };

  /** The serial types of the record at p, at most `max`, and where its header ends; null when the header does not fit in [p, z). */
  const serials = (p: number, z: number, max: number) => {
    const hs = varint(p, z);
    if (!hs || hs[0] < hs[1] || p + hs[0] > z) return null;
    const types: number[] = [];
    let q = p + hs[1];
    const he = p + hs[0];
    while (q < he && types.length < max) {
      const v = varint(q, he);
      if (!v) break;
      types.push(v[0]);
      q += v[1];
    }
    return { he, types };
  };
  /** The largest payload a cell keeps whole. */
  const maxLocal = (table: boolean) => (table ? U - 35 : Math.floor(((U - 12) * 64) / 255) - 23);
  /** Bytes of a payload of P kept in its cell; the rest goes to overflow pages. */
  const localSize = (P: number, table: boolean) => {
    const X = maxLocal(table);
    if (P <= X) return P;
    const M = Math.floor(((U - 12) * 32) / 255) - 23;
    const K = M + ((P - M) % (U - 4));
    return K <= X ? K : M;
  };

  /** One SQLite record (header + values) inside the local part of a cell payload [p, z). */
  const record = (p: number, z: number, schema: boolean) => {
    const rec = serials(p, z, MAX_COLUMNS);
    if (!rec) {
      if (z > p) B.add(p, z - p, 'dat', t('Payload', 'Yük'), by(z - p));
      return;
    }
    const { he, types } = rec;
    work += 1 + types.length;
    B.add(p, he - p, 'hdr', t('Record header', 'Kayıt başlığı'), types.map(typeName).join(', '), t('Header size varint, then one serial type varint per column: it gives the column’s type and size.', 'Başlık boyutu varint’i, ardından her sütun için tür ve boyutu veren bir seri tür varint’i.'));
    let q = he;
    for (let i = 0; i < types.length && q < z; i++) {
      const s = types[i]!;
      const sz = typeSize(s);
      if (!sz) continue;
      const k = Math.min(sz, z - q);
      const name = schema && i < 5 ? SCHEMA_COLS[i]! : t(`Column ${i}`, `Sütun ${i}`);
      const val = k < sz ? by(sz) + t(' · continues on overflow page', ' · taşma sayfasında devam eder') : value(s, q, sz);
      B.add(q, k, s >= 13 && s & 1 ? 'str' : 'dat', name, val, typeName(s) + (s >= 12 ? ` · ${by(sz)}` : ''));
      q += k;
    }
    if (q < z) B.add(q, z - q, 'dat', t('More columns', 'Diğer sütunlar'), by(z - q));
  };

  /** Adds the fields of one cell and returns its end; undefined when the cell does not fit. */
  const cell = (pg: number, type: number, co: number, lim: number, i: number, schema: boolean) => {
    let q = co;
    const leaf = type === 10 || type === 13;
    const table = type === 5 || type === 13;
    if (!leaf) {
      if (q + 4 > lim) return;
      if (schema) schemaPages.add(r.u32(q));
      q = B.add(q, 4, 'len', t(`Cell ${i} · left child page`, `Hücre ${i} · sol alt sayfa`), r.u32(q), t('Page holding keys smaller than or equal to this cell’s key.', 'Bu hücrenin anahtarına eşit ya da daha küçük anahtarları tutan sayfa.'));
    }
    let P = 0;
    if (type !== 5) {
      const v = varint(q, lim);
      if (!v) return;
      P = v[0];
      q = B.add(q, v[1], 'len', t(`Cell ${i} · payload size`, `Hücre ${i} · yük boyutu`), by(P), t('Varint: total bytes of the record, including any part on overflow pages.', 'Varint: taşma sayfalarındaki kısım dahil kaydın toplam byte’ı.'));
    }
    if (table) {
      const v = varint(q, lim);
      if (!v) return;
      q = B.add(q, v[1], 'hdr', t(`Cell ${i} · rowid`, `Hücre ${i} · rowid`), varintText(q, v), t('Varint: the 64-bit integer key of the table row.', 'Varint: tablo satırının 64-bit tam sayı anahtarı.'));
    }
    if (type === 5) return q;
    const local = localSize(P, table);
    const z = Math.min(q + local, lim);
    record(q, z, schema && table);
    if (local < P && z + 4 <= lim) {
      const ovf = r.u32(z);
      B.add(z, 4, 'len', t(`Cell ${i} · first overflow page`, `Hücre ${i} · ilk taşma sayfası`), ovf, t('The rest of the payload continues on this chain of overflow pages.', 'Yükün kalanı bu taşma sayfası zincirinde devam eder.'));
      overflows.push([ovf, P - local, t(`page ${pg} cell ${i}`, `sayfa ${pg} hücre ${i}`)]);
      return z + 4;
    }
    return z;
  };

  const typeNames: Record<number, string> = {
    2: t('index interior', 'dizin iç'),
    5: t('table interior', 'tablo iç'),
    10: t('index leaf', 'dizin yaprak'),
    13: t('table leaf', 'tablo yaprak'),
  };

  const btree = (pg: number) => {
    const base = pageAt(pg);
    const h0 = base + (pg === 1 ? 100 : 0);
    const type = b[h0]!;
    const pend = Math.min(base + U, n);
    const interior = type === 2 || type === 5;
    B.group(t(`Page ${pg} · ${typeNames[type]} b-tree`, `Sayfa ${pg} · ${typeNames[type]} b-tree`));
    const spec: Spec = [
      ['type', 1, 'hdr', t('Page type', 'Sayfa türü'), (x) => x + ' · ' + typeNames[Number(x)], t('2 index interior, 5 table interior, 10 index leaf, 13 table leaf.', '2 dizin iç, 5 tablo iç, 10 dizin yaprak, 13 tablo yaprak.')],
      ['fb', 2, 'len', t('First freeblock', 'İlk serbest blok'), (x) => (Number(x) ? hx(x) : t('0 · none', '0 · yok')), t('Page offset of the first free block inside the cell content area.', 'Hücre içerik alanındaki ilk serbest bloğun sayfa içi ofseti.')],
      ['nc', 2, 'len', t('Cell count', 'Hücre sayısı'), String],
      ['cs', 2, 'len', t('Cell content start', 'Hücre içeriği başlangıcı'), (x) => (Number(x) ? hx(x) : '65536'), t('Page offset where the cell content area begins; cells grow downwards from the page end.', 'Hücre içerik alanının başladığı sayfa içi ofset; hücreler sayfa sonundan geriye doğru büyür.')],
      ['frag', 1, 'len', t('Fragmented free bytes', 'Parçalı boş byte'), by, t('Free bytes in groups of 1 to 3 that are too small to be freeblocks.', 'Serbest blok olamayacak kadar küçük 1-3 byte’lık boşluklar.')],
    ];
    if (interior) spec.push(['rm', 4, 'len', t('Right-most child page', 'En sağdaki alt sayfa'), String, t('Child page with keys larger than every cell on this page.', 'Bu sayfadaki tüm hücrelerden büyük anahtarları tutan alt sayfa.')]);
    const h1 = seq(r, B, h0, spec.slice(0, 1));
    // the page type is a set of flags (PTF_* in SQLite's btreeInt.h)
    if ('type' in h1)
      B.bits([
        { at: 0, name: 'PTF_INTKEY', desc: t('Keys are 64-bit rowids: a table b-tree.', 'Anahtarlar 64 bit rowid’dir: tablo b-tree’si.') },
        { at: 1, name: 'PTF_ZERODATA', desc: t('Cells carry keys only, no data: an index b-tree.', 'Hücreler yalnızca anahtar taşır, veri yok: dizin b-tree’si.') },
        { at: 2, name: 'PTF_LEAFDATA', desc: t('Data lives only on leaf pages (table b-trees).', 'Veri yalnızca yaprak sayfalarda durur (tablo b-tree’leri).') },
        { at: 3, name: 'PTF_LEAF', desc: t('A leaf page: no child pointers.', 'Yaprak sayfa: alt sayfa işaretçisi yok.') },
      ]);
    const hd = { ...h1, ...seq(r, B, h1._end, spec.slice(1)) };
    let q = hd._end;
    if (q - h0 < (interior ? 12 : 8)) return;
    const schema = schemaPages.has(pg);
    // shortcut: schema pages numbered below their parent get no column names, fine until schemas need three b-tree levels
    if (schema && interior && hd.rm !== undefined) schemaPages.add(Number(hd.rm));
    const nc = Number(hd.nc);
    const cnt = Math.min(nc, Math.max(0, (pend - q) >> 1));
    if (cnt) {
      const list: number[] = [];
      for (let i = 0; i < Math.min(cnt, 20); i++) list.push(r.u16(q + i * 2));
      B.add(q, cnt * 2, 'len', t('Cell pointer array', 'Hücre işaretçi dizisi'), list.map((x) => hx(x)).join(' ') + (cnt > 20 ? ' …' : ''), t('Two-byte page offsets of each cell, in key order.', 'Her hücrenin anahtar sırasındaki 2 byte’lık sayfa içi ofseti.'));
    }
    q += cnt * 2;
    const cs = base + (Number(hd.cs) || 65536);
    if (cs > q && cs <= pend) B.add(q, cs - q, 'dat', t('Unallocated space', 'Ayrılmamış alan'), by(cs - q), t('Free gap between the cell pointer array and the cell content area.', 'Hücre işaretçi dizisi ile hücre içerik alanı arasındaki boşluk.'));
    const used: [number, number][] = [];
    let whole = cnt === nc;
    // free bytes: those the page header counts, and those that fill a cell shorter than 4 bytes up to 4
    let spare = Number(hd.frag);
    for (let i = 0; i < cnt; i++) {
      const off = r.u16(hd._end + i * 2);
      const co = base + off;
      if (co < q || co >= pend) {
        whole = false;
        continue;
      }
      // shortcut: cells past MAX_WORK are left unmapped, raise it if the viewer gets a field budget per page
      if (work++ >= MAX_WORK) {
        whole = false;
        break;
      }
      const z = cell(pg, type, co, pend, i, schema);
      if (z === undefined) whole = false;
      else {
        used.push([co, z]);
        spare += Math.max(0, co + 4 - z);
      }
    }
    let fb = Number(hd.fb);
    for (let k = 0; k < MAX_FREEBLOCKS && fb && base + fb + 4 <= pend; k++) {
      const o = base + fb;
      const next = r.u16(o);
      const size = r.u16(o + 2);
      B.add(o, 2, 'len', t('Freeblock · next', 'Serbest blok · sonraki'), next ? hx(next) : t('0 · last', '0 · son'));
      B.add(o + 2, 2, 'len', t('Freeblock · size', 'Serbest blok · boyut'), by(size));
      if (size > 4) B.add(o + 4, Math.min(size, pend - o) - 4, 'dat', t('Freeblock · free bytes', 'Serbest blok · boş byte'), by(size - 4), t('Space released by deleted cells; may still hold old data.', 'Silinen hücrelerden kalan alan; eski veri barındırabilir.'));
      used.push([o, o + size]);
      if (next <= fb + 3) break;
      fb = next;
    }
    if (!whole || !spare) return;
    // holes are named only when they add up to the free bytes, so a damaged page keeps its unmapped regions
    const holes: [number, number][] = [];
    let end = Math.max(cs, q);
    for (const [o, z] of [...used.sort((x, y) => x[0] - y[0]), [pend, pend]] as const) {
      if (o > end) holes.push([end, o - end]);
      end = Math.max(end, z);
    }
    if (holes.reduce((s, x) => s + x[1], 0) !== spare) return;
    for (const [o, k] of holes) B.add(o, k, 'dat', t('Fragment', 'Parça'), by(k), t('Free bytes between cells, too few to be a freeblock.', 'Hücreler arasında, serbest blok olamayacak kadar az boş byte.'));
  };

  const reservedTail = (pg: number) => {
    const o = pageAt(pg) + U;
    if (reserved && o < n) B.add(o, reserved, 'dat', t('Reserved space', 'Ayrılmış alan'), by(reserved), t('Per-page bytes set aside by the header’s reserved-space field.', 'Başlıktaki ayrılmış alan değerince her sayfada ayrılan byte’lar.'));
  };

  /** The read-order tour: the header, sqlite_schema from page 1, then one table scanned from its root down to its first leaf. */
  const tour = () => {
    const cells = (x: number) => t(x === 1 ? '1 cell' : `${x} cells`, `${x} hücre`);
    const stop = t(' The walk stops here.', ' Okuma burada durur.');

    B.step(16, 5, t(
      `Read the page size at 0x10, ${size(t, PS)}${PS === 65536 ? ' (stored as 1)' : ''}, and the reserved space at 0x14, ${size(t, reserved)} at the end of each page. That leaves ${size(t, U)} usable. Page N starts at (N − 1) × ${PS}.`,
      `0x10 konumundan sayfa boyutunu (${size(t, PS)}${PS === 65536 ? ', 1 olarak saklanır' : ''}), 0x14 konumundan her sayfanın sonundaki ayrılmış alanı (${size(t, reserved)}) oku: geriye kullanılabilir ${size(t, U)} kalır. N. sayfa (N − 1) × ${PS} konumunda başlar.`,
    ));
    const wv = b[18]!;
    const rv = b[19]!;
    const ro = wv > 2 && rv <= 2 ? t(' The write version is above 2, so the file can be read but not written.', ' Yazma sürümü 2’den büyük; dosya okunabilir ama yazılamaz.') : '';
    B.step(18, 2, t(`Write version ${wv}, read version ${rv}: `, `Yazma sürümü ${wv}, okuma sürümü ${rv}: `) + (rv > 2
      ? t('a reader that knows only 1 and 2 must refuse this file.', 'yalnızca 1 ve 2’yi bilen bir okuyucu bu dosyayı reddetmelidir.') + stop
      : rv === 2
        ? t('WAL mode. Newer pages may sit in a “-wal” file next to this one, and a reader looks there first; alone, this file lacks the changes no checkpoint has copied into it yet.', 'WAL kipi. Daha yeni sayfalar bu dosyanın yanındaki bir “-wal” dosyasında olabilir ve okuyucu önce oraya bakar; henüz checkpoint ile kopyalanmamış değişiklikler tek başına bu dosyada yoktur.')
        : t('not WAL mode (that would be 2). Pages are read from this file alone, unless a crash left a “-journal” file to roll back first.', 'WAL kipi değil (2 olurdu). Sayfalar yalnızca bu dosyadan okunur; tek istisna, bir çökmeden kalan ve önce geri alınması gereken “-journal” dosyasıdır.')) + ro);
    if (rv > 2) return;
    const fractions = [b[21]!, b[22]!, b[23]!].join(', ');
    if (fractions !== '64, 32, 32') {
      B.step(21, 3, t(`The payload fractions at 0x15 are ${fractions}, but they must be 64, 32, 32: SQLite refuses this file.`, `0x15 konumundaki yük oranları ${fractions}; 64, 32, 32 olmaları gerekir, SQLite bu dosyayı reddeder.`) + stop);
      return;
    }
    if (Number(h.sf) > 4) {
      B.step(44, 4, t(`The schema format at 0x2C is ${h.sf}, but only 1 to 4 are defined: SQLite refuses this file.`, `0x2C konumundaki şema biçimi ${h.sf}; yalnızca 1 ile 4 arası tanımlıdır, SQLite bu dosyayı reddeder.`) + stop);
      return;
    }
    const count = Number(h.pages);
    const cc = Number(h.cc);
    const last = count && vvf === cc ? Math.min(count, pages) : pages;
    const inside = (p: number) => p >= 2 && p <= last;
    B.step(24, 8, count && vvf === cc ? t(
      `The page count at 0x1C is ${count}. It is valid, because the change counter at 0x18 and the version-valid-for number at 0x5C are both ${cc}: ${count} × ${PS} = ${size(t, count * PS)}${count * PS === n ? ', the size of the file' : `, but the file has ${size(t, n)}`}.`,
      `0x1C konumundaki sayfa sayısı ${count}. Geçerlidir, çünkü 0x18 konumundaki değişiklik sayacı da 0x5C konumundaki geçerli sürüm numarası da ${cc}: ${count} × ${PS} = ${size(t, count * PS)}${count * PS === n ? ', yani dosyanın boyutu' : `, ama dosya ${size(t, n)}`}.`,
    ) : t(
      `Ignore the page count at 0x1C (${count}): it must not be 0, and the change counter at 0x18 (${cc}) must equal the version-valid-for number at 0x5C (${vvf}). Count from the file size instead: ${size(t, n)} / ${PS} = ${pages}${n % PS ? ', rounded up' : ''}.`,
      `0x1C konumundaki sayfa sayısını (${count}) yok say: 0 olmamalı ve 0x18 konumundaki değişiklik sayacı (${cc}) 0x5C konumundaki geçerli sürüm numarasına (${vvf}) eşit olmalıdır. Bunun yerine dosya boyutundan say: ${size(t, n)} / ${PS} = ${pages}${n % PS ? ' (yukarı yuvarlanmış)' : ''}.`,
    ));
    if (Number(h.root)) B.step(52, 4, t(
      `The largest root page is ${h.root}, not 0, so this is an ${Number(h.iv) ? 'incremental' : 'auto'}-vacuum database. `,
      `En büyük kök sayfa 0 değil, ${h.root}; bu bir ${Number(h.iv) ? 'artımlı vacuum' : 'auto-vacuum'} veritabanıdır. `,
    ) + (last > 1
      ? t('Its pointer-map pages, the first of them page 2, record the parent of other pages; a scan never reads them.', 'İlki 2. sayfa olan işaretçi haritası sayfaları diğer sayfaların üst sayfasını tutar; bir tarama onları hiç okumaz.')
      : t('With only one page it has no pointer-map page yet.', 'Tek sayfası olduğu için henüz işaretçi haritası sayfası yok.')));
    const coding = ['UTF-8', 'UTF-16LE', 'UTF-16BE'][enc - 1];
    B.step(56, 4, coding
      ? t(`Text encoding ${enc} is ${coding}: decode every string this way, those of the schema included.`, `Metin kodlaması ${enc}, ${coding}: şemadakiler dahil her string bununla çözülür.`)
      : enc
        ? t(`Text encoding ${enc} is not defined: only 1 to 3 are.`, `Metin kodlaması ${enc} tanımlı değil: yalnızca 1 ile 3 arası tanımlıdır.`)
        : t('Text encoding 0: not set, as in a database that never had a table.', 'Metin kodlaması 0: ayarlanmamış; hiç tablosu olmamış bir veritabanında olduğu gibi.'));

    /** Names page p and where it starts, or says why a pointer to it cannot be followed. */
    const point = (p: number, seen: Set<number>) => {
      const ok = inside(p) && !seen.has(p);
      return {
        ok,
        s: ok
          ? t(`page ${p}, at (${p} − 1) × ${PS} = ${hx(pageAt(p))}.`, `${p}. sayfa, konumu (${p} − 1) × ${PS} = ${hx(pageAt(p))}.`)
          : t(`page ${p}. `, `${p}. sayfa. `) + (p > last
            ? t(`The last page is ${last}: the file is cut or damaged.`, `Son sayfa ${last}: dosya kesik ya da hasarlı.`)
            : p < 2
              ? t('No pointer may name that page: the file is damaged.', 'Hiçbir işaretçi o sayfayı gösteremez: dosya hasarlı.')
              : t('It was already visited on this path: the file is damaged.', 'Bu yolda zaten geçildi: dosya hasarlı.')) + stop,
      };
    };
    /** The whole cell at page offset entry i of a leaf, or null when its pointer or bytes leave the page or the file. */
    const cellAt = (l: Leaf, i: number) => {
      const co = l.base + r.u16(l.q + i * 2);
      if (co < l.q + l.cnt * 2) return null;
      const size = varint(co, l.pend);
      if (!size) return null;
      let p = co + size[1];
      let rowid = '';
      if (l.table) {
        const v = varint(p, l.pend);
        if (!v) return null;
        rowid = varintText(p, v);
        p += v[1];
      }
      const local = localSize(size[0], l.table);
      const z = p + local;
      const more = local < size[0];
      return z + (more ? 4 : 0) > l.pend ? null : { co, P: size[0], rowid, p, local, z, ovf: more ? r.u32(z) : 0, more };
    };
    type Col = { s: number; o: number; n: number; sz: number };
    const columns = (c: { p: number; z: number }, max: number) => {
      const rec = serials(c.p, c.z, max);
      if (!rec) return null;
      let o = rec.he;
      return { he: rec.he, cols: rec.types.map((s): Col => {
        const sz = typeSize(s);
        const col = { s, o, n: Math.max(0, Math.min(sz, c.z - o)), sz };
        o += sz;
        return col;
      }) };
    };
    const show = ({ s, o, n, sz }: Col) => {
      if (s === 0 || s === 8 || s === 9) return typeName(s);
      if (s < 12) return s > 9 ? '?' : n < sz ? '…' : value(s, o, sz);
      if (!(s & 1)) return `BLOB (${size(t, sz)})`;
      const v = [...dec.decode(b.subarray(o, o + Math.min(n, PREVIEW)))];
      return `“${v.slice(0, 40).join('')}${v.length > 40 || n < sz || n > PREVIEW ? '…' : ''}”`;
    };

    interface Leaf { base: number; h0: number; q: number; cnt: number; nc: number; pend: number; table: boolean; top: number; seen: Set<number> }
    // one budget for both trees, so the last move always fits in MAX_STEPS
    let levels = 7;
    /** Walks from a root page to its left-most leaf; null when the tree is empty or the walk cannot go on. */
    const descend = (root: number, name: string): Leaf | null => {
      const seen = new Set<number>();
      let table = root === 1 ? true : undefined;
      let top = 0;
      for (let pg = root; ; ) {
        seen.add(pg);
        const base = pageAt(pg);
        const h0 = base + (pg === 1 ? 100 : 0);
        const type = b[h0] ?? 0;
        const interior = type === 2 || type === 5;
        const q = h0 + (interior ? 12 : 8);
        const go = pg === 1
          ? t(`Page 1 is always the root of sqlite_schema, the table that lists all the others. Its b-tree header follows the 100-byte file header, at ${hx(h0)}`, `1. sayfa her zaman, diğer tüm tabloları listeleyen sqlite_schema’nın köküdür. B-tree başlığı 100 byte’lık dosya başlığının ardında, ${hx(h0)} konumundadır`)
          : pg === root
            ? t(`Jump to ${hx(base)}: page ${pg}, the root of “${name}”`, `${hx(base)} konumuna atla: ${pg}. sayfa, “${name}” tablosunun kökü`)
            : t(`Go down to ${hx(base)}: page ${pg}`, `${hx(base)} konumuna in: ${pg}. sayfa`);
        if (q > n) {
          B.step(Math.min(h0, n - 1), q - h0, go + t(`. The file ends at ${hx(n)}, before that header is complete.`, `. Dosya ${hx(n)} konumunda, bu başlık tamamlanmadan biter.`) + stop);
          return null;
        }
        if (!typeNames[type] || (table ?? (type === 5 || type === 13)) !== (type === 5 || type === 13)) {
          B.step(h0, 1, go + t(`. Its type byte is ${type}, not a b-tree page that can stand here: the file is damaged.`, `. Tür byte’ı ${type}; burada olabilecek bir b-tree sayfası değil: dosya hasarlı.`) + stop);
          return null;
        }
        table = type === 5 || type === 13;
        const nc = r.u16(h0 + 3);
        B.step(h0, q - h0, go + t(`. Type ${type} (${typeNames[type]}), ${cells(nc)}.`, `. Tür ${type} (${typeNames[type]}), ${cells(nc)}.`)
          + (pg === root && !table ? t(' A table kept in an index b-tree is a WITHOUT ROWID table.', ' Dizin b-tree’sinde tutulan tablo, WITHOUT ROWID tablosudur.') : '')
          + (nc || interior ? '' : pg === 1
            ? t(' No cells: the schema is empty, there is no table to read and the walk ends here.', ' Hücre yok: şema boş, okunacak tablo yok ve okuma burada biter.')
            : t(' No cells: there is no row to read and the walk ends here.', ' Hücre yok: okunacak satır yok ve okuma burada biter.')));
        const pend = Math.min(base + U, n);
        const cnt = Math.min(nc, Math.max(0, (pend - q) >> 1));
        const off = cnt ? r.u16(q) : 0;
        const co = base + off;
        const lost = nc > 0 && (co < q + cnt * 2 || co + (interior ? 4 : 1) > pend);
        if (!nc && !interior) return null;
        if (lost) {
          B.step(Math.min(q, n - 1), 2, t('Read the first cell pointer', 'İlk hücre işaretçisini oku') + (cnt
            ? t(`, ${hx(off)}: it leads to ${hx(co)}, where this page has no room for a cell or the file has ended.`, `, ${hx(off)}: ${hx(co)} konumuna götürür; orada ya bu sayfada hücreye yer yoktur ya da dosya bitmiştir.`)
            : t(': the file ends before it.', ': dosya ondan önce biter.')) + stop);
          return null;
        }
        if (!interior) {
          B.step(q, cnt * 2, t(
            `Read the cell pointer array: ${cnt} two-byte ${cnt === 1 ? 'offset' : 'offsets'} in key order, counted from the start of the page${pg === 1 ? `, not from its header at ${hx(h0)}` : ''}. The first leads to ${hx(base)} + ${hx(off)} = ${hx(co)}.`,
            `Hücre işaretçi dizisini oku: anahtar sırasında ${cnt} adet 2 byte’lık ofset; ${pg === 1 ? `${hx(h0)} konumundaki başlıktan değil, ` : ''}sayfanın başından sayılır. İlki ${hx(base)} + ${hx(off)} = ${hx(co)} konumuna götürür.`,
          ) + (nc > cnt ? t(` The header counts ${nc}, but the page or the file ends first.`, ` Başlık ${nc} sayar, ama sayfa ya da dosya daha önce biter.`) : '')
            + (root === 1 ? t(' Each cell is one row: type, name, tbl_name, rootpage, sql.', ' Her hücre bir satırdır: type, name, tbl_name, rootpage, sql.') : ''));
          return { base, h0, q, cnt, nc, pend, table, top, seen };
        }
        // page 1 may keep a single child and no cell, when that child is too full to move into its smaller space
        if (nc) top ||= pg;
        const child = r.u32(nc ? co : h0 + 8);
        const to = point(child, seen);
        levels--;
        B.step(nc ? co : h0 + 8, 4, (nc
          ? t(`Cell pointer 0 is ${hx(off)}, so cell 0 is at ${hx(base)} + ${hx(off)} = ${hx(co)}. Its first 4 bytes name the left child, with the lowest keys: `, `0. hücre işaretçisi ${hx(off)}; 0. hücre ${hx(base)} + ${hx(off)} = ${hx(co)} konumundadır. İlk 4 byte’ı en küçük anahtarları tutan sol alt sayfayı verir: `)
          : t('With no cells, the only child is the one named at the end of the header: ', 'Hücre olmadığı için tek alt sayfa, başlığın sonunda verilendir: '))
          + to.s + (to.ok && !levels ? t(' This tour goes no deeper.', ' Bu tur daha derine inmez.') : ''));
        if (!to.ok || !levels) return null;
        pg = child;
      }
    };
    const same = (a: number, z: number) =>
      a > z ? '' : a === z ? t(`Cell ${a} is read the same way. `, `${a}. hücre de aynı biçimde okunur. `) : t(`Cells ${a}–${z} are read the same way. `, `${a}–${z} numaralı hücreler de aynı biçimde okunur. `);
    /** The last move in a tree: the cells from `from` on, then the end of the leaf or the rest of the tree. */
    const finish = (l: Leaf, from: number, name: string) => {
      let i = from;
      while (i < l.cnt && cellAt(l, i)) i++;
      if (i < l.nc) {
        B.step(Math.min(l.q + i * 2, n - 1), 2, same(from, i - 1) + t(`Cell ${i} cannot be read: its pointer or its bytes lie outside the cell area of the page or past the end of the file.`, `${i}. hücre okunamaz: işaretçisi ya da byte’ları sayfanın hücre alanının dışında ya da dosyanın sonundan ötededir.`) + stop);
        return false;
      }
      if (!l.top) {
        B.step(l.h0 + 3, 2, same(from, l.cnt - 1) + t(`The header counts ${cells(l.nc)} and this page is the only leaf, so “${name}” ends after cell ${l.nc - 1}.`, `Başlık ${cells(l.nc)} sayar ve bu sayfa tek yapraktır; “${name}” ${l.nc - 1}. hücreden sonra biter.`));
        return true;
      }
      const o = pageAt(l.top) + (l.top === 1 ? 108 : 8);
      const to = point(r.u32(o), l.seen);
      B.step(o, 4, same(from, l.cnt - 1) + (l.table
        ? t('At the end of this leaf a scan climbs back to the parent for the next child.', 'Bu yaprak bitince tarama, sıradaki alt sayfa için üst sayfaya çıkar.')
        : t('At the end of this leaf a scan climbs back to the parent, reads the row in its cell, then takes the next child.', 'Bu yaprak bitince tarama üst sayfaya çıkar, oradaki hücrenin satırını okur, sonra sıradaki alt sayfaya geçer.'))
        + t(` The last child of page ${l.top} is `, ` ${l.top}. sayfanın son alt sayfası: `) + to.s);
      return to.ok;
    };

    const schema = descend(1, 'sqlite_schema');
    if (!schema) return;
    const KINDS: Record<string, [string, string]> = { table: ['table', 'tablosu'], index: ['index', 'dizini'], view: ['view', 'görünümü'], trigger: ['trigger', 'tetikleyicisi'] };
    const bare = (s: string) => s.replace(/^“|”$/g, '');
    const row = (i: number) => {
      const c = cellAt(schema, i);
      const cols = c && columns(c, 5)?.cols;
      if (!c || !cols || cols.length < 4) return {
        o: c ? c.co : schema.q + i * 2, n: c ? c.z - c.co : 2, root: 0, name: '', lost: true,
        say: t(`Cell ${i} cannot be read as a schema row: it is damaged or cut.`, `${i}. hücre bir şema satırı olarak okunamaz: hasarlı ya da kesik.`) + stop,
      };
      const [type, name, on, rp] = cols.map(show) as [string, string, string, string];
      const word = bare(type);
      const kind = Object.hasOwn(KINDS, word) ? KINDS[word]! : undefined;
      const s = cols[3]!.s;
      const root = s === 8 ? 0 : s && s !== 7 && s < 10 ? Number(rp) : NaN;
      const cut = c.more && cols[3]!.n < cols[3]!.sz;
      const what = !kind ? t(`${name} of unknown type ${type}`, `${type} türü bilinmeyen ${name}`) : word === 'index' || word === 'trigger'
        ? t(`${kind[0]} ${name} on ${on}`, `${name} ${kind[1]} (${on} üzerinde)`)
        : t(`${kind[0]} ${name}`, `${name} ${kind[1]}`);
      return {
        o: c.co, n: c.z - c.co, name: bare(name), lost: false, root: word === 'table' && inside(root) ? root : 0,
        say: cut ? t(`Cell ${i} at ${hx(c.co)}: ${what}. Its rootpage does not fit in this cell; it is on the overflow pages that start at page ${c.ovf}.`, `${hx(c.co)} konumundaki ${i}. hücre: ${what}. rootpage değeri bu hücreye sığmamış; ${c.ovf}. sayfadan başlayan taşma sayfalarındadır.`) : t(`Cell ${i} at ${hx(c.co)}: ${what}, rootpage ${rp}`, `${hx(c.co)} konumundaki ${i}. hücre: ${what}, rootpage ${rp}`) + (inside(root)
          ? t(`, so its b-tree starts at (${root} − 1) × ${PS} = ${hx(pageAt(root))}.`, `; b-tree’si (${root} − 1) × ${PS} = ${hx(pageAt(root))} konumunda başlar.`)
          : root === 0 || s === 0
            ? word === 'table'
              ? t(': a virtual table, which has no b-tree of its own.', ': kendi b-tree’si olmayan bir sanal tablo.')
              : t(': it has no b-tree of its own, only this row.', ': kendi b-tree’si yok, yalnızca bu satır var.')
            : t(`. That is no usable root: page 1 is sqlite_schema and the last page is ${last}.`, `. Kullanılabilir bir kök değil: 1. sayfa sqlite_schema’dır, son sayfa ise ${last}.`)),
      };
    };
    // a table with rows shows more of the scan than an empty one
    let pick = -1;
    for (let i = 0; i < schema.cnt; i++) {
      const { root } = row(i);
      if (!root) continue;
      const o = pageAt(root);
      const rows = o + 5 <= n && (b[o] === 5 || b[o] === 2 || r.u16(o + 3) > 0);
      if (pick < 0 || rows) pick = i;
      if (rows) break;
    }
    const shown = Math.min(schema.cnt, TOUR_ROWS);
    for (let i = 0; i < shown; i++) {
      const x = row(i);
      B.step(x.o, x.n, x.say);
      if (x.lost) return;
    }
    if ((shown < schema.nc || schema.top) && !finish(schema, shown, 'sqlite_schema')) return;
    if (pick < 0) {
      B.step(schema.q, schema.cnt * 2, t('No row on this page gives the root page of a table to scan, so the walk ends here.', 'Bu sayfadaki hiçbir satır taranacak bir tablonun kök sayfasını vermiyor; okuma burada biter.')
        + (schema.top ? t(' The other schema pages may still list tables.', ' Diğer şema sayfalarında yine de tablo bulunabilir.') : ''));
      return;
    }
    const { name, root, ...entry } = row(pick);
    if (pick >= shown) B.step(entry.o, entry.n, entry.say);

    const leaf = descend(root, name);
    if (!leaf) return;
    const c = cellAt(leaf, 0);
    if (!c) {
      finish(leaf, 0, name);
      return;
    }
    B.step(c.co, c.p - c.co, t(`Cell 0 at ${hx(c.co)} starts with a varint, the payload size: ${size(t, c.P)}.`, `${hx(c.co)} konumundaki 0. hücre bir varint ile başlar, yük boyutu: ${size(t, c.P)}.`)
      + (leaf.table ? t(` A second varint is the rowid: ${c.rowid}.`, ` İkinci varint rowid’dir: ${c.rowid}.`) : ''));
    const rec = columns(c, Infinity);
    if (!rec) {
      const hs = c.more ? varint(c.p, c.z) : null;
      B.step(c.p, c.z - c.p, hs && hs[0] > c.local && hs[0] <= c.P
        ? t(`The record header is ${size(t, hs[0])} long, more than this cell holds: it continues on the overflow pages.`, `Kayıt başlığı ${size(t, hs[0])}, bu hücrede duran kısımdan uzun: taşma sayfalarında sürer.`)
        : t('There is no whole record header here: the row is damaged.', 'Burada tam bir kayıt başlığı yok: satır hasarlı.'));
    }
    else {
      const list = (f: (x: Col) => string) => rec.cols.slice(0, TOUR_COLS).map(f).join(', ') + (rec.cols.length > TOUR_COLS ? ', …' : '');
      const body = rec.cols.reduce((a, x) => a + x.sz, 0);
      const room = c.P - (rec.he - c.p);
      const end = body !== room
        ? t(` The serial types add up to ${size(t, body)}, but the payload has ${room} after its header: the row is damaged.`, ` Seri türlerin toplamı ${size(t, body)}, ama yükte başlıktan sonra ${size(t, room)} var: satır hasarlı.`)
        : c.more ? '' : t(` That is the first row of “${name}”.`, ` “${name}” tablosunun ilk satırı budur.`);
      const vals = list(show);
      B.step(c.p, rec.he - c.p, t(
        `Read the record header (${size(t, rec.he - c.p)}): its own size, then a serial type per stored column, which gives type and length: `,
        `Kayıt başlığını oku (${size(t, rec.he - c.p)}): önce kendi boyutu, sonra saklanan her sütun için tür ve uzunluk veren bir seri tür: `,
      ) + list(({ s, sz }) => `${s} (${s === 8 || s === 9 ? `INTEGER ${s - 8}` : typeName(s)}${sz ? `, ${size(t, sz)}` : ''})`) + '.'
        + (leaf.table && rec.cols.slice(0, TOUR_COLS).some((x) => !x.s) ? t(' In an INTEGER PRIMARY KEY column, NULL stands for the rowid.', ' INTEGER PRIMARY KEY sütununda NULL, rowid demektir.') : '')
        + (rec.he < c.z ? '' : (body ? '' : t(' No value takes any bytes.', ' Hiçbir değer byte kaplamaz.')) + end));
      if (rec.he < c.z) B.step(rec.he, c.z - rec.he, t(`Read the values in the same order: ${vals}.`, `Değerleri aynı sırayla oku: ${vals}.`) + end);
    }

    // the first cell that overflows shows the chain; a scan reads it on the way
    let j = 0;
    let big: ReturnType<typeof cellAt> = c;
    while (big && !big.more) big = ++j < leaf.cnt ? cellAt(leaf, j) : null;
    if (big) {
      const seen = new Set<number>();
      const to = point(big.ovf, seen);
      B.step(j ? big.co : big.z, j ? big.z + 4 - big.co : 4, same(1, j - 1) + t(
        `Cell ${j}${j ? ` at ${hx(big.co)}` : ''} has a payload of ${size(t, big.P)}, more than the ${maxLocal(leaf.table)} a cell may hold here: ${size(t, big.local)} stay and the 4 bytes after them say where it goes on: `,
        `${j ? `${hx(big.co)} konumundaki ` : ''}${j}. hücrenin yükü ${size(t, big.P)}, bir hücrenin burada tutabileceği en çok ${size(t, maxLocal(leaf.table))}’ı aşar: ${size(t, big.local)} burada kalır, ardındaki 4 byte devamının yerini verir: `,
      ) + to.s);
      if (!to.ok) return;
      let left = big.P - big.local;
      for (let pg = big.ovf, hop = 0, end = false; !end; hop++) {
        seen.add(pg);
        const o = pageAt(pg);
        const k = Math.min(left, U - 4);
        const cut = o + 4 + k > n;
        const next = cut ? 0 : r.u32(o);
        if (!cut) left -= k;
        end = !left || !inside(next) || seen.has(next);
        if (!hop || end) B.step(o, 4 + k, (hop > 1 ? t(`${hop - 1} more ${hop === 2 ? 'page of the chain is' : 'pages of the chain are'} read the same way. `, `Zincirin ${hop - 1} sayfası daha aynı biçimde okunur. `) : '') + (cut
          ? t(`Overflow page ${pg} at ${hx(o)} is cut: the file ends at ${hx(n)}.`, `${hx(o)} konumundaki ${pg}. sayfa (taşma) kesik: dosya ${hx(n)} konumunda biter.`) + stop
          : t(`Overflow page ${pg} at ${hx(o)}: its first 4 bytes name the next page, ${next || '0 (none)'}, and ${size(t, k)} of the payload follow.`, `${hx(o)} konumundaki ${pg}. sayfa (taşma): ilk 4 byte’ı sonraki sayfayı verir, ${next || '0 (yok)'}; ardından yükün ${size(t, k)}’ı gelir.`)
            + (!left
              ? t(` That completes the ${size(t, big.P)}.`, ` Böylece ${size(t, big.P)} tamamlanır.`)
              : !next
                ? t(` ${size(t, left)} are still missing: the chain is damaged.`, ` ${size(t, left)} hâlâ eksik: zincir hasarlı.`) + stop
                : end ? t(' Next: ', ' Sıradaki: ') + point(next, seen).s : '')));
        pg = next;
      }
      if (left) return;
    }
    finish(leaf, big ? j + 1 : 1, name);
  };
  tour();

  for (let pg = 1; pg <= pages; pg++) {
    if (role[pg]) continue;
    const t0 = b[pageAt(pg) + (pg === 1 ? 100 : 0)];
    if (t0 === 2 || t0 === 5 || t0 === 10 || t0 === 13) {
      role[pg] = BTREE;
      btree(pg);
      reservedTail(pg);
    }
  }

  let steps = 0;
  for (const [first, total, owner] of overflows) {
    let pg = first;
    let left = total;
    while (left > 0 && validPage(pg) && !role[pg] && steps++ < MAX_OVERFLOW_STEPS) {
      role[pg] = OVERFLOW;
      const o = pageAt(pg);
      if (o + 4 > n) break;
      const next = r.u32(o);
      const k = Math.min(left, U - 4);
      B.group(t(`Page ${pg} · overflow (${owner})`, `Sayfa ${pg} · taşma (${owner})`));
      B.add(o, 4, 'len', t('Next overflow page', 'Sonraki taşma sayfası'), next || t('0 · last', '0 · son'));
      B.add(o + 4, k, 'dat', t('Overflow payload', 'Taşan yük'), by(k), t('Continuation of a record that did not fit in its b-tree cell.', 'B-tree hücresine sığmayan kaydın devamı.'));
      if (o + 4 + k < o + U) B.add(o + 4 + k, U - 4 - k, 'dat', t('Unused', 'Kullanılmayan'), by(U - 4 - k));
      reservedTail(pg);
      left -= k;
      pg = next;
    }
  }

  for (let pg = 1; pg <= pages; pg++) {
    const o = pageAt(pg);
    const kind = role[pg];
    if (kind === BTREE || kind === OVERFLOW) continue;
    if (kind === TRUNK) {
      B.group(t(`Page ${pg} · freelist trunk`, `Sayfa ${pg} · boş liste gövdesi`));
      const s = seq(r, B, o, [
        ['next', 4, 'len', t('Next trunk page', 'Sonraki gövde sayfası'), pageNo],
        ['cnt', 4, 'len', t('Leaf page count', 'Yaprak sayfa sayısı'), String],
      ]);
      const cnt = Math.min(Number(s.cnt ?? 0), (U - 8) >> 2);
      if (cnt && s._end === o + 8) {
        const list: number[] = [];
        for (let i = 0; i < Math.min(cnt, 20) && o + 12 + i * 4 <= n; i++) list.push(r.u32(o + 8 + i * 4));
        B.add(o + 8, cnt * 4, 'len', t('Leaf page numbers', 'Yaprak sayfa numaraları'), list.join(', ') + (cnt > 20 ? ' …' : ''), t('Free pages listed by this trunk page.', 'Bu gövde sayfasının listelediği boş sayfalar.'));
      }
      B.add(o + 8 + cnt * 4, U - 8 - cnt * 4, 'dat', t('Unused', 'Kullanılmayan'), by(U - 8 - cnt * 4));
    } else if (kind === FREE_LEAF) {
      B.group(t(`Page ${pg} · freelist leaf`, `Sayfa ${pg} · boş liste yaprağı`));
      B.add(o, U, 'dat', t('Free page', 'Boş sayfa'), by(U), t('Unused page waiting for reuse; it may still contain deleted data.', 'Yeniden kullanılmayı bekleyen sayfa; silinmiş veri barındırabilir.'));
    } else if (kind === PTRMAP) {
      B.group(t(`Page ${pg} · pointer map`, `Sayfa ${pg} · işaretçi haritası`));
      B.add(o, U, 'dat', t('Pointer map entries', 'İşaretçi haritası kayıtları'), by(U), t('5-byte entries: page type and parent page of each following page, used by auto-vacuum.', '5 byte’lık kayıtlar: sonraki her sayfanın türü ve üst sayfası; auto-vacuum kullanır.'));
    } else {
      B.group(t(`Page ${pg} · unidentified`, `Sayfa ${pg} · tanımlanamayan`));
      const skip = pg === 1 ? 100 : 0;
      B.add(o + skip, U - skip, 'dat', t('Page data', 'Sayfa verisi'), by(U), t('Not reachable as a b-tree, freelist or overflow page from this parse.', 'Bu ayrıştırmada b-tree, boş liste ya da taşma sayfası olarak bulunamadı.'));
    }
    reservedTail(pg);
  }
}
