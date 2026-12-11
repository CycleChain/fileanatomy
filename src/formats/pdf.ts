import { at, by, reader } from '../core/bytes';
import type { Builder } from '../core/model';

const MAX_ITEMS = 2_000_000;
const MAX_SUBSECTIONS = 10_000;
// xref entries shown one by one in the whole file; each costs an object-header check.
const MAX_XREF_SHOWN = 50_000;
// Whitespace scanned between the tokens of "N G obj"; keeps xref and startxref checks O(1) each.
const MAX_HEAD_WS = 256;
const MAX_DICT_SCAN = 1 << 16;
const SNIFF = 2048;

const WS = new Uint8Array(256);
for (const c of [0, 9, 10, 12, 13, 32]) WS[c] = 1;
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

  const pointsTo = (off: number) => off < n && (at(b, off, 'xref') || objHead(off) !== null);
  const ok = (good: boolean) => (good ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR'));

  let p = 0;
  let xrefBudget = MAX_XREF_SHOWN;
  // end of the last object, xref, trailer or startxref, and of the last %%EOF: every revision ends with %%EOF
  let body = 0;
  let eof = -1;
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
        const m = Math.min(cnt[0], Math.floor((n - p) / 20));
        // shortcut: entries past MAX_XREF_SHOWN in the file are one field, raise it if the viewer pages fields lazily
        const shown = Math.min(m, xrefBudget);
        xrefBudget -= shown;
        for (let i = 0; i < shown; i++, p += 20) {
          const off = Number(r.str(p, 10));
          const g = Number(r.str(p + 11, 5));
          const used = b[p + 17] === 110;
          const num = first + i;
          let v = t(`object ${num} · `, `nesne ${num} · `);
          if (used) {
            const h = objHead(off);
            v += t(`offset ${off} · gen ${g} · in use`, `ofset ${off} · nesil ${g} · kullanımda`) + ok(off < n && h !== null && h[0] === num && h[1] === g);
          } else v += t(`free · next free ${off} · gen ${g}`, `boş · sonraki boş ${off} · nesil ${g}`);
          B.add(p, 20, 'len', t(`Entry ${num}`, `Kayıt ${num}`), v, t('20 bytes: 10-digit offset, 5-digit generation, n (in use) or f (free), end-of-line.', '20 byte: 10 haneli ofset, 5 haneli nesil, n (kullanımda) ya da f (boş), satır sonu.'));
        }
        if (m > shown) {
          B.add(p, (m - shown) * 20, 'len', t('More entries', 'Diğer kayıtlar'), t(`${m - shown} entries`, `${m - shown} kayıt`));
          p += (m - shown) * 20;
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
        B.add(ns, p - ns, 'len', t('xref offset', 'xref ofseti'), v[0] + ok(pointsTo(v[0])), t('Byte offset of the last xref table or xref stream object.', 'Son xref tablosunun ya da xref akış nesnesinin byte ofseti.'));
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
}
