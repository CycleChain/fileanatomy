import { at, by, float, hx, reader } from '../core/bytes';
import { size, type Builder } from '../core/model';

const MAX_ITEMS = 2_000_000;
const MAX_SUBSECTIONS = 10_000;
// xref entries shown one by one in the whole file; each costs an object-header check.
const MAX_XREF_SHOWN = 50_000;
// Whitespace scanned between the tokens of "N G obj"; keeps xref and startxref checks O(1) each.
const MAX_HEAD_WS = 256;
const MAX_DICT_SCAN = 1 << 16;
const SNIFF = 2048;
// Tour limits: dictionary bytes and xref subsections it reads in all, xref sections and page tree levels it follows, and how many of each it shows.
const MAX_TOUR_DICT = 4 << 20;
const MAX_TOUR_SUBS = 200_000;
const MAX_SECTIONS = 256;
const MAX_LEVELS = 64;
const TOUR_SECTIONS = 4;
const TOUR_LEVELS = 4;
const TOUR_STREAMS = 3;

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
const DELIM = [...'()<>[]{}/%'].map((c) => c.charCodeAt(0));
const isDigit = (c: number | undefined) => c !== undefined && c >= 48 && c <= 57;

/** Forward search that remembers its last hit, so monotonically growing queries stay linear overall. */
function finder(b: Uint8Array, word: string, ok: (i: number) => boolean = () => true) {
  const c0 = word.charCodeAt(0);
  let from = -1;
  let hit = -1;
  return (p: number) => {
    if (from >= 0 && from <= p && (hit < 0 || hit >= p)) return hit;
    from = p;
    hit = -1;
    for (let i = b.indexOf(c0, p); i >= 0; i = b.indexOf(c0, i + 1)) {
      if (at(b, i, word) && ok(i)) {
        hit = i;
        break;
      }
    }
    return hit;
  };
}

