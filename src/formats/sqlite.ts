import { by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import { seq } from '../core/model';
import type { Builder, Spec } from '../core/model';

const MAX_TRUNKS = 100_000;
// Cells plus decoded columns; past the builder's field cap more work only burns time.
const MAX_WORK = 400_000;
const MAX_COLUMNS = 128;
const MAX_FREEBLOCKS = 1000;
const MAX_OVERFLOW_STEPS = 1_000_000;
const PREVIEW = 200;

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
  if (n < 100) return B.short(n);
  B.add(72, 20, 'hdr', t('Reserved for expansion', 'Genişleme için ayrılmış'), '20 byte', t('Must be zero.', 'Sıfır olmalıdır.'));
  const vvf = r.u32(92);
  B.add(92, 4, 'hdr', t('Version-valid-for number', 'Geçerli sürüm numarası'), vvf + (vvf === Number(h.cc) ? t(' · matches change counter', ' · değişiklik sayacıyla aynı') : t(' · stale', ' · eski')), t('Change counter value when the SQLite version below last wrote the file.', 'Aşağıdaki SQLite sürümünün dosyaya son yazdığı andaki değişiklik sayacı.'));
  B.add(96, 4, 'hdr', t('SQLite version number', 'SQLite sürüm numarası'), version(r.u32(96)), t('SQLITE_VERSION_NUMBER of the library that last wrote the file.', 'Dosyaya son yazan kütüphanenin SQLITE_VERSION_NUMBER değeri.'));

  const PS = Number(h.ps) === 1 ? 65536 : Number(h.ps);
  if (PS < 512 || PS > 65536 || PS & (PS - 1)) return;
  const reserved = Number(h.res);
  const U = PS - reserved;
  if (U < 480) return;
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
    if (s === 7) return sz === 8 ? String(dv.getFloat64(p)) : '…';
    if (s & 1) return JSON.stringify(dec.decode(b.subarray(p, p + Math.min(sz, PREVIEW))));
    return by(sz);
  };

  /** One SQLite record (header + values) inside the local part of a cell payload [p, z). */
  const record = (p: number, z: number, schema: boolean) => {
    const hs = varint(p, z);
    if (!hs || hs[0] < hs[1] || p + hs[0] > z) {
      if (z > p) B.add(p, z - p, 'dat', t('Payload', 'Yük'), by(z - p));
      return;
    }
    const types: number[] = [];
    let q = p + hs[1];
    const he = p + hs[0];
    while (q < he && types.length < MAX_COLUMNS) {
      const v = varint(q, he);
      if (!v) break;
      types.push(v[0]);
      q += v[1];
    }
    work += 1 + types.length;
    B.add(p, hs[0], 'hdr', t('Record header', 'Kayıt başlığı'), types.map(typeName).join(', '), t('Header size varint, then one serial type varint per column: it gives the column’s type and size.', 'Başlık boyutu varint’i, ardından her sütun için tür ve boyutu veren bir seri tür varint’i.'));
    q = he;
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
    if (type === 5) return;
    const X = table ? U - 35 : Math.floor(((U - 12) * 64) / 255) - 23;
    const M = Math.floor(((U - 12) * 32) / 255) - 23;
    let local = P;
    if (P > X) {
      const K = M + ((P - M) % (U - 4));
      local = K <= X ? K : M;
    }
    const z = Math.min(q + local, lim);
    record(q, z, schema && table);
    if (local < P && z + 4 <= lim) {
      const ovf = r.u32(z);
      B.add(z, 4, 'len', t(`Cell ${i} · first overflow page`, `Hücre ${i} · ilk taşma sayfası`), ovf, t('The rest of the payload continues on this chain of overflow pages.', 'Yükün kalanı bu taşma sayfası zincirinde devam eder.'));
      overflows.push([ovf, P - local, t(`page ${pg} cell ${i}`, `sayfa ${pg} hücre ${i}`)]);
    }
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
    for (let i = 0; i < cnt; i++) {
      const off = r.u16(hd._end + i * 2);
      const co = base + off;
      if (co < q || co >= pend) continue;
      // shortcut: cells past MAX_WORK are left unmapped, raise it if the viewer gets a field budget per page
      if (work++ >= MAX_WORK) break;
      cell(pg, type, co, pend, i, schema);
    }
    // shortcut: fragmented 1-3 byte holes stay unmapped, nothing points to them; fine while they stay tiny
    let fb = Number(hd.fb);
    for (let k = 0; k < MAX_FREEBLOCKS && fb && base + fb + 4 <= pend; k++) {
      const o = base + fb;
      const next = r.u16(o);
      const size = r.u16(o + 2);
      B.add(o, 2, 'len', t('Freeblock · next', 'Serbest blok · sonraki'), next ? hx(next) : t('0 · last', '0 · son'));
      B.add(o + 2, 2, 'len', t('Freeblock · size', 'Serbest blok · boyut'), by(size));
      if (size > 4) B.add(o + 4, Math.min(size, pend - o) - 4, 'dat', t('Freeblock · free bytes', 'Serbest blok · boş byte'), by(size - 4), t('Space released by deleted cells; may still hold old data.', 'Silinen hücrelerden kalan alan; eski veri barındırabilir.'));
      if (next <= fb + 3) break;
      fb = next;
    }
  };

  const reservedTail = (pg: number) => {
    const o = pageAt(pg) + U;
    if (reserved && o < n) B.add(o, reserved, 'dat', t('Reserved space', 'Ayrılmış alan'), by(reserved), t('Per-page bytes set aside by the header’s reserved-space field.', 'Başlıktaki ayrılmış alan değerince her sayfada ayrılan byte’lar.'));
  };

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
