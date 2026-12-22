import { H2, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { seq, size } from '../core/model';
import type { Spec } from '../core/model';

/** Table entries and hash slots mapped one by one; the rest of a longer table is one field. */
const MAX_ROWS = 20_000;
const HDR = 28;

/** Byte order from the magic: true for little-endian, undefined when it is not an MO file. */
const order = (b: Uint8Array) => (b.length < 4 ? undefined : b[0] === 0xde && b[1] === 0x12 && b[2] === 0x04 && b[3] === 0x95 ? true : b[0] === 0x95 && b[1] === 0x04 && b[2] === 0x12 && b[3] === 0xde ? false : undefined);

/** The magic in either byte order, major revision 0 or 1, and both tables after the 28-byte header. */
export function moMatch(b: Uint8Array) {
  const le = order(b);
  if (le === undefined || b.length < HDR) return false;
  const r = reader(b, le);
  return r.u32(4) >>> 16 <= 1 && r.u32(12) >= HDR && r.u32(16) >= HDR;
}

/** hashpjw, the string hash GNU gettext uses to place a msgid in the hash table (hash-string.c). */
const hashpjw = (s: Uint8Array) => {
  let h = 0;
  for (const c of s) {
    h = ((h << 4) + c) >>> 0;
    const g = h & 0xf0000000;
    if (g) h = (h ^ (g >>> 24) ^ g) >>> 0;
  }
  return h;
};
const PROBES = 1000;

/** The read-order tour: the header, then the lookups GNU gettext makes, the empty msgid (the PO header) first, then one real msgid. */
function walk(b: Uint8Array, B: Builder, dec: (o: number, n: number) => string) {
  const { t } = B;
  const len = b.length;
  const le = order(b);
  const hex = Array.from(b.subarray(0, 4), (x) => H2[x]).join(' ');
  if (len < 4) return B.step(0, len, t(`The file is only ${size(t, len)} long: the 4-byte magic does not fit, so there is nothing to read.`, `Dosya yalnızca ${size(t, len)}: 4 byte’lık sihirli sayı sığmıyor, okunacak bir şey yok.`));
  if (le === undefined) return B.step(0, 4, t(`The first 4 bytes, ${hex}, are not 0x950412DE in either byte order: this is not an MO file, so a reader stops here.`, `İlk 4 byte, ${hex}, iki byte sırasında da 0x950412DE değil: bu bir MO dosyası değil, okuyucu burada durur.`));
  const end = le ? 'little-endian' : 'big-endian';
  B.step(0, 4, t(`Read the first 4 bytes: ${hex}, the magic 0x950412DE stored ${end}. Every number after it is read in the same byte order.`, `İlk 4 byte’ı oku: ${hex}, ${end} saklanmış 0x950412DE sihirli sayısı. Sonraki her sayı aynı byte sırasıyla okunur.`));
  if (len < HDR) return B.step(4, len - 4, t(`The 28-byte header is cut: the file ends at ${hx(len)}, so a reader cannot get all of its fields.`, `28 byte’lık başlık kesik: dosya ${hx(len)} konumunda bitiyor; okuyucu alanlarının hepsini alamaz.`));
  const r = reader(b, le);
  /** strcmp of `k` (no NUL inside) with the string at `o` in the file; the end of the file counts as its NUL. */
  const cmp = (k: Uint8Array, o: number) => {
    for (let i = 0; ; i++) {
      const x = k[i] ?? 0;
      const y = b[o + i] ?? 0;
      if (x !== y || !x) return x - y;
    }
  };
  const [rev, n, orig, trans, hsize, hoff] = [4, 8, 12, 16, 20, 24].map((o) => r.u32(o)) as [number, number, number, number, number, number];
  const [M, m] = [rev >>> 16, rev & 0xffff];
  if (M > 1) return B.step(4, 4, t(`Revision ${M}.${m}: only major revisions 0 and 1 exist, so GNU gettext rejects the file.`, `Revizyon ${M}.${m}: yalnızca 0 ve 1 ana revizyonları var; GNU gettext dosyayı reddeder.`));
  B.step(4, 4, t(`Revision ${M}.${m}: major revision ${M} is readable`, `Revizyon ${M}.${m}: ana revizyon ${M} okunabilir`) + (m
    ? t(`; minor ${m} is not 0, so the fields of system-dependent strings follow the header at 0x1C. This walk does not follow them.`, `; alt revizyon ${m} 0 değil, yani başlıktan sonra 0x1C konumunda sisteme bağlı dizelerin alanları gelir. Bu okuma onları izlemez.`)
    : t('; minor 0, so there are no system-dependent strings.', '; alt revizyon 0, yani sisteme bağlı dize yok.')));
  if (!n) return B.step(8, 4, t('The string count is 0: the catalog is empty, with no PO header and nothing to look up.', 'Dize sayısı 0: katalog boş; ne PO başlığı ne de aranacak bir şey var.'));
  B.step(8, 4, t(`The string count is ${n}: ${n} msgid and msgstr pairs, the PO header included.`, `Dize sayısı ${n}: PO başlığı dahil ${n} msgid ve msgstr çifti.`));
  const cut = ([[orig, t('original table', 'Özgün tablo')], [trans, t('translation table', 'Çeviri tablosu')]] as const).find(([o]) => o + n * 8 > len);
  B.step(12, 8, t(`The original table starts at ${hx(orig)}, the translation table at ${hx(trans)}; each is ${n} × 8 = ${size(t, n * 8)} of (length, offset) pairs.`, `Özgün tablo ${hx(orig)}, çeviri tablosu ${hx(trans)} konumunda başlar; her biri ${n} × 8 = ${(n * 8).toLocaleString('tr')} byte’lık (uzunluk, ofset) çiftleridir.`)
    + (cut ? t(` The ${cut[1]} would end at ${hx(cut[0] + n * 8)}, past the end of the file at ${hx(len)}, so its entries cannot all be read.`, ` ${cut[1]} ${hx(cut[0] + n * 8)} konumunda bitmeliydi; bu, ${hx(len)} konumundaki dosya sonunu aşıyor, girdilerinin hepsi okunamaz.`) : ''));
  if (cut) return;

  const useHash = hsize > 2 && hoff + hsize * 4 <= len;
  B.step(20, 8, useHash
    ? t(`The hash table holds ${hsize} slots of 4 bytes at ${hx(hoff)}: a reader hashes a msgid to a slot instead of searching the sorted table.`, `Hash tablosu ${hx(hoff)} konumunda 4 byte’lık ${hsize} yuva tutar: okuyucu sıralı tabloda aramak yerine msgid’yi hash’leyip bir yuvaya gider.`)
    : hsize > 2
      ? t(`The hash table would hold ${hsize} slots from ${hx(hoff)} to ${hx(hoff + hsize * 4)}, past the end of the file at ${hx(len)}. This walk binary-searches the sorted original table instead.`, `Hash tablosu ${hx(hoff)} konumundan ${hx(hoff + hsize * 4)} konumuna kadar ${hsize} yuva tutmalıydı; bu, ${hx(len)} konumundaki dosya sonunu aşıyor. Bu okuma onun yerine sıralı özgün tabloda ikili arama yapar.`)
      : (hsize ? t(`Hash table size ${hsize}: GNU gettext uses a hash table only when it has more than 2 slots`, `Hash tablosu boyutu ${hsize}: GNU gettext hash tablosunu yalnızca 2’den fazla yuvası varsa kullanır`) : t('Hash table size 0: there is no hash table', 'Hash tablosu boyutu 0: hash tablosu yok'))
        + (m ? t(`, and minor revision ${m} needs one, so GNU gettext rejects the file.`, `; alt revizyon ${m} ise hash tablosu ister, GNU gettext dosyayı reddeder.`)
          : t(', so a reader binary-searches the original table, which is sorted by msgid.', '; okuyucu msgid’ye göre sıralı özgün tabloda ikili arama yapar.')));
  if (m && hsize <= 2) return;

  const ent = (at: number, i: number) => ({ p: at + i * 8, l: r.u32(at + i * 8), o: r.u32(at + i * 8 + 4) });
  /** The msgid of original i up to its first NUL, or null when it starts past the end of the file. */
  const key = (i: number) => {
    const { l, o } = ent(orig, i);
    if (o >= len) return null;
    const s = b.subarray(o, Math.min(o + l, len));
    const z = s.indexOf(0);
    return z < 0 ? s : s.subarray(0, z);
  };
  /** Whether a string of `l` bytes at `o` ends in its NUL inside the file. */
  const nul = (x: { o: number; l: number }) => b[x.o + x.l] === 0;
  const cap = (s: string) => s.charAt(0).toLocaleUpperCase('tr') + s.slice(1);
  const q = (s: string) => {
    const c = s.replace(/[\0-\x1f\x7f]/g, '');
    return `“${c.slice(0, 60)}${c.length > 60 ? '…' : ''}”`;
  };
  /** Looks `k` up the way GNU gettext does; returns its index, or -1 after saying why it is not there. */
  const find = (k: Uint8Array, what: string) => {
    if (useHash) {
      const h = hashpjw(k);
      const incr = 1 + (h % (hsize - 2));
      let idx = h % hsize;
      // each probe compares up to the whole msgid: cap the bytes compared, not only the probes
      const most = Math.min(hsize, PROBES, Math.max(1, Math.floor(2 ** 24 / (k.length + 1))));
      for (let probe = 1; ; probe++) {
        const s = hoff + idx * 4;
        const x = r.u32(s);
        const e = x && x <= n ? ent(orig, x - 1) : null;
        const gone = !!e && e.o >= len;
        const hit = !!e && !gone && e.l >= k.length && cmp(k, e.o) === 0;
        const done = !x || x > n || gone || hit || probe >= most;
        if (probe === 1 || done) {
          B.step(s, 4, (probe === 1
            ? cap(t(`Hash ${what} with hashpjw: ${h}, and ${h} mod ${hsize} = ${idx}, so read slot ${idx} at ${hx(s)}: `, `${what} için hashpjw ${h} verir; ${h} mod ${hsize} = ${idx}, yani ${hx(s)} konumundaki ${idx}. yuvayı oku: `))
            : t(`Probe ${probe}, slot ${idx} at ${hx(s)}: `, `${probe}. deneme, ${hx(s)} konumundaki ${idx}. yuva: `))
            + (!x ? t(`it is 0, an empty slot, so ${what} is not in the catalog.`, `0, yani boş yuva; ${what} katalogda yok.`)
              : x > n ? (m ? t(`it holds ${x}, past the ${n} strings of the original table: a system-dependent string, which this walk does not follow.`, `${x} tutuyor; bu, özgün tablonun ${n} dizesinin ötesinde: sisteme bağlı bir dize, bu okuma onu izlemez.`)
                : t(`it holds ${x}, string ${x - 1}, but there are only ${n} strings.`, `${x} tutuyor, yani ${x - 1}. dize; ama yalnızca ${n} dize var.`))
              : gone ? t(`it holds ${x}, so string ${x - 1}, but its msgid at ${hx(ent(orig, x - 1).o)} lies past the end of the file at ${hx(len)}.`, `${x} tutuyor, yani ${x - 1}. dize; ama msgid’si ${hx(ent(orig, x - 1).o)} konumunda, ${hx(len)} konumundaki dosya sonunun ötesinde.`)
              : hit ? t(`it holds ${x}, so string ${x - 1}, whose msgid matches.`, `${x} tutuyor, yani msgid’si eşleşen ${x - 1}. dize.`)
              : done ? t(`it holds ${x}, string ${x - 1}, whose msgid differs. After ${probe} probes this walk stops looking.`, `${x} tutuyor, msgid’si farklı olan ${x - 1}. dize. ${probe} denemeden sonra bu okuma aramayı bırakır.`)
              : t(`it holds ${x}, so string ${x - 1}, whose msgid differs; move on by 1 + ${h} mod ${hsize - 2} = ${incr} slot${incr === 1 ? '' : 's'}.`, `${x} tutuyor, yani msgid’si farklı olan ${x - 1}. dize; 1 + ${h} mod ${hsize - 2} = ${incr} yuva ilerle.`)));
        }
        if (done) return hit ? x - 1 : -1;
        idx = idx >= hsize - incr ? idx - (hsize - incr) : idx + incr;
      }
    }
    let [lo, hi, k2] = [0, n, 0];
    while (lo < hi) {
      const a = Math.floor((lo + hi) / 2);
      const e = ent(orig, a);
      k2++;
      const head = cap(t(`Binary-search the ${n} sorted originals for ${what}: after ${k2} comparison${k2 === 1 ? '' : 's'}, `, `${what} için ${n} sıralı özgün dizede ikili arama yap: ${k2} karşılaştırmadan sonra `));
      if (e.o >= len) return B.step(e.p, 8, head + t(`entry ${a} points to ${hx(e.o)}, past the end of the file at ${hx(len)}.`, `${a}. girdi ${hx(e.o)} konumunu gösteriyor; bu, ${hx(len)} konumundaki dosya sonunu aşıyor.`)), -1;
      const d = cmp(k, e.o);
      if (!d) return B.step(e.p, 8, head + t(`entry ${a} at ${hx(e.p)} matches: length ${e.l}, offset ${hx(e.o)}.`, `${hx(e.p)} konumundaki ${a}. girdi eşleşir: uzunluk ${e.l}, ofset ${hx(e.o)}.`)), a;
      if (d < 0) hi = a;
      else lo = a + 1;
      if (lo >= hi) return B.step(e.p, 8, head + t(`no entry matches, so ${what} is not in the catalog.`, `hiçbir girdi eşleşmez; ${what} katalogda yok.`)), -1;
    }
    return -1;
  };
  /** The original entry (after a hash hit), `mid`, then the translation entry with the same index; returns the translation when it ends inside the file. */
  const follow = (i: number, mid?: () => void) => {
    if (useHash) {
      const e = ent(orig, i);
      B.step(e.p, 8, t(`Original entry ${i} at ${hx(e.p)}: length ${e.l}, offset ${hx(e.o)}.`, `${hx(e.p)} konumundaki ${i}. özgün girdi: uzunluk ${e.l}, ofset ${hx(e.o)}.`));
    }
    mid?.();
    const e = ent(trans, i);
    const ok = e.o + e.l < len;
    B.step(e.p, 8, t(`Translation entry ${i} at ${hx(e.p)}, the same index: length ${e.l}, offset ${hx(e.o)}.`, `Aynı indeksteki, ${hx(e.p)} konumundaki ${i}. çeviri girdisi: uzunluk ${e.l}, ofset ${hx(e.o)}.`)
      + (ok ? '' : t(` The string would end at ${hx(e.o + e.l)}, past the end of the file at ${hx(len)}.`, ` Dize ${hx(e.o + e.l)} konumunda bitmeliydi; bu, ${hx(len)} konumundaki dosya sonunu aşıyor.`)));
    return ok ? e : null;
  };

  // gettext looks up the empty msgid first: its translation is the PO header with the charset and the plural rule
  const hi = find(new Uint8Array(0), t('the empty msgid', 'boş msgid'));
  const h = hi < 0 ? null : follow(hi);
  if (h && !h.l) B.step(h.o, 1, t('The translation of the empty msgid is empty: there is no PO header.', 'Boş msgid’nin çevirisi de boş: PO başlığı yok.'));
  else if (h) {
    // gettext reads the header as a C string, up to its first NUL
    const s = new TextDecoder('latin1').decode(b.subarray(h.o, h.o + h.l)).split('\0')[0]!;
    const lines = s.split('\n').filter((x) => x.includes(':')).length;
    const cs = s.indexOf('charset=');
    const cv = cs < 0 ? '' : /^[^ \t\n]*/.exec(s.slice(cs + 8))![0];
    const np = s.indexOf('nplurals=');
    const pl = np >= 0 && s.includes('plural=') ? s.slice(np).split('\n')[0]! : '';
    B.step(h.o, h.l + 1, t(`This is the PO header: ${lines} “Name: value” line${lines === 1 ? '' : 's'} in ${size(t, h.l)}`, `Bu, PO başlığı: ${size(t, h.l)} içinde ${lines} “Ad: değer” satırı`)
      + (nul(h) ? t(` up to its NUL at ${hx(h.o + h.l)}.`, `; ${hx(h.o + h.l)} konumundaki NUL ile biter.`) : t(`; the byte after them, at ${hx(h.o + h.l)}, is not a NUL.`, `; onlardan sonraki ${hx(h.o + h.l)} konumundaki byte NUL değil.`))
      + (cv ? '' : t(' It names no “charset=”.', ' “charset=” belirtmiyor.'))
      + (pl ? '' : t(' It has no “nplurals=” and “plural=”, so GNU gettext assumes 2 forms, plural=(n != 1).', ' “nplurals=” ve “plural=” yok; GNU gettext bu durumda 2 biçim ve plural=(n != 1) varsayar.')));
    // the plural rule is read when the catalog loads, the charset only when a translation is converted
    if (pl) {
      const k = /^nplurals=\s*(\d+)/.exec(pl)?.[1];
      B.step(h.o + np, pl.length, t(`Find “nplurals=” and “plural=”: ${q(pl)}. `, `“nplurals=” ve “plural=” ara: ${q(pl)}. `) + (k
        ? t(`${k} forms; a reader evaluates the plural expression on n to pick which form of a plural msgstr to show.`, `${k} biçim; okuyucu, çoğul bir msgstr’nin hangi biçimini göstereceğini seçmek için plural ifadesini n ile hesaplar.`)
        : t('No number follows “nplurals=”, so GNU gettext ignores the rule and assumes 2 forms, plural=(n != 1).', '“nplurals=” sonrasında sayı yok; GNU gettext kuralı yok sayar ve 2 biçim, plural=(n != 1) varsayar.')));
    }
    if (cv) B.step(h.o + cs, 8 + cv.length, t(`Find “charset=” in the header: ${q(cv)}, the charset of the translations. gettext converts them from it to the locale’s charset, or to the one the program names with bind_textdomain_codeset.`, `Başlıkta “charset=” ara: ${q(cv)}, çevirilerin karakter kümesi. gettext onları bundan yerel ayarın karakter kümesine ya da programın bind_textdomain_codeset ile belirlediğine çevirir.`));
  }

  // then one real message, the first non-empty msgid in table order
  let i = 0;
  while (i < n && !key(i)?.length) i++;
  if (i === n) return B.step(orig, n * 8, t('No original besides the empty msgid holds text inside the file: there is no message to look up.', 'Boş msgid dışında hiçbir özgün dize dosyanın içinde metin taşımıyor: aranacak mesaj yok.'));
  const k = key(i)!;
  const name = q(dec(k.byteOffset - b.byteOffset, Math.min(k.length, 61)));
  const j = find(k, name);
  if (j < 0) return;
  const o = ent(orig, j);
  const ps = dec(o.o, o.l).split('\0');
  const e = follow(j, () => B.step(o.o, o.l + 1, t(`The msgid at ${hx(o.o)} reads ${q(ps[0]!)}`, `${hx(o.o)} konumundaki msgid ${q(ps[0]!)} okunur`)
    + (ps.length > 1 ? t(`, a NUL byte, then the msgid_plural ${q(ps[1]!)}; only the part before the first NUL is compared.`, `, bir NUL byte’ı, sonra msgid_plural ${q(ps[1]!)}; yalnızca ilk NUL’dan önceki kısım karşılaştırılır.`)
      : nul(o) ? t(`: ${size(t, o.l)} and a closing NUL.`, `: ${size(t, o.l)} ve sondaki NUL.`) : t(`: ${size(t, o.l)}.`, `: ${size(t, o.l)}.`))
    + (o.o + o.l >= len ? t(` It would end at ${hx(o.o + o.l)}, past the end of the file.`, ` ${hx(o.o + o.l)} konumunda bitmeliydi; bu, dosya sonunu aşıyor.`)
      : nul(o) ? '' : t(` The byte after it, at ${hx(o.o + o.l)}, is not a NUL.`, ` Ondan sonraki ${hx(o.o + o.l)} konumundaki byte NUL değil.`))));
  if (!e) return;
  const fs = dec(e.o, e.l).split('\0');
  let nf = 1;
  for (let p = e.o; p < e.o + e.l; p++) if (!b[p]) nf++;
  B.step(e.o, e.l + 1, !e.l
    ? t(`The msgstr at ${hx(e.o)} is empty: there is no translation text for ${name}.`, `${hx(e.o)} konumundaki msgstr boş: ${name} için çeviri metni yok.`)
    : nf > 1
      ? t(`The msgstr at ${hx(e.o)} holds ${nf} forms separated by NUL bytes: ${fs.slice(0, nf).map(q).join(', ')}. ngettext returns the one the plural rule picks for n.`, `${hx(e.o)} konumundaki msgstr NUL byte’larıyla ayrılmış ${nf} biçim taşır: ${fs.slice(0, nf).map(q).join(', ')}. ngettext, çoğul kuralının n için seçtiğini döndürür.`)
      : nul(e) ? t(`The msgstr at ${hx(e.o)} reads ${q(fs[0]!)}, ${size(t, e.l)} and a closing NUL: this is what gettext returns for ${name}.`, `${hx(e.o)} konumundaki msgstr ${q(fs[0]!)} okunur, ${size(t, e.l)} ve sondaki NUL: gettext’in ${name} için döndürdüğü budur.`)
      : t(`The msgstr at ${hx(e.o)} reads ${q(fs[0]!)}, ${size(t, e.l)}, but the byte after them, at ${hx(e.o + e.l)}, is not a NUL: the string gettext returns runs on past them.`, `${hx(e.o)} konumundaki msgstr ${q(fs[0]!)} okunur, ${size(t, e.l)}; ama onlardan sonraki ${hx(e.o + e.l)} konumundaki byte NUL değil: gettext’in döndürdüğü dize onları aşar.`));
}

export function mo(b: Uint8Array, B: Builder) {
  const { t } = B;
  const le = order(b) ?? true;
  const r = reader(b, le);
  const spans: [number, number][] = [];
  const add = (...a: Parameters<Builder['add']>) => (spans.push([a[0], a[0] + a[1]]), B.add(...a));
  /** Decoder for the charset the PO header names (the translation of the empty msgid, which sorts first); UTF-8 when it is absent or unknown. */
  const td = (() => {
    try {
      if (!r.u32(8) || r.u32(r.u32(12))) return new TextDecoder();
      const tr = r.u32(16);
      return new TextDecoder(/charset=([\w.:-]+)/i.exec(r.str(r.u32(tr + 4), Math.min(r.u32(tr), 4096)))?.[1]);
    } catch {
      return new TextDecoder();
    }
  })();
  const dec = (o: number, n: number) => {
    const end = Math.min(o + n, b.length);
    if (end - o <= 256) return td.decode(b.subarray(o, end));
    // stream: a character cut in half is dropped; the second call clears it from the decoder
    const s = td.decode(b.subarray(o, o + 256), { stream: true });
    td.decode();
    return s + '…';
  };
  /** Text of a string (its first 256 bytes) as its NUL-separated parts (msgid and msgid_plural, or each plural translation). */
  const parts = (o: number, n: number) => dec(o, n).split('\0').map((s) => `"${s}"`);
  walk(b, B, dec);

  B.group(t('Header', 'Başlık'));
  const spec: Spec = [
    ['magic', 4, 'sig', t('Magic', 'Sihirli sayı'), (x) => `${hx(x)} (${le ? 'little-endian' : 'big-endian'})`, t('0x950412DE in the byte order of the machine that wrote the file: DE 12 04 95 is little-endian, 95 04 12 DE big-endian. Every number after it uses the same order.', 'Dosyayı yazan makinenin byte sırasıyla 0x950412DE: DE 12 04 95 little-endian, 95 04 12 DE big-endian’dır. Sonraki her sayı aynı sırayı kullanır.')],
    ['rev', 4, 'hdr', t('Revision', 'Revizyon'), (x) => `${Number(x) >>> 16}.${Number(x) & 0xffff}`, t('Major and minor revision. Major 0 or 1 is readable; minor 1 adds system-dependent strings after the 28-byte header.', 'Ana ve alt revizyon. Ana 0 ya da 1 okunabilir; alt 1, 28 byte’lık başlıktan sonra sisteme bağlı dizeler ekler.')],
    ['n', 4, 'len', t('String count', 'Dize sayısı'), (x) => t(`${x} strings`, `${x} dize`), t('Number of msgid and msgstr pairs, the PO header included.', 'PO başlığı dahil msgid ve msgstr çiftlerinin sayısı.')],
    ['orig', 4, 'len', t('Original table offset', 'Özgün tablo ofseti'), (x) => hx(x), t('Where the (length, offset) pairs of the original strings start; the table is sorted by msgid.', 'Özgün dizelerin (uzunluk, ofset) çiftlerinin başladığı yer; tablo msgid’ye göre sıralıdır.')],
    ['trans', 4, 'len', t('Translation table offset', 'Çeviri tablosu ofseti'), (x) => hx(x), t('Where the (length, offset) pairs of the translations start, in the same order as the originals.', 'Çevirilerin (uzunluk, ofset) çiftlerinin başladığı yer; özgün dizelerle aynı sırada.')],
    ['hsize', 4, 'len', t('Hash table size', 'Hash tablosu boyutu'), (x) => t(`${x} slots`, `${x} yuva`), t('Number of 32-bit slots; 0 means no hash table and readers search the sorted table.', '32 bitlik yuva sayısı; 0 hash tablosu olmadığı, okuyucuların sıralı tabloda arayacağı anlamına gelir.')],
    ['hoff', 4, 'len', t('Hash table offset', 'Hash tablosu ofseti'), (x) => hx(x)],
  ];
  // one field at a time, so an offset past the end of the file can be marked on its own field
  const h = { _end: 0 } as ReturnType<typeof seq>;
  for (const f of spec) {
    Object.assign(h, seq(r, B, h._end, [f]));
    const x = Number(h[f[0]] ?? 0);
    if (h[f[0]] !== undefined && (((f[0] === 'orig' || f[0] === 'trans') && Number(h.n)) || (f[0] === 'hoff' && Number(h.hsize))) && x >= b.length) B.bad(true);
  }
  spans.push([0, h._end]);
  if (h._end < HDR) return B.short(b.length);
  if (Number(h.rev) & 0xffff && b.length >= 48) {
    seq(r, B, HDR, [
      ['segs', 4, 'len', t('System-dependent segments', 'Sisteme bağlı segmentler'), (x) => String(x), t('Number of segments that system-dependent strings are built from, such as <PRIu64>.', '<PRIu64> gibi sisteme bağlı dizelerin kurulduğu segment sayısı.')],
      ['segoff', 4, 'len', t('Segments offset', 'Segment ofseti'), (x) => hx(x)],
      ['sdn', 4, 'len', t('System-dependent strings', 'Sisteme bağlı dizeler'), (x) => String(x)],
      ['sdorig', 4, 'len', t('System-dependent original table offset', 'Sisteme bağlı özgün tablo ofseti'), (x) => hx(x)],
      ['sdtrans', 4, 'len', t('System-dependent translation table offset', 'Sisteme bağlı çeviri tablosu ofseti'), (x) => hx(x)],
    ]);
    spans.push([HDR, 48]);
  }

  const n = Number(h.n);
  /** Reads one (length, offset) table, mapping each entry; returns the entries that fit in the file. */
  const table = (at: number, orig: boolean) => {
    const rows: { len: number; off: number }[] = [];
    if (at >= b.length) return rows;
    const fit = Math.min(n, Math.floor((b.length - at) / 8));
    if (fit < n) B.short(b.length);
    const label = orig ? t('Original', 'Özgün') : t('Translation', 'Çeviri');
    for (let i = 0; i < fit; i++) {
      const p = at + i * 8;
      const len = r.u32(p);
      const off = r.u32(p + 4);
      rows.push({ len, off });
      if (i >= MAX_ROWS) continue;
      add(p, 4, 'len', `${label} ${i} ${t('length', 'uzunluğu')}`, by(len), t('Length of the string without its closing NUL byte.', 'Sondaki NUL byte’ı olmadan dizenin uzunluğu.'));
      add(p + 4, 4, 'len', `${label} ${i} ${t('offset', 'ofseti')}`, off < b.length ? `${hx(off)} · ${parts(off, len).join(orig ? t(' | plural ', ' | çoğul ') : ' | ')}` : hx(off), t('Where the string starts, from the start of the file.', 'Dizenin dosya başından itibaren başladığı yer.'));
      if (off + len + 1 > b.length) B.bad(true);
    }
    if (fit > MAX_ROWS) add(at + MAX_ROWS * 8, (fit - MAX_ROWS) * 8, 'len', t('More entries', 'Diğer girdiler'), t(`${fit - MAX_ROWS} entries`, `${fit - MAX_ROWS} girdi`), t(`Only the first ${MAX_ROWS} entries are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} girdi tek tek gösterilir.`));
    return rows;
  };
  B.group(t('Original strings table', 'Özgün dizeler tablosu'));
  const origs = table(Number(h.orig), true);
  B.group(t('Translations table', 'Çeviriler tablosu'));
  const trans = table(Number(h.trans), false);

  const hsize = Number(h.hsize);
  const hoff = Number(h.hoff);
  if (hsize && hoff < b.length) {
    B.group(t('Hash table', 'Hash tablosu'));
    const fit = Math.min(hsize, Math.floor((b.length - hoff) / 4));
    if (fit < hsize) B.short(b.length);
    for (let i = 0; i < Math.min(fit, MAX_ROWS); i++) {
      const x = r.u32(hoff + i * 4);
      const o = origs[x - 1];
      add(hoff + i * 4, 4, 'dat', `${t('Hash slot', 'Hash yuvası')} ${i}`, x === 0 ? t('empty', 'boş') : o && o.off < b.length ? `${t('string', 'dize')} ${x - 1} · ${parts(o.off, o.len)[0]}` : `${t('string', 'dize')} ${x - 1}`, t('0 for an empty slot, else the index of the string plus 1. The slot comes from the hashpjw hash of the msgid; collisions step by 1 + hash % (size − 2).', 'Boş yuva için 0, değilse dizenin indeksi artı 1. Yuva msgid’nin hashpjw değerinden gelir; çakışmada 1 + hash % (boyut − 2) adım atılır.'));
      if (x > n) B.bad();
    }
    if (fit > MAX_ROWS) add(hoff + MAX_ROWS * 4, (fit - MAX_ROWS) * 4, 'dat', t('More hash slots', 'Diğer hash yuvaları'), t(`${fit - MAX_ROWS} slots`, `${fit - MAX_ROWS} yuva`));
  }

  /** Maps one string with its closing NUL; false when it starts past the end of the file. */
  const str = (s: { len: number; off: number }, name: string, val: string, desc: string) => {
    if (s.off >= b.length) return;
    add(s.off, s.len + 1, 'str', name, val, desc);
    if (s.off + s.len >= b.length) B.short(b.length);
    else if (b[s.off + s.len] !== 0) B.bad();
  };
  B.group(t('Original strings', 'Özgün dizeler'));
  origs.forEach((s, i) => i < MAX_ROWS && str(s, `${t('Original', 'Özgün')} ${i}`, parts(s.off, s.len).join(t(' | plural ', ' | çoğul ')), t('The msgid, the text in the source language. A plural entry holds the singular, a NUL byte and the plural (msgid_plural).', 'msgid, kaynak dildeki metin. Çoğul bir girdi tekili, bir NUL byte’ı ve çoğulu (msgid_plural) taşır.')));
  // the translation of the empty msgid is the PO header: one "Name: value" line per field
  const head = origs.findIndex((s) => s.len === 0);
  const hd = trans[head];
  if (hd && hd.off < b.length) {
    B.group(t('PO header', 'PO başlığı'));
    const end = Math.min(hd.off + hd.len, b.length);
    let p = hd.off;
    while (p < end) {
      let e = p;
      while (e < end && b[e] !== 0x0a) e++;
      const line = dec(p, e - p);
      const c = line.indexOf(':');
      add(p, e + 1 - p, 'str', c > 0 ? line.slice(0, c) : t('PO header line', 'PO başlık satırı'), c > 0 ? line.slice(c + 1).trim() : line, t('A line of the PO header, the translation of the empty msgid: catalog metadata such as the charset and the plural rule.', 'Boş msgid’nin çevirisi olan PO başlığının bir satırı: karakter kümesi ve çoğul kuralı gibi katalog meta verisi.'));
      p = e + 1;
    }
    if (p === end && p < b.length && b[p] === 0) add(p, 1, 'str', t('PO header end', 'PO başlığı sonu'), 'NUL');
  }
  B.group(t('Translations', 'Çeviriler'));
  trans.forEach((s, i) => i !== head && i < MAX_ROWS && str(s, `${t('Translation', 'Çeviri')} ${i}`, parts(s.off, s.len).join(' | '), t('The msgstr. With plural forms it holds each form, separated by NUL bytes, in the order the Plural-Forms rule numbers them.', 'msgstr. Çoğul biçimlerde her biçimi, Plural-Forms kuralının numaraladığı sırayla NUL byte’larıyla ayrılmış olarak taşır.')));

  // bytes no table points to: padding between strings, system-dependent data, or data after the catalog
  spans.sort((a, c) => a[0] - c[0]);
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p && o < b.length) B.add(p, o - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(o - p), t('Bytes between the mapped parts that no table points to: padding or system-dependent string data.', 'Gösterilen kısımlar arasında hiçbir tablonun işaret etmediği byte’lar: dolgu ya da sisteme bağlı dize verisi.'));
    p = Math.max(p, z);
  }
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last string; no part of the catalog points to them.', 'Son dizeden sonraki byte’lar; kataloğun hiçbir kısmı onlara işaret etmez.'));
    B.trailing();
  }
}