export function pdf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const n = b.length;
  const ws = (p: number, z = n) => {
    while (p < z && WS[b[p]!]) p++;
    return p;
  };
  const lineEnd = (p: number) => {
    while (p < n && b[p] !== 10 && b[p] !== 13) p++;
    if (b[p] === 13) p++;
    if (b[p] === 10) p++;
    return p;
  };
  const int = (p: number): [number, number] | null => {
    let v = 0;
    let q = p;
    while (q < n && q - p < 12 && isDigit(b[q])) v = v * 10 + b[q++]! - 48;
    return q > p ? [v, q] : null;
  };
  /** Parses "N G obj" at p; returns [number, generation, end] or null. */
  const objHead = (p: number): [number, number, number] | null => {
    const a = int(p);
    if (!a || !WS[b[a[1]]!]) return null;
    const g = int(ws(a[1], a[1] + MAX_HEAD_WS));
    if (!g || !WS[b[g[1]]!]) return null;
    const q = ws(g[1], g[1] + MAX_HEAD_WS);
    return at(b, q, 'obj') && (q + 3 >= n || !/[A-Za-z]/.test(String.fromCharCode(b[q + 3]!))) ? [a[0], g[0], q + 3] : null;
  };
  const snippet = (p: number, z: number) => r.str(p, Math.min(z - p, 200)).replace(/\s+/g, ' ').trim();
  /** End of a << >> dictionary starting at p, skipping (strings); stops after MAX_DICT_SCAN bytes. */
  const dictEnd = (p: number) => {
    let depth = 0;
    const lim = Math.min(n, p + MAX_DICT_SCAN);
    for (let i = p; i < lim; i++) {
      const c = b[i]!;
      if (c === 40) {
        let pd = 0;
        for (; i < lim; i++) {
          if (b[i] === 92) i++;
          else if (b[i] === 40) pd++;
          else if (b[i] === 41 && --pd === 0) break;
        }
      } else if (c === 60 && b[i + 1] === 60) {
        depth++;
        i++;
      } else if (c === 62 && b[i + 1] === 62) {
        i++;
        if (--depth <= 0) return i + 1;
      }
    }
    return lim;
  };
  // shortcut: keywords are found by plain search, so "stream"/"endobj" inside a (string) can mislead, upgrade to a tokenizer if real files hit it
  const endobjF = finder(b, 'endobj');
  const streamF = finder(b, 'stream', (i) => !at(b, i - 3, 'end') && (b[i + 6] === 10 || b[i + 6] === 13));
  const endstreamF = finder(b, 'endstream');
  const startxrefF = finder(b, 'startxref');

  /** Readers skip white space between an offset and what it points to. */
  const skip = (off: number) => ws(off, off + MAX_HEAD_WS);
  const pointsTo = (off: number) => off < n && (at(b, skip(off), 'xref') || objHead(skip(off)) !== null);
  /** Bytes per xref entry of the subsection whose entries start at p: 20, or 19 when the line end is one byte, a flaw readers accept. */
  const entrySize = (p: number) => ((b[p + 18] === 10 || b[p + 18] === 13) && (isDigit(b[p + 19]) || at(b, p + 19, 'trailer')) ? 19 : 20);
  const ok = (good: boolean) => (good ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR'));

  let p = 0;
  let xrefBudget = MAX_XREF_SHOWN;
  // end of the last object, xref, trailer or startxref, and of the last %%EOF: every revision ends with %%EOF
  let body = 0;
  let eof = -1;
  // for the tour: last offset of each object number, object streams, the first object, the last dictionary with /Root, the catalog
  const objs = new Map<number, number>();
  const packs: number[] = [];
  let first = -1;
  let trail = -1;
  let cat = -1;
  if (at(b, 0, '%PDF-')) {
    B.group(t('Header', 'Başlık'));
    B.add(0, 5, 'sig', t('Signature', 'İmza'), '%PDF-', t('Every PDF file starts with %PDF- followed by the version.', 'Her PDF dosyası %PDF- ve ardından sürümle başlar.'));
    p = lineEnd(5);
    B.add(5, p - 5, 'hdr', t('Version', 'Sürüm'), r.str(5, Math.min(p - 5, 16)).trim(), t('PDF version this file declares; the catalog’s /Version entry can raise it.', 'Dosyanın bildirdiği PDF sürümü; katalogdaki /Version girdisi bunu yükseltebilir.'));
    if (b[p] === 37) {
      const e = lineEnd(p);
      let bin = false;
      for (let i = p; i < e; i++) if (b[i]! >= 128) bin = true;
      if (bin) {
        B.add(p, e - p, 'hdr', t('Binary marker', 'İkili veri işareti'), by(e - p), t('A comment with bytes above 127, so transfer tools treat the file as binary.', 'Aktarım araçları dosyayı ikili veri saysın diye 127’den büyük byte’lar içeren yorum.'));
        p = e;
      }
    }
  }

  for (let items = 0; p < n && items < MAX_ITEMS; items++) {
    const s = p;
    const c = b[p]!;
    if (WS[c]) {
      p = ws(p);
      B.add(s, p - s, 'dat', t('Whitespace', 'Boşluk'), by(p - s));
      continue;
    }
    const head = isDigit(c) ? objHead(p) : null;
    if (head) {
      const [num, gen, he] = head;
      const bs = ws(he);
      const eo = endobjF(bs);
      const so = streamF(bs);
      const hasStream = so >= 0 && (eo < 0 || so < eo);
      const be = hasStream ? so : eo < 0 ? n : eo;
      const text = r.str(bs, Math.min(be - bs, SNIFF));
      const type = /\/Type\s*\/(\w+)/.exec(text)?.[1];
      const filter = /\/Filter\s*\[?\s*\/(\w+)/.exec(text)?.[1];
      const len = /\/Length\s+(\d+)(\s+\d+\s+R)?/.exec(text);
      objs.set(num, s);
      if (first < 0) first = s;
      if (type === 'Catalog') cat = num;
      if (type === 'XRef' && /\/Root\b/.test(text)) trail = bs;
      if (type === 'ObjStm' && hasStream) packs.push(s);
      B.group(t(`Object ${num} ${gen}`, `Nesne ${num} ${gen}`) + (type ? ` · ${type}` : '') + (hasStream ? ' · stream' : ''));
      B.add(s, bs - s, 'hdr', t('Object header', 'Nesne başlığı'), `${num} ${gen} obj`, t('Indirect object number and generation; other objects refer to it as “N G R”.', 'Dolaylı nesne numarası ve nesil numarası; diğer nesneler ona “N G R” diye başvurur.'));
      if (be > bs) {
        const dict = at(b, bs, '<<');
        B.add(bs, be - bs, 'str', dict ? t('Dictionary', 'Sözlük') : t('Value', 'Değer'), snippet(bs, be), dict ? t('Key/value pairs: /Name keys with numbers, strings, arrays, dictionaries or N G R references.', 'Anahtar/değer çiftleri: /Ad anahtarları ve sayı, dize, dizi, sözlük ya da N G R başvuruları.') : t('The object’s direct value.', 'Nesnenin doğrudan değeri.'));
      }
      p = be;
      if (hasStream) {
        let d = so + 6;
        if (b[d] === 13) d++;
        if (b[d] === 10) d++;
        B.add(so, d - so, 'hdr', t('stream keyword', 'stream anahtar kelimesi'), 'stream', t('Raw stream bytes start right after this keyword and its end-of-line.', 'Ham akış byte’ları bu anahtar kelime ve satır sonundan hemen sonra başlar.'));
        let end = -1;
        let note = '';
        // shortcut: an indirect /Length (N G R) is not resolved, the endstream keyword is searched instead
        if (len && !len[2]) {
          const L = Number(len[1]);
          const e = d + L;
          const match = e <= n && at(b, ws(e), 'endstream');
          if (match) end = e;
          note = ' · /Length ' + (match ? t('valid', 'doğru') : t('MISMATCH', 'UYUŞMUYOR'));
        }
        let es = -1;
        if (end < 0) {
          es = endstreamF(d);
          end = es < 0 ? n : es;
          if (end > d && b[end - 1] === 10) end--;
          if (end > d && b[end - 1] === 13) end--;
        } else es = ws(end);
        // shortcut: filters (FlateDecode, DCT...) are not decoded, the parser is synchronous and has no inflater
        B.add(d, end - d, 'dat', t('Stream data', 'Akış verisi'), by(end - d) + (filter ? ' · ' + filter : t(' · unfiltered', ' · filtresiz')) + note, filter ? t(`Encoded with /${filter}; decode it to get the content.`, `/${filter} ile kodlanmış; içeriğe ulaşmak için çözülmesi gerekir.`) : t('Unencoded stream content, e.g. page drawing operators.', 'Kodlanmamış akış içeriği, ör. sayfa çizim komutları.'));
        p = end;
        if (es >= 0 && at(b, es, 'endstream')) {
          p = ws(es + 9);
          B.add(end, p - end, 'hdr', t('endstream keyword', 'endstream anahtar kelimesi'), 'endstream');
        }
      }
      if (at(b, p, 'endobj')) {
        const e = ws(p + 6);
        B.add(p, e - p, 'hdr', t('endobj keyword', 'endobj anahtar kelimesi'), 'endobj', t('Closes the indirect object.', 'Dolaylı nesneyi kapatır.'));
        p = e;
      }
      if (p <= s) p = s + 1;
      body = p;
      continue;
    }
    if (at(b, p, 'xref') && (p + 4 >= n || WS[b[p + 4]!])) {
      B.group(t('Cross-reference table (xref)', 'Çapraz başvuru tablosu (xref)'));
      p = ws(p + 4);
      B.add(s, p - s, 'hdr', t('xref keyword', 'xref anahtar kelimesi'), 'xref', t('Starts the table that gives the byte offset of every object.', 'Her nesnenin byte ofsetini veren tabloyu başlatır.'));
      for (let k = 0; k < MAX_SUBSECTIONS; k++) {
        const a = int(p);
        if (!a || b[a[1]] !== 32) break;
        const cnt = int(a[1] + 1);
        if (!cnt) break;
        const he = ws(cnt[1]);
        const first = a[0];
        B.add(p, he - p, 'len', t('Subsection header', 'Alt bölüm başlığı'), t(`objects ${first}–${first + cnt[0] - 1} · ${cnt[0]} entries`, `nesne ${first}–${first + cnt[0] - 1} · ${cnt[0]} kayıt`), t('First object number and entry count of this subsection.', 'Bu alt bölümün ilk nesne numarası ve kayıt sayısı.'));
        p = he;
        const w = entrySize(p);
        let m = Math.min(cnt[0], Math.floor((n - p) / w));
        // shortcut: entries past MAX_XREF_SHOWN in the file are one field, raise it if the viewer pages fields lazily
        const shown = Math.min(m, xrefBudget);
        xrefBudget -= shown;
        for (let i = 0; i < shown; i++, p += w) {
          const digits = r.str(p, 10);
          // the header may count more entries than there are: what follows is not one
          if (!/^\s*\d+$/.test(digits)) {
            m = i;
            break;
          }
          const off = Number(digits);
          const g = Number(r.str(p + 11, 5));
          const used = b[p + 17] === 110;
          const num = first + i;
          let v = t(`object ${num} · `, `nesne ${num} · `);
          let good = true;
          if (used) {
            const h = objHead(skip(off));
            // some writers list objects they never wrote at offset 0, and readers take those as missing
            const none = digits === '0000000000';
            good = none || (off < n && h !== null && h[0] === num && h[1] === g);
            v += t(`offset ${off} · gen ${float(t, g)} · in use`, `ofset ${off} · nesil ${float(t, g)} · kullanımda`) + (none ? t(' · no such object', ' · böyle bir nesne yok') : ok(good));
          } else v += t(`free · next free ${off} · gen ${float(t, g)}`, `boş · sonraki boş ${off} · nesil ${float(t, g)}`);
          B.add(p, w, 'len', t(`Entry ${num}`, `Kayıt ${num}`), v, w === 20 ? t('20 bytes: 10-digit offset, 5-digit generation, n (in use) or f (free), end-of-line.', '20 byte: 10 haneli ofset, 5 haneli nesil, n (kullanımda) ya da f (boş), satır sonu.')
            : t('10-digit offset, 5-digit generation, n (in use) or f (free), end-of-line. The specification asks for 20 bytes with a 2-byte end-of-line; this file uses 1 byte, so 19.', '10 haneli ofset, 5 haneli nesil, n (kullanımda) ya da f (boş), satır sonu. Belirtim 2 byte’lık satır sonuyla 20 byte ister; bu dosya 1 byte kullanır, yani 19.'));
          if (!good) B.bad();
        }
        if (m > shown) {
          B.add(p, (m - shown) * w, 'len', t('More entries', 'Diğer kayıtlar'), t(`${m - shown} entries`, `${m - shown} kayıt`));
          p += (m - shown) * w;
        }
        if (m < cnt[0]) break;
      }
      if (p <= s) p = s + 1;
      body = p;
      continue;
    }
    if (at(b, p, 'trailer')) {
      B.group(t('Trailer', 'Trailer (kuyruk)'));
      const ds = ws(p + 7);
      B.add(s, ds - s, 'hdr', t('trailer keyword', 'trailer anahtar kelimesi'), 'trailer');
      p = ds;
      if (at(b, ds, '<<')) {
        const sx = startxrefF(ds);
        const de = Math.min(dictEnd(ds), sx < 0 ? n : sx);
        p = ws(de);
        if (/\/Root\b/.test(r.str(ds, Math.min(de - ds, SNIFF)))) trail = ds;
        B.add(ds, p - ds, 'str', t('Trailer dictionary', 'Trailer sözlüğü'), snippet(ds, de), t('/Size is the object count, /Root the document catalog, /Info the metadata, /Prev the previous xref after an update.', '/Size nesne sayısı, /Root belge kataloğu, /Info meta veri, /Prev güncelleme sonrası önceki xref.'));
      }
      body = p;
      continue;
    }
    if (at(b, p, 'startxref')) {
      B.group('startxref');
      const ns = ws(p + 9);
      B.add(s, ns - s, 'hdr', t('startxref keyword', 'startxref anahtar kelimesi'), 'startxref', t('Readers start at the end of the file: this points them to the last cross-reference section.', 'Okuyucular dosyanın sonundan başlar: bu onları son çapraz başvuru bölümüne yönlendirir.'));
      p = ns;
      const v = int(ns);
      if (v) {
        p = ws(v[1]);
        const final = startxrefF(p) < 0;
        const good = pointsTo(v[0]);
        if (!v[0] && !final) B.add(ns, p - ns, 'len', t('xref offset', 'xref ofseti'), t('0 · placeholder, the last startxref counts', '0 · yer tutucu, geçerli olan son startxref'), t('A linearized file has 0 here in its first section; readers do not use it.', 'Doğrusallaştırılmış bir dosyanın ilk bölümünde burada 0 yazar; okuyucular bu değeri kullanmaz.'));
        else B.add(ns, p - ns, 'len', t('xref offset', 'xref ofseti'), v[0] + ok(good), t('Byte offset of the last xref table or xref stream object.', 'Son xref tablosunun ya da xref akış nesnesinin byte ofseti.'));
        if (final && !good) B.bad();
      }
      body = p;
      continue;
    }
    if (c === 37) {
      p = ws(lineEnd(p));
      if (at(b, s, '%%EOF')) {
        B.group(t('End of file', 'Dosya sonu'));
        eof = p;
        B.add(s, p - s, 'sig', t('End-of-file marker', 'Dosya sonu işareti'), '%%EOF', t('Ends the file or one incremental update; later bytes belong to an appended update.', 'Dosyayı ya da bir artımlı güncellemeyi bitirir; sonraki byte’lar eklenmiş bir güncellemeye aittir.'));
      } else B.add(s, p - s, 'str', t('Comment', 'Yorum'), snippet(s, p), t('Everything from % to the end of the line is a comment.', '% işaretinden satır sonuna kadar her şey yorumdur.'));
      continue;
    }
    // Unknown token: leave the line unmapped and resync at the next line.
    p = lineEnd(p);
    if (p <= s) p = s + 1;
  }
  // a file cut short loses its last %%EOF first; structure after the last %%EOF is an update that never got one
  if (p >= n && eof < body) B.short(n);

  // The read-order tour: from the end of the file to the first page, as a reader goes; the scan above only helps where the xref cannot.
  const num = (s = '') => (/^\+?\d{1,12}$/.test(s) ? Number(s) : -1);
  const ref = (s = '') => Number(/^(\d{1,10})\s+\d{1,5}\s+R$/.exec(s)?.[1] ?? -1);
  const clip = (s: string) => (s.length > 40 ? s.slice(0, 40) + '…' : s).replace(/\s+/g, ' ');
  const total = (k: number) => k.toLocaleString(t('en', 'tr'));
  let fuel = MAX_TOUR_DICT;
  /** Values of the dictionary at p by top-level key, so nested dictionaries and strings cannot pass for its own; null when it does not close. */
  const dict = (p: number) => {
    const v = new Map<string, [number, number]>();
    const open: number[] = [];
    const lim = Math.min(n, p + fuel);
    let key = '';
    let vs = -1;
    let i = p;
    if (!at(b, p, '<<')) return null;
    while (i < lim) {
      const s = i;
      const c = b[i++]!;
      if (WS[c]) continue;
      if (c === 37) {
        while (i < lim && b[i] !== 10 && b[i] !== 13) i++;
        continue;
      }
      if (c === 40) {
        for (let d = 1; i < lim && d; i++) {
          if (b[i] === 92) i++;
          else if (b[i] === 40) d++;
          else if (b[i] === 41) d--;
        }
      } else if (c === 60 && b[i] === 60) {
        i++;
        if (open.push(c) === 1) continue;
      } else if (c === 62 && b[i] === 62) {
        i++;
        if (open.pop() !== 60) break;
        if (!open.length) {
          fuel -= i - p;
          return { o: p, n: i - p, v, get: (k: string) => (v.has(k) ? r.str(v.get(k)![0], Math.min(v.get(k)![1], MAX_DICT_SCAN)) : undefined) };
        }
      } else if (c === 60) while (i < lim && b[i++] !== 62);
      else if (c === 91) open.push(c);
      else if (c === 93) {
        if (open.pop() !== 91) break;
      } else while (i < lim && !WS[b[i]!] && !DELIM.includes(b[i]!)) i++;
      if (c === 47 && open.length === 1 && (!key || vs >= 0)) {
        key = r.str(s + 1, Math.min(i - s - 1, 127)).replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
        vs = -1;
      } else if (key) {
        if (vs < 0) vs = s;
        v.set(key, [vs, i - vs]);
      }
    }
    fuel -= Math.min(i, lim) - p;
    return null;
  };
  type Dict = NonNullable<ReturnType<typeof dict>>;
  const keys = (d: Dict, ks: string[]) => ks.filter((k) => d.v.has(k)).map((k) => `/${k} ${clip(d.get(k)!)}`).join(', ');

  /** One cross-reference section: subs are [first object, entry count, offset of the entries, bytes per entry], the offset -1 in an xref stream. */
  interface Section {
    o: number;
    z: number;
    subs: [number, number, number, number][];
    d: Dict | null;
    stream?: number;
  }
  let subsLeft = MAX_TOUR_SUBS;
  const section = (off: number): Section | null => {
    const gap = (p: number) => ws(p, p + MAX_HEAD_WS);
    const o = gap(off);
    const subs: Section['subs'] = [];
    if (at(b, o, 'xref')) {
      let p = gap(o + 4);
      for (; subsLeft > 0; subsLeft--) {
        const a = int(p);
        const c = a && int(gap(a[1]));
        if (!c) break;
        const e = gap(c[1]);
        const w = entrySize(e);
        subs.push([a[0], c[0], e, w]);
        p = gap(Math.min(n, e + c[0] * w));
      }
      return { o, z: p, subs, d: at(b, p, 'trailer') ? dict(gap(p + 7)) : null };
    }
    const h = objHead(o);
    const d = h && dict(gap(h[2]));
    if (!d || d.get('Type') !== '/XRef') return null;
    const ix = d.get('Index');
    const list = ix === undefined ? ['0', String(Math.max(0, num(d.get('Size'))))] : /^\[[\d\s]+\]$/.test(ix) ? ix.match(/\d+/g)! : ['0', 'Infinity'];
    for (let i = 0; i + 1 < list.length; i += 2) subs.push([Number(list[i]), Number(list[i + 1]), -1, 0]);
    return { o, z: d.o + d.n, subs, d, stream: h[0] };
  };

  const secs: Section[] = [];
  let rebuilt = false;
  let lost = false;
  type Hit = { k: 'entry' | 'wrong' | 'free'; e: number; off: number; o: number; sec: number; sub: number[] } | { k: 'packed'; sec: number } | { k: 'none' };
  /** What the xref says about an object; the section read first wins. */
  const find = (id: number): Hit => {
    if (!rebuilt) for (const [i, s] of secs.entries()) {
      const sub = s.subs.find((x) => id >= x[0] && id < x[0] + x[1]);
      if (!sub) continue;
      if (s.stream !== undefined) return { k: 'packed', sec: i };
      const e = sub[2] + sub[3] * (id - sub[0]);
      const m = /^(\d{10}) \d{5} ([nf])/.exec(r.str(e, 18));
      const off = Number(m?.[1]);
      const o = ws(off, off + MAX_HEAD_WS);
      // a hybrid file marks objects free in the table and lists them in the /XRefStm stream, the section read next
      if (m?.[2] === 'f' && s.d?.v.has('XRefStm') && secs[i + 1]?.stream !== undefined && secs[i + 1]!.subs.some((x) => id >= x[0] && id < x[0] + x[1])) continue;
      return { k: !m ? 'wrong' : m[2] === 'f' ? 'free' : objHead(o)?.[0] === id ? 'entry' : 'wrong', e, off, o, sec: i, sub };
    }
    return { k: 'none' };
  };

  /** Offset of an object: from its entry, or from the scan where the sections cannot say; what complete sections do not list is null. */
  const place = (id: number, h = find(id), root = false) =>
    h.k === 'entry' ? h.o : h.k === 'free' || (h.k === 'none' && !rebuilt && !lost && !root) ? undefined : objs.get(id);

  type Span = [number, number];
  /** Data of the stream whose dictionary is d; `sure` when /Length, also an indirect one, ends at endstream. */
  const payload = (d: Dict) => {
    const s = ws(d.o + d.n);
    if (!at(b, s, 'stream')) return null;
    let a = s + 6;
    if (b[a] === 13) a++;
    if (b[a] === 10) a++;
    const x = place(ref(d.get('Length')));
    const e = a + (x === undefined ? num(d.get('Length')) : (int(ws(objHead(x)![2]))?.[0] ?? -1));
    if (e >= a && e <= n && at(b, ws(e), 'endstream')) return { a, z: e, sure: true, cut: false };
    const es = endstreamF(a);
    let z = es < 0 ? n : es;
    if (z > a && b[z - 1] === 10) z--;
    if (z > a && b[z - 1] === 13) z--;
    return { a, z, sure: false, cut: es < 0 };
  };
  /** Finds an object the way the file allows and opens it; records the step that ends the walk and returns null when it cannot. */
  const open = (id: number, from: Span, root = false) => {
    const h = find(id);
    if (h.k === 'free') {
      B.step(h.e, h.sub[3]!, t(
        `The entry of object ${id} at ${hx(h.e)} marks it free (f), so the reference counts as null and the walk ends here.`,
        `${id} numaralı nesnenin ${hx(h.e)} konumundaki kaydı onu boş (f) gösterir; başvuru null sayılır ve okuma burada biter.`,
      ));
      return null;
    }
    const want = Number(/^\d+\s+(\d+)/.exec(r.str(...from))?.[1] ?? 0);
    const gen = h.k === 'entry' ? Number(r.str(h.e + 11, 5)) : 0;
    if (h.k === 'entry' && want !== gen) {
      B.step(h.e, h.sub[3]!, t(
        `The entry of object ${id} at ${hx(h.e)} has generation ${float(t, gen)}, but the reference asks for generation ${float(t, want)}. That object does not exist, so the reference counts as null and the walk ends here.`,
        `${id} numaralı nesnenin ${hx(h.e)} konumundaki kaydında nesil ${float(t, gen)}, ama başvuru ${float(t, want)} numaralı nesli istiyor. Böyle bir nesne yok; başvuru null sayılır ve okuma burada biter.`,
      ));
      return null;
    }
    const o = place(id, h, root);
    if (o === undefined) {
      const pk = packs[0];
      const ph = pk === undefined || (!rebuilt && h.k !== 'packed') ? null : objHead(pk);
      const pd = ph && dict(ws(ph[2]));
      if (pk !== undefined && ph && pd) {
        const data = payload(pd);
        const z = data?.z ?? pd.o + pd.n;
        const held = data?.sure ? size(t, z - data.a) : '';
        const c = num(pd.get('N'));
        const f = pd.v.has('Filter') ? ` (/Filter ${clip(pd.get('Filter')!)})` : '';
        B.step(pk, z - pk, t(
          `Object ${id} has no “N G obj” header of its own in the file, so the reader looks for it inside an object stream (/Type /ObjStm). ${packs.length > 1 ? `This parser finds ${total(packs.length)} of them, the first` : 'This parser finds one,'} at ${hx(pk)}: object ${ph[0]}${c >= 0 ? `, /N ${c} objects` : ''}${held && `${c >= 0 ? ' in' : ','} ${held} of data`}${f}. This tool does not unpack it, so the tour ends here.`,
          `${id} numaralı nesnenin dosyada kendine ait bir “N G obj” başlığı yok; okuyucu onu bir nesne akışının (/Type /ObjStm) içinde arar. Bu ayrıştırıcı ${packs.length > 1 ? `${total(packs.length)} tane buluyor, ilki` : 'bir tane buluyor,'} ${hx(pk)} konumunda: ${ph[0]} numaralı nesne${held && `, ${held} veri`}${f}${c >= 0 ? `, içinde /N ${c} nesne` : ''}. Bu araç onu açmaz, tur burada biter.`,
        ));
      } else B.step(...from, t(
        `This points to object ${id}, but ${objs.has(id) ? 'none of the sections read lists it' : 'this parser finds no “N G obj” header with that number'}. A reference to a missing object counts as null, so the walk ends here.`,
        `Bu, ${id} numaralı nesneyi gösterir, ama ${objs.has(id) ? 'okunan bölümlerin hiçbirinde onun kaydı yok' : 'bu ayrıştırıcı o numarayla bir “N G obj” başlığı bulamıyor'}. Olmayan nesneye başvuru null sayılır, okuma burada biter.`,
      ));
      return null;
    }
    let via: string;
    if (h.k === 'entry') {
      if (root) {
        const [first, , eo, w] = h.sub as Section['subs'][0];
        B.step(h.e, w, t(
          `Look up object ${id}, the /Root. ${h.sec ? `The sections read before do not list it; the one at ${hx(secs[h.sec]!.o)} does. ` : ''}Its entry is at ${hx(eo)} + ${w} × (${id} − ${first}) = ${hx(h.e)} and reads “${r.str(h.e, 18)}”: in use (n), offset ${h.off} (${hx(h.off)}).`,
          `/Root olan ${id} numaralı nesneyi ara. ${h.sec ? `Önce okunan bölümlerde yok, ${hx(secs[h.sec]!.o)} konumundaki bölümde var. ` : ''}Kaydı ${hx(eo)} + ${w} × (${id} − ${first}) = ${hx(h.e)} konumunda ve “${r.str(h.e, 18)}” yazıyor: kullanımda (n), ofset ${h.off} (${hx(h.off)}).`,
        ));
        via = t(`Jump to object ${id} at ${hx(o)}.`, `${hx(o)} konumundaki ${id} numaralı nesneye atla.`);
      } else via = t(`The entry of object ${id}, at ${hx(h.e)}, gives offset ${hx(h.off)}: jump there.`, `${id} numaralı nesnenin ${hx(h.e)} konumundaki kaydı ${hx(h.off)} ofsetini verir: oraya atla.`);
    } else if (rebuilt) via = t(`The scan found object ${id} at ${hx(o)}: jump there.`, `Tarama ${id} numaralı nesneyi ${hx(o)} konumunda buldu: oraya atla.`);
    else if (h.k === 'packed') via = t(
      `The entry of object ${id} is in the packed data of the xref stream at ${hx(secs[h.sec]!.o)}. This tool scans the file instead and finds the last “N G obj” header with that number at ${hx(o)}.`,
      `${id} numaralı nesnenin kaydı ${hx(secs[h.sec]!.o)} konumundaki xref akışının paketlenmiş verisinde. Bu araç onun yerine dosyayı tarar ve o numaralı son “N G obj” başlığını ${hx(o)} konumunda bulur.`,
    );
    else via = t(
      `${h.k === 'wrong' ? `The entry of object ${id}, at ${hx(h.e)}, does not lead to it` : `No section read lists object ${id}`}, so the reader has to scan for its “N G obj” header; the last one is at ${hx(o)}.`,
      `${h.k === 'wrong' ? `${id} numaralı nesnenin ${hx(h.e)} konumundaki kaydı ona götürmüyor` : `Okunan hiçbir bölümde ${id} numaralı nesne yok`}; okuyucu onun “N G obj” başlığını tarayarak aramak zorunda, sonuncusu ${hx(o)} konumunda.`,
    );
    const s = ws(objHead(o)![2]);
    const d = dict(s);
    if (h.k === 'packed' && d && !payload(d) && packs.some((x) => x > o)) via += t(' An object stream further on may hold a newer copy.', ' Daha ilerideki bir nesne akışında daha yeni bir kopyası olabilir.');
    return { id, o, s, d, n: (d ? d.o + d.n : s) - o, via };
  };

  /** References of an array, or of the array an indirect value names; `all` is false when only the first could be told for sure. */
  const refs = (d: Dict, key: string) => {
    let [o, len] = d.v.get(key)!;
    const id = ref(d.get(key));
    if (id >= 0) {
      const x = place(id);
      const s = x === undefined ? -1 : ws(objHead(x)![2]);
      if (b[s] !== 91) return { ids: key === 'Kids' ? [] : [[id, o, len]], all: true };
      const z = b.subarray(s, s + MAX_DICT_SCAN).indexOf(93);
      [o, len] = [s, z < 0 ? MAX_DICT_SCAN : z + 1];
    }
    const s = r.str(o, Math.min(len, MAX_DICT_SCAN));
    const all = /^\[\s*\]$/.test(s.replace(/\d{1,10}\s+\d{1,5}\s+R/g, ''));
    const ids = [...s.matchAll(/(\d{1,10})\s+\d{1,5}\s+R/g)].map((m) => [Number(m[1]), o + m.index, m[0].length]);
    return { ids: all ? ids : /^\[\s*\d{1,10}\s+\d{1,5}\s+R/.test(s) ? ids.slice(0, 1) : [], all };
  };

  const walk = () => {
    const hz = lineEnd(5);
    const ver = /^\d\.\d+/.exec(r.str(5, Math.min(hz - 5, 16)))?.[0];
    B.step(0, hz, t(
      `Check %PDF- at offset 0: this is a PDF file. ${ver ? `The version after it is ${ver}; the catalog’s /Version can raise it.` : 'No readable version follows it.'}`,
      `0. ofsetteki %PDF- imzasını denetle: bu bir PDF dosyası. ${ver ? `Ardındaki sürüm ${ver}; katalogdaki /Version onu yükseltebilir.` : 'Ardında okunabilir bir sürüm yok.'}`,
    ));
    const lh = first >= 0 && first < 1024 ? objHead(first) : null;
    const ld = lh && dict(ws(lh[2]));
    if (ld?.v.has('Linearized')) {
      const L = num(ld.get('L'));
      B.step(first, ld.o + ld.n - first, L === n ? t(
        `Object ${lh![0]}, the first in the file, has /Linearized, and its /L ${L} matches the file size: a viewer that downloads the file can show the first page from the front. A reader with the whole file can still start from the end, as here.`,
        `Dosyanın ilk nesnesi olan ${lh![0]} numaralı nesnede /Linearized var ve /L ${L} değeri dosya boyutuyla aynı: dosyayı indiren bir görüntüleyici ilk sayfayı baştan gösterebilir. Dosyanın tamamına sahip okuyucu yine de buradaki gibi sondan başlayabilir.`,
      ) : t(
        `Object ${lh![0]}, the first in the file, has /Linearized, but ${L < 0 ? 'no readable /L' : `its /L ${L} is not the file size ${n}`}: the fast first-page layout no longer holds, so read the file as an ordinary PDF.`,
        `Dosyanın ilk nesnesi olan ${lh![0]} numaralı nesnede /Linearized var, ama ${L < 0 ? 'okunabilir bir /L yok' : `/L ${L} değeri dosya boyutu ${n} ile uyuşmuyor`}: hızlı ilk sayfa düzeni artık geçerli değil, dosyayı sıradan bir PDF gibi oku.`,
      ));
    }

    const last = (word: string) => {
      let i = b.lastIndexOf(word.charCodeAt(0));
      while (i > 0 && !at(b, i, word)) i = b.lastIndexOf(word.charCodeAt(0), i - 1);
      return at(b, i, word) ? i : -1;
    };
    const e = last('%%EOF');
    const sx = last('startxref');
    const tail = n - ws(e + 5);
    if (e < 0) B.step(Math.max(0, n - 16), 16, t('Go to the end and search backwards for %%EOF. There is none: the file is cut short or was never finished.', 'Sona git ve geriye doğru %%EOF ara. Hiç yok: dosya kesik ya da hiç tamamlanmamış.'));
    else B.step(e, 5, t(
      `Go to the end and search backwards for %%EOF: the last one is at ${hx(e)}, ${size(t, n - e)} before the end. ${e < sx ? `A later startxref at ${hx(sx)} has none after it, so the last save was cut short or never finished.` : 'A PDF is read from its end, because the way to its object table is written there.'}${e > sx && tail ? ` The ${size(t, tail)} after it ${tail === 1 ? 'belongs' : 'belong'} to no finished save.` : ''}`,
      `Sona git ve geriye doğru %%EOF ara: sonuncusu ${hx(e)} konumunda, sondan ${size(t, n - e)} önce. ${e < sx ? `${hx(sx)} konumundaki daha sonraki startxref’in ardında %%EOF yok, yani dosyanın son kaydı kesik ya da tamamlanmamış.` : 'PDF sondan okunur, çünkü nesne tablosuna giden yol orada yazılıdır.'}${e > sx && tail ? ` Ardından gelen ${size(t, tail)}, tamamlanmış hiçbir kayda ait değil.` : ''}`,
    ));

    let why = '';
    const at0 = sx < 0 ? null : int(ws(sx + 9));
    const v = at0 && !isDigit(b[at0[1]]) ? at0 : null;
    if (sx < 0) why = t('There is no startxref, so nothing says where the object table is.', 'startxref yok, yani nesne tablosunun yerini söyleyen bir şey yok.');
    else if (!v) why = t(`No usable offset follows the last startxref, at ${hx(sx)}.`, `${hx(sx)} konumundaki son startxref’in ardında kullanılabilir bir ofset yok.`);
    else {
      B.step(sx, v[1] - sx, t(
        `Search backwards for startxref as well: the last one is at ${hx(sx)}. The number after it, ${v[0]} (${hx(v[0])}), is the file offset of the cross-reference section to read first.`,
        `Geriye doğru startxref de ara: sonuncusu ${hx(sx)} konumunda. Ardındaki sayı, ${v[0]} (${hx(v[0])}), ilk okunacak çapraz başvuru bölümünün dosya ofsetidir.`,
      ));
      const todo: { off: number; key: '' | 'Prev' | 'XRefStm'; from: Span }[] = [{ off: v[0], key: '', from: [sx, 9] }];
      const seen = new Set<number>();
      let stop: Parameters<typeof B.step> | undefined;
      for (let q; secs.length < MAX_SECTIONS && (q = todo.shift()); ) {
        const { off, key, from } = q;
        const s = section(off);
        const x = hx(off);
        if (!key && !s?.d) {
          why = off >= n ? t(`Offset ${x} is past the end of the file.`, `${x} ofseti dosyanın sonundan ötede.`)
            : s ? t(`Counting ${s.subs.at(-1)?.[3] ?? 20} bytes for each entry of the table at ${hx(s.o)}, no complete trailer follows it.`, `${hx(s.o)} konumundaki tabloda her kayıt ${s.subs.at(-1)?.[3] ?? 20} byte sayıldığında ardından tam bir trailer gelmiyor.`)
            : t(`At ${x} there is neither an xref table nor a complete xref stream.`, `${x} konumunda ne xref tablosu ne de tam bir xref akışı var.`);
          break;
        }
        if (!s || seen.has(s.o)) {
          lost = true;
          const say = s ? t(
            `/${key} ${off} leads back to a section already read: the chain is a loop, so stop following it.`,
            `/${key} ${off} zaten okunmuş bir bölüme geri götürür: zincir bir döngü, onu izlemeyi bırak.`,
          ) : t(
            `/${key} points to ${x}, where there is neither an xref table nor a complete xref stream. The objects listed only there can be found just by scanning the file.`,
            `/${key}, ${x} konumunu gösterir, ama orada ne xref tablosu ne de tam bir xref akışı var. Yalnızca orada listelenen nesneler ancak dosya taranarak bulunabilir.`,
          );
          if (key === 'Prev') stop = [...from, say];
          else if (secs.length <= TOUR_SECTIONS) B.step(...from, say);
          continue;
        }
        seen.add(s.o);
        secs.push(s);
        const hidden = secs.length > TOUR_SECTIONS;
        const d = s.d;
        const prev = num(d?.get('Prev'));
        if (!d || (d.v.has('Prev') && prev < 0)) lost = true;
        const xs = num(d?.get('XRefStm'));
        if (key !== 'XRefStm') {
          if (s.stream === undefined && xs >= 0) todo.push({ off: xs, key: 'XRefStm', from: d!.v.get('XRefStm')! });
          if (prev >= 0) todo.push({ off: prev, key: 'Prev', from: d!.v.get('Prev')! });
        }
        if (hidden) continue;
        const go = key ? t(`Follow /${key} to ${hx(s.o)}`, `/${key} değerini izleyip ${hx(s.o)} konumuna git`) : t(`Jump to ${hx(s.o)}`, `${hx(s.o)} konumuna atla`);
        const old = key === 'Prev' && !ld?.v.has('Linearized') ? t(', usually from an earlier save of the file', ', genellikle dosyanın daha önceki bir kaydından') : '';
        if (s.stream !== undefined) {
          const w = /^\[\s*(\d{1,2})\s+(\d{1,2})\s+(\d{1,2})\s*\]$/.exec(d!.get('W') ?? '')?.slice(1).map(Number);
          const data = payload(d!);
          const held = data?.sure ? size(t, data.z - data.a) : '';
          const f = d!.v.has('Filter') ? clip(d!.get('Filter')!) : '';
          const wid = w ? `${w.join(' + ')} = ${size(t, w[0]! + w[1]! + w[2]!)}` : '';
          B.step(s.o, (data?.z ?? s.z) - s.o, t(
            `${go}: object ${s.stream} is a cross-reference stream (/Type /XRef)${old}. It keeps the table as binary stream data${held && `, ${held}`}${f ? `, encoded with /Filter ${f}` : ''}${wid ? `; each decoded entry is ${wid} (type and two values)` : ''}. This tool does not decode it, so the offsets inside are not shown.`,
            `${go}: ${s.stream} numaralı nesne bir çapraz başvuru akışı (/Type /XRef)${old}. Tabloyu ikili akış verisi olarak tutar${held && `: ${held}`}${f ? `, /Filter ${f} ile kodlanmış` : ''}${wid ? `; çözülen her kayıt ${wid} (tür ve iki değer)` : ''}. Bu araç onu çözmez, içindeki ofsetler bu yüzden gösterilmez.`,
          ));
        } else {
          const sub = [...s.subs].reverse().find((y) => y[1] > 0);
          const names = s.subs.slice(0, 4).map((y) => `“${y[0]} ${y[1]}”`).join(', ') + (s.subs.length > 4 ? '…' : '');
          B.step(s.o, s.z - s.o, t(
            `${go}: the word xref starts a cross-reference table${old}. ${!sub ? 'It lists no objects.' : `${s.subs.length > 1 ? `It has ${total(s.subs.length)} subsections (${names}). ` : ''}“${sub[0]} ${sub[1]}” announces ${sub[1] === 1 ? '1 entry, for' : `${total(sub[1])} entries, from`} object ${sub[0]}${sub[1] === 1 ? '' : ' on'}. An entry is ${sub[3]} bytes, so that of object N is at ${hx(sub[2])} + ${sub[3]} × (N − ${sub[0]}).`}`,
            `${go}: xref sözcüğü bir çapraz başvuru tablosunu başlatır${old}. ${!sub ? 'Hiç nesne listelemez.' : `${s.subs.length > 1 ? `${total(s.subs.length)} alt bölümü var (${names}). ` : ''}“${sub[0]} ${sub[1]}”, ${sub[0]} numaralı nesne${sub[1] === 1 ? ' için 1' : `den başlayarak ${total(sub[1])}`} kayıt bildirir. Bir kayıt ${sub[3]} byte’tır; N numaralı nesnenin kaydı ${hx(sub[2])} + ${sub[3]} × (N − ${sub[0]}) konumundadır.`}`,
          ));
        }
        if (!d) {
          B.step(s.o, s.z - s.o, t(`Counting ${s.subs.at(-1)?.[3] ?? 20} bytes for each entry, no complete trailer follows this table, so the chain of sections breaks here.`, `Her kayıt ${s.subs.at(-1)?.[3] ?? 20} byte sayıldığında bu tablonun ardından tam bir trailer gelmiyor, bölüm zinciri burada kopar.`));
          continue;
        }
        if (key === 'XRefStm') continue;
        const ks = keys(d, ['Size', 'Root', 'Encrypt', 'XRefStm', 'Prev']);
        B.step(d.o, d.n, t(
          `${s.stream === undefined ? 'Read the trailer after the table' : 'Its dictionary also does the trailer’s job'}: ${ks || 'it has none of the keys that lead on'}.${!key && d.v.has('Root') ? ' /Root names the document catalog.' : ''}${!key && d.v.has('Encrypt') ? ' /Encrypt means the file is encrypted.' : ''}${prev >= 0 ? ` /Prev gives ${hx(prev)} as the place of the previous section; where both list an object, the entry read first, here, wins.` : d.v.has('Prev') ? ' Its /Prev is not a plain number, so the chain cannot go on.' : key ? ' There is no /Prev: the chain of sections ends here.' : ' There is no /Prev, so no older section follows.'}`,
          `${s.stream === undefined ? 'Tablonun ardındaki trailer’i oku' : 'Sözlüğü trailer’in işini de görür'}: ${ks || 'devamına götüren anahtarların hiçbiri yok'}.${!key && d.v.has('Root') ? ' /Root belge kataloğunu gösterir.' : ''}${!key && d.v.has('Encrypt') ? ' /Encrypt dosyanın şifreli olduğunu söyler.' : ''}${prev >= 0 ? ` /Prev, önceki bölümün yerini ${hx(prev)} olarak verir; bir nesne ikisinde de varsa önce okunan, yani buradaki kayıt geçerlidir.` : d.v.has('Prev') ? ' /Prev düz bir sayı değil, zincir sürdürülemez.' : key ? ' /Prev yok: bölüm zinciri burada biter.' : ' /Prev yok, yani ardından gelen daha eski bir bölüm yok.'}`,
        ));
      }
      if (todo.length) lost = true;
      const more = secs.length - TOUR_SECTIONS;
      if (more > 0) {
        const s = secs.at(-1)!;
        B.step(s.o, s.z - s.o, t(
          `The chain goes on the same way through ${more === 1 ? '1 more section' : `${more} more sections`}; the last one read is at ${hx(s.o)}.${todo.length ? ' This tool stops following it there.' : ''}`,
          `Zincir aynı biçimde ${more} bölüm daha sürer; okunan sonuncusu ${hx(s.o)} konumunda.${todo.length ? ' Bu araç onu orada izlemeyi bırakır.' : ''}`,
        ));
      }
      if (stop) B.step(...stop);
    }

    let top = secs[0]?.d ?? null;
    let root = ref(top?.get('Root'));
    if (!why && root < 0) why = t('The trailer has no usable /Root.', 'Trailer’de kullanılabilir bir /Root yok.');
    if (why) {
      rebuilt = true;
      top = trail < 0 ? null : dict(trail);
      root = ref(top?.get('Root'));
      const k = objs.size;
      const end = !k ? t('This parser finds none, so there is nothing more to read.', 'Bu ayrıştırıcı hiç bulamıyor, okunacak başka bir şey yok.')
        : t(`This parser finds ${k === 1 ? '1 object number' : `${total(k)} object numbers`}; the last definition of each counts.`, `Bu ayrıştırıcı ${total(k)} nesne numarası buluyor; her birinin son tanımı geçerlidir.`)
          + (root >= 0 ? '' : cat >= 0 ? t(` No trailer gives a /Root, so take object ${cat}, which says /Type /Catalog. Without a trailer nothing tells whether the file is encrypted; read on as if it is not.`, ` /Root veren bir trailer yok; /Type /Catalog yazan ${cat} numaralı nesneyi al. Trailer olmadan dosyanın şifreli olup olmadığı bilinemez; şifresizmiş gibi oku.`)
          : t(' Neither a trailer with /Root nor a /Type /Catalog turns up, so the walk ends here.', ' Ne /Root içeren bir trailer ne de bir /Type /Catalog çıkıyor; okuma burada biter.'));
      B.step(0, n, why + t(' A reader that repairs files then scans from the start for “N G obj” and builds the table itself. ', ' Onarım yapan okuyucu bu durumda dosyayı baştan “N G obj” arayarak tarar ve tabloyu kendisi kurar. ') + end);
      if (root >= 0) B.step(top!.o, top!.n, t(`The scan also finds a trailer dictionary at ${hx(top!.o)}: ${keys(top!, ['Size', 'Root', 'Encrypt'])}.`, `Tarama ${hx(top!.o)} konumunda bir trailer sözlüğü de bulur: ${keys(top!, ['Size', 'Root', 'Encrypt'])}.`));
      else root = cat;
      if (root < 0) return;
    }

    let locked = false;
    const ev = top?.v.get('Encrypt');
    if (ev) {
      const id = ref(top!.get('Encrypt'));
      const x = id < 0 ? null : open(id, ev);
      if (id >= 0 && !x) return;
      const d = x ? x.d : dict(ev[0]);
      const o = x ? x.o : ev[0];
      if (!d) return B.step(o, x ? x.n : ev[1], (x ? x.via + ' ' : '') + t('The /Encrypt dictionary cannot be read to its end, so strings and streams cannot be decrypted and the walk ends here.', '/Encrypt sözlüğü sonuna kadar okunamıyor; dizeler ve akışlar çözülemez, okuma burada biter.'));
      const on = (k: string) => !(num(d.get('V')) >= 4 && (d.get(k) ?? '/Identity') === '/Identity');
      locked = on('StmF');
      const what = [on('StrF') && t('strings', 'dizeler'), locked && t('streams', 'akışlar')].filter(Boolean).join(t(' and ', ' ve '));
      const pass = d.get('Filter') === '/Standard';
      B.step(o, d.o + d.n - o, (x ? x.via + ' ' : '') + t(
        `The /Encrypt dictionary (${keys(d, ['Filter', 'V', 'R'])}) says how to get the key${pass ? ' from a password, which may be empty' : ''}. ${what ? `Without the key the ${what} cannot be read; dictionaries, numbers and references outside them can.` : 'Its crypt filters leave ordinary strings and streams unencrypted.'}`,
        `/Encrypt sözlüğü (${keys(d, ['Filter', 'V', 'R'])}) anahtarın ${pass ? 'boş da olabilen bir paroladan ' : ''}nasıl elde edileceğini söyler. ${what ? `Anahtar olmadan ${what} okunamaz; bunların dışındaki sözlükler, sayılar ve başvurular okunur.` : 'Şifre filtreleri sıradan dizeleri ve akışları şifresiz bırakır.'}`,
      ));
    }

    const c = open(root, top?.v.get('Root') ?? [0, 5], true);
    if (!c) return;
    const broken = t(' It has no dictionary that can be read to its end, so the walk ends here.', ' Sonuna kadar okunabilen bir sözlüğü yok, okuma burada biter.');
    let id = ref(c.d?.get('Pages'));
    B.step(c.o, c.n, c.via + (!c.d ? broken : id >= 0 ? t(` Read it as the document catalog: /Pages ${clip(c.d.get('Pages')!)} is the root of the page tree.`, ` Onu belge kataloğu olarak oku: /Pages ${clip(c.d.get('Pages')!)} sayfa ağacının köküdür.`)
      : t(' It has no usable /Pages reference, so no page can be reached and the walk ends here.', ' Kullanılabilir bir /Pages başvurusu yok; hiçbir sayfaya ulaşılamaz, okuma burada biter.')));
    if (id < 0) return;
    let from: Span = c.d!.v.get('Pages')!;
    const seen = new Set([root]);
    for (let level = 0; ; level++) {
      if (seen.has(id) || level >= MAX_LEVELS) return B.step(...from, seen.has(id)
        ? t(`This leads back to object ${id}, which was already read: the page tree is a loop, so the walk ends here.`, `Bu, zaten okunmuş olan ${id} numaralı nesneye geri götürür: sayfa ağacı bir döngü, okuma burada biter.`)
        : t(`After ${level} levels there is still no page, so this tool stops here.`, `${level} düzeyden sonra hâlâ sayfa yok, bu araç burada durur.`));
      seen.add(id);
      const x = open(id, from);
      if (!x) return;
      const d = x.d;
      if (!d) return B.step(x.o, x.n, x.via + broken);
      if (d.v.has('Kids')) {
        const kid = refs(d, 'Kids').ids[0];
        const pages = num(d.get('Count'));
        if (level < TOUR_LEVELS || !kid) B.step(x.o, x.n, x.via + t(
          ` It is a page tree node${pages >= 0 ? `; /Count says ${pages === 1 ? '1 page is' : `${total(pages)} pages are`} below it` : ''}. ${kid ? `The first entry of /Kids is object ${kid[0]}.` : 'Its /Kids gives no reference this tool can follow, so the walk ends here.'}`,
          ` Bu bir sayfa ağacı düğümü${pages >= 0 ? `; /Count altında ${total(pages)} sayfa olduğunu söyler` : ''}. ${kid ? `/Kids dizisinin ilk öğesi ${kid[0]} numaralı nesne.` : '/Kids bu aracın izleyebileceği bir başvuru vermiyor, okuma burada biter.'}`,
        ));
        else if (level === TOUR_LEVELS) B.step(x.o, x.n, x.via + t(' The tree goes deeper: keep taking the first entry of /Kids until a /Type /Page turns up.', ' Ağaç daha derine iner: /Type /Page çıkana kadar hep /Kids dizisinin ilk öğesini izle.'));
        if (!kid) return;
        id = kid[0]!;
        from = [kid[1]!, kid[2]!];
        continue;
      }
      if (d.get('Type') !== '/Page') return B.step(x.o, x.n, x.via + t(' It has neither /Kids nor /Type /Page, so this tool cannot tell it is a page and the walk ends here.', ' Ne /Kids ne de /Type /Page var; bu araç onun sayfa olduğunu söyleyemez, okuma burada biter.'));
      const { ids, all } = (d.get('Contents') ?? 'null') !== 'null' ? refs(d, 'Contents') : { ids: [], all: true };
      const box = keys(d, ['MediaBox']);
      B.step(x.o, x.n, x.via + t(
        ` It is the first page (/Type /Page)${box && `, ${box}`}. ${!ids.length ? (all ? 'It has no content streams, so the page itself draws nothing and the walk ends here.' : 'Its /Contents cannot be read as references, so the walk ends here.') : !all ? `What it draws starts in object ${ids[0]![0]}, the first in /Contents.` : ids.length === 1 ? `What it draws is in /Contents, object ${ids[0]![0]}.` : `What it draws is split over the ${total(ids.length)} streams of /Contents, read in order as one; the first is object ${ids[0]![0]}.`}`,
        ` Bu ilk sayfa (/Type /Page)${box && `, ${box}`}. ${!ids.length ? (all ? 'İçerik akışı yok; sayfanın kendisi bir şey çizmez, okuma burada biter.' : '/Contents başvuru olarak okunamıyor, okuma burada biter.') : !all ? `Çizdikleri, /Contents içindeki ilk nesne olan ${ids[0]![0]} numaralı nesnede başlar.` : ids.length === 1 ? `Çizdikleri /Contents’te, ${ids[0]![0]} numaralı nesnede.` : `Çizdikleri /Contents’teki ${total(ids.length)} akışa bölünmüştür ve sırayla tek akış gibi okunur; ilki ${ids[0]![0]} numaralı nesne.`}`,
      ));
      for (const [i, [sid, o, len]] of ids.entries()) {
        if (i === TOUR_STREAMS) {
          const z = ids.at(-1)!;
          const rest = ids.length - i;
          B.step(o!, z[1]! + z[2]! - o!, t(`The other ${rest === 1 ? 'stream is' : `${total(rest)} streams are`} read the same way. That completes the content streams of the page.`, `Kalan ${total(rest)} akış da aynı biçimde okunur. Böylece sayfanın içerik akışları tamamlanır.`));
          return;
        }
        const y = open(sid!, [o!, len!]);
        if (!y) return;
        const data = y.d && payload(y.d);
        if (!data) return B.step(y.o, y.n, y.via + t(' It is not a complete stream object, so there is nothing to draw and the walk ends here.', ' Tam bir akış nesnesi değil; çizilecek bir şey yok, okuma burada biter.'));
        const { a, z, sure, cut } = data;
        const f = y.d!.v.has('Filter') ? clip(y.d!.get('Filter')!) : '';
        const lock = locked && !/\/Crypt\b/.test(f);
        const held = size(t, z - a);
        B.step(z > a ? a : y.o, z > a ? z - a : y.n, y.via + t(
          ` ${sure || cut ? `Its stream holds ${held}${z > a ? '' : ', so it draws nothing'}.` : `Its /Length cannot be confirmed, so this tool takes the ${held} up to endstream.`}${z > a ? ` ${lock ? 'Decrypt it with the key' : ''}${f ? `${lock ? ', undo' : 'Undo'} /Filter ${f}` : ''}${lock || f ? ' and run' : 'It is stored as it is: run'} the drawing operators inside.` : ''}${cut ? ' No endstream follows, so the stream is cut short.' : all && i === ids.length - 1 ? ' That was the last content stream of the page.' : ''}`,
          ` ${sure || cut ? `Akışında ${held} veri var${z > a ? '' : ', yani bir şey çizmez'}.` : `/Length değeri doğrulanamıyor; bu araç endstream’e kadar olan ${held} veriyi alır.`}${z > a ? ` ${lock ? 'Anahtarla şifresini çöz, ' : ''}${f ? `/Filter ${f} kodlamasını ${lock ? 'geri al' : 'çöz'} ve ` : lock ? '' : 'Olduğu gibi saklanmış: '}içindeki çizim komutlarını çalıştır.` : ''}${cut ? ' Ardından endstream gelmiyor, yani akış kesik.' : all && i === ids.length - 1 ? ' Bu, sayfanın son içerik akışıydı.' : ''}`,
        ));
      }
      return;
    }
  };
  if (at(b, 0, '%PDF-')) walk();
}
