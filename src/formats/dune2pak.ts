import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size } from '../core/model';

/** A DOS 8.3 name: 1-8 characters, then optionally a dot and 1-3 characters; no spaces or path separators. */
const NAME = /^[A-Za-z0-9_$~!#%&'()@^`{}-]{1,8}(\.[A-Za-z0-9_$~!#%&'()@^`{}-]{1,3})?$/;
/** Longest name read; real names are at most 12 characters. */
const MAX_NAME = 255;

/** Index of the NUL ending the name at `p`, or -1 when none comes within MAX_NAME bytes or before `z`. */
function nul(b: Uint8Array, p: number, z: number) {
  for (let q = p; q < Math.min(z, p + MAX_NAME + 1); q++) if (!b[q]) return q;
  return -1;
}

const text = (b: Uint8Array, a: number, z: number) =>
  Array.from(b.subarray(a, z), (c) => (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '\\x' + c.toString(16).padStart(2, '0'))).join('');

/**
 * No magic: the first offset equals the table length, the table is (offset, 8.3 name, NUL) entries with
 * ascending offsets inside the file, ended by a 0 or the file size exactly where the first file starts.
 */
export function dune2pakMatch(b: Uint8Array) {
  if (b.length < 10) return false;
  const r = reader(b, true);
  const first = r.u32(0);
  if (first < 10 || first > b.length || first > 0x10000) return false;
  let p = 0;
  let prev = first;
  for (let i = 0; p + 4 <= first; i++) {
    const o = r.u32(p);
    if (i && (o === 0 || o === b.length) && p + 4 === first) return true;
    if (o < prev || o > b.length) return false;
    const q = nul(b, p + 4, first);
    if (q < 0 || !NAME.test(text(b, p + 4, q))) return false;
    prev = o;
    p = q + 1;
  }
  return false;
}

export function dune2pak(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const first = b.length >= 4 ? r.u32(0) : 0;

  // pass 1: the entries, so each offset can show its size (next offset minus its own)
  const ents: { p: number; o: number; q: number }[] = [];
  let p = 0;
  let end: number | undefined;
  while (p + 4 <= b.length && (!ents.length || p < first)) {
    const o = r.u32(p);
    if (o === 0 || (ents.length && o === b.length && p + 4 === first)) {
      end = o;
      break;
    }
    const q = nul(b, p + 4, b.length);
    ents.push({ p, o, q });
    if (q < 0) break;
    p = q + 1;
  }
  const stop = end || b.length;
  tour(b, B, ents, end);

  B.group(t('File table', 'Dosya tablosu'));
  ents.forEach(({ p, o, q }, k) => {
    const i = k + 1;
    const next = ents[k + 1]?.o ?? stop;
    const size = next >= o ? by(Math.min(next, b.length) - Math.min(o, b.length)) : t('unknown', 'bilinmiyor');
    B.add(p, 4, 'len', t(`File ${i} offset`, `Dosya ${i} ofseti`), `${hx(o)} · ${size}`, t('Where this file’s data starts, from the start of the archive; its size is the next offset minus this one.', 'Bu dosyanın verisinin arşiv başından itibaren başladığı yer; boyutu sonraki ofset eksi bu ofsettir.'));
    if (o > b.length) {
      B.bad(true);
      B.short(b.length);
    } else if (o < first || (k && o < ents[k - 1]!.o)) B.bad();
    if (q < 0) {
      if (p + 4 < b.length) B.add(p + 4, b.length - p - 4, 'str', t(`File ${i} name`, `Dosya ${i} adı`), t('cut', 'kesik'));
      return;
    }
    const name = text(b, p + 4, q);
    B.add(p + 4, q + 1 - p - 4, 'str', t(`File ${i} name`, `Dosya ${i} adı`), name, t('The stored file name in DOS 8.3 form, ended by a 0 byte.', 'DOS 8.3 biçiminde saklanan dosya adı; 0 byte’ıyla biter.'));
    if (!NAME.test(name)) B.bad();
  });
  const last = ents.at(-1);
  if (end === undefined) {
    p = last ? (last.q < 0 ? b.length : last.q + 1) : 0;
    // the table never ended: the file was cut inside it
    if (p + 4 > b.length || (last && last.q < 0)) {
      if (p < b.length) B.add(p, b.length - p, 'len', t('Table entry', 'Tablo girdisi'), t('cut', 'kesik'));
      return B.short(b.length);
    }
  } else {
    p = B.add(p, 4, 'hdr', t('End of table', 'Tablo sonu'), end ? `${hx(end)} · ${t('file size', 'dosya boyutu')}` : '0', t('A 0 offset ends the table; some writers end it with the archive size instead.', 'Sıfır ofset tabloyu bitirir; bazı yazıcılar onun yerine arşiv boyutunu yazar.'));
  }

  // pass 2: the files in file order; each runs to the next start or the end of the archive
  B.group(t('Files', 'Dosyalar'));
  const starts = [...new Map(ents.filter((x) => x.o >= p && x.o < b.length).sort((x, y) => x.o - y.o).map((x) => [x.o, x])).values()];
  const head = starts[0]?.o ?? b.length;
  if (p < head) B.add(p, head - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(head - p), t('Bytes between the table and the first file that no entry points to.', 'Tablo ile ilk dosya arasında hiçbir girdinin göstermediği byte’lar.'));
  starts.forEach(({ o, p, q }, k) => {
    const z = starts[k + 1]?.o ?? b.length;
    const name = q < 0 ? t('File data', 'Dosya verisi') : text(b, p + 4, q);
    B.add(o, z - o, 'dat', name, by(z - o), t('The stored file, uncompressed, as the game reads it.', 'Saklanan dosya; sıkıştırılmamış, oyunun okuduğu biçimde.'));
  });
}

/** Entries the read-order tour reads one by one before it sums up the rest. */
const TOUR_ENTRIES = 12;

/** The read-order tour: the table entry by entry, each offset closing the file before it, then the first and the last file. */
function tour(b: Uint8Array, B: Builder, ents: { p: number; o: number; q: number }[], end: number | undefined) {
  const { t } = B;
  const len = b.length;
  if (len < 4) return B.step(0, len, t(`The file is only ${size(t, len)} long: a PAK starts with a 4-byte file offset, so there is no table to read.`, `Dosya yalnızca ${size(t, len)} uzunluğunda: PAK 4 byte’lık bir dosya ofsetiyle başlar, bu yüzden okunacak tablo yok.`));
  if (!ents.length) return B.step(0, 4, t('Read the first offset at 0x0: it is 0, which ends the table at once. The archive holds no files.', '0x0 konumundaki ilk ofseti oku: 0; tabloyu hemen bitirir. Arşivde hiç dosya yok.'));
  const n = ents.length;
  const first = ents[0]!.o;
  const nm = (k: number) => {
    const e = ents[k]!;
    return e.q > e.p + 4 ? text(b, e.p + 4, e.q) : t('(no name)', '(adsız)');
  };
  const past = (o: number) => (o > len ? t(` That is past the end of the archive at ${hx(len)}.`, ` Bu, arşivin ${hx(len)} konumundaki sonundan ötede.`) : '');

  const entry = (k: number) => {
    const e = ents[k]!;
    const i = k + 1;
    if (e.q < 0) {
      const long = e.p + 4 + MAX_NAME + 1 <= len;
      return B.step(e.p, len - e.p, long
        ? t(`Entry ${i} at ${hx(e.p)}: offset ${hx(e.o)}, but no 0 byte ends its name within ${MAX_NAME + 1} bytes, so the table cannot be read past it.`, `${hx(e.p)} konumundaki ${i}. girdi: ofset ${hx(e.o)}, ama adını bitiren 0 byte’ı ${MAX_NAME + 1} byte içinde gelmiyor; tablo bunun ötesinde okunamaz.`)
        : t(`Entry ${i} at ${hx(e.p)}: offset ${hx(e.o)}, but the file ends at ${hx(len)} before a 0 byte ends its name: the archive is cut inside the table.`, `${hx(e.p)} konumundaki ${i}. girdi: ofset ${hx(e.o)}, ama dosya, adı bitiren 0 byte’ı gelmeden ${hx(len)} konumunda bitiyor: arşiv tablonun içinde kesik.`));
    }
    let say = t(`Entry ${i} at ${hx(e.p)}: read the offset, ${hx(e.o)}, then the name up to its 0 byte at ${hx(e.q)}: ${nm(k)}.`, `${hx(e.p)} konumundaki ${i}. girdi: ofseti oku, ${hx(e.o)}; sonra adı ${hx(e.q)} konumundaki 0 byte’ına kadar oku: ${nm(k)}.`);
    if (!NAME.test(text(b, e.p + 4, e.q))) say += t(' The name is not in DOS 8.3 form.', ' Ad DOS 8.3 biçiminde değil.');
    if (!k) say += t(' No file can start inside the table, so this first offset should also be the table’s length.', ' Hiçbir dosya tablonun içinde başlayamayacağı için bu ilk ofset aynı zamanda tablonun uzunluğu olmalıdır.');
    else {
      const o = ents[k - 1]!.o;
      say += e.o >= o
        ? t(` This offset ends file ${k}, ${nm(k - 1)}: ${hx(e.o)} − ${hx(o)} = ${size(t, e.o - o)}.`, ` Bu ofset ${k}. dosyayı (${nm(k - 1)}) bitirir: ${hx(e.o)} − ${hx(o)} = ${size(t, e.o - o)}.`)
        : t(` It is lower than file ${k}’s offset, ${hx(o)}, so file ${k} has no size.`, ` Bu, ${k}. dosyanın ofseti olan ${hx(o)} değerinden küçük; bu yüzden ${k}. dosyanın boyutu çıkarılamaz.`);
    }
    B.step(e.p, e.q + 1 - e.p, say + past(e.o));
  };
  const one = n <= TOUR_ENTRIES + 2 ? n : TOUR_ENTRIES;
  for (let k = 0; k < one; k++) entry(k);
  if (one < n) {
    const a = ents[one]!.p;
    const z = ents[n - 1]!.p;
    B.step(a, z - a, t(`Entries ${one + 1} to ${n - 1} follow in the same layout, from ${hx(a)} to ${hx(z)}; each offset ends the file before it.`, `${one + 1}–${n - 1}. girdiler aynı düzende ${hx(a)} konumundan ${hx(z)} konumuna kadar sürer; her ofset kendinden önceki dosyayı bitirir.`));
    entry(n - 1);
  }

  const last = ents[n - 1]!;
  if (last.q < 0) return;
  const p = last.q + 1;
  if (end === undefined) {
    if (p + 4 > len) return p < len
      ? B.step(p, len - p, t(`Only ${size(t, len - p)} of the next 4-byte offset at ${hx(p)} are here: the archive is cut inside the table.`, `${hx(p)} konumundaki sonraki 4 byte’lık ofsetin yalnızca ${size(t, len - p)} kadarı mevcut: arşiv tablonun içinde kesik.`))
      : B.step(last.p, len - last.p, t(`The file ends at ${hx(len)}, right after entry ${n}: the offset that ends the table is missing.`, `Dosya ${n}. girdinin hemen ardından, ${hx(len)} konumunda bitiyor: tabloyu bitiren ofset eksik.`));
    B.step(0, 4, t(`After entry ${n} the table has reached ${hx(p)}${p === first ? '' : `, past ${hx(first)}`}, where the first offset says the first file starts, with no offset of 0 to end it, so the table stops at ${n === 1 ? 'this entry' : `these ${n} entries`}.`, `${n}. girdiden sonra tablo ${hx(p)} konumuna varıyor${p === first ? '' : `; bu, ${hx(first)} konumunu aşıyor`}. İlk ofset ilk dosyanın ${hx(first)} konumunda başladığını söylüyor ve tabloyu bitiren 0 ofseti gelmiyor; bu yüzden tablo bu ${n} girdide durur.`));
  } else if (end) {
    B.step(p, 4, t(`Read the offset at ${hx(p)}: ${hx(end)}, the size of the archive. It sits right before the first file, which starts at ${hx(p + 4)}, so it ends the table; some writers end it this way instead of with 0.`, `${hx(p)} konumundaki ofseti oku: ${hx(end)}, arşivin boyutu. İlk dosyanın başladığı ${hx(p + 4)} konumunun hemen önünde durduğu için tabloyu bitirir; bazı yazıcılar tabloyu 0 yerine böyle bitirir.`)
      + (last.o <= end ? t(` It also ends file ${n}, ${nm(n - 1)}: ${hx(end)} − ${hx(last.o)} = ${size(t, end - last.o)}.`, ` ${n}. dosyayı (${nm(n - 1)}) da bitirir: ${hx(end)} − ${hx(last.o)} = ${size(t, end - last.o)}.`) : ''));
  } else {
    const z = p + 4;
    const head = ents.reduce((m, x) => (x.o >= z && x.o < m ? x.o : m), len);
    B.step(p, 4, t(`Read the offset at ${hx(p)}: 0, which ends the table at ${hx(p)} + 4 = ${hx(z)}`, `${hx(p)} konumundaki ofseti oku: 0; tabloyu ${hx(p)} + 4 = ${hx(z)} konumunda bitirir`) + (
      first === z ? t(', where the first file starts, as the first offset said.', '; ilk ofsetin söylediği gibi ilk dosya burada başlar.')
      : first < z ? t(`. The first offset, ${hx(first)}, points inside the table.`, `. İlk ofset ${hx(first)} ise tablonun içini gösteriyor.`)
      : t(`. The first offset, ${hx(first)}, does not point there`, `. İlk ofset ${hx(first)} ise orayı göstermiyor`) + (head > z
        ? t(`: no entry points to the ${size(t, head - z)} from ${hx(z)} up to ${hx(head)}.`, `: ${hx(z)} konumundan ${hx(head)} konumuna kadarki ${size(t, head - z)}’ı hiçbir girdi göstermiyor.`)
        : '.')));
  }
  const tEnd = end === undefined ? p : p + 4;

  // the data: the first file, the ones between, and the last one up to the end of the archive
  const e = ents[0]!;
  const next = n > 1 ? ents[1]!.o : len;
  if (e.o >= len) B.step(e.p, 4, t(`Follow entry 1, ${nm(0)}, to ${hx(e.o)}: that is ${e.o === len ? 'the very end' : 'past the end'} of the archive at ${hx(len)}, so none of its bytes are here.`, `1. girdiyi (${nm(0)}) ${hx(e.o)} konumuna izle: bu, arşivin ${hx(len)} konumundaki ${e.o === len ? 'tam sonu' : 'sonundan da ötesi'}; byte’larının hiçbiri burada yok.`));
  else if (next < e.o) B.step(e.o, len - e.o, t(`Follow entry 1, ${nm(0)}, to ${hx(e.o)}. The next offset, ${hx(next)}, is lower, so where the file ends is not known.`, `1. girdiyi (${nm(0)}) ${hx(e.o)} konumuna izle. Sonraki ofset ${hx(next)} daha küçük; bu yüzden dosyanın nerede bittiği bilinmiyor.`));
  else {
    B.step(e.o, Math.min(next, len) - e.o, (n === 1
      ? t(`Follow entry 1, ${nm(0)}, to ${hx(e.o)}. It is the only file, so it runs to the end of the archive: ${hx(len)} − ${hx(e.o)} = ${size(t, len - e.o)}.`, `1. girdiyi (${nm(0)}) ${hx(e.o)} konumuna izle. Tek dosya olduğu için arşivin sonuna kadar sürer: ${hx(len)} − ${hx(e.o)} = ${size(t, len - e.o)}.`)
      : t(`Follow entry 1, ${nm(0)}, to ${hx(e.o)}: its ${size(t, next - e.o)} run up to ${hx(next)}.`, `1. girdiyi (${nm(0)}) ${hx(e.o)} konumuna izle: ${size(t, next - e.o)} tutan verisi ${hx(next)} konumuna kadar sürer.`))
      + t(' The PAK stores them as they are, with no compression of its own.', ' PAK bu byte’ları kendi sıkıştırması olmadan, olduğu gibi saklar.')
      + (next > len ? t(` The archive ends at ${hx(len)}, so only ${size(t, len - e.o)} of them are here.`, ` Arşiv ${hx(len)} konumunda bittiği için yalnızca ${size(t, len - e.o)} kadarı burada.`) : '')
      + (e.o < tEnd ? t(' That offset lies inside the table.', ' Bu ofset tablonun içinde kalıyor.') : ''));
  }
  if (n < 2) return;
  const a = ents[1]!.o;
  const z = last.o;
  if (n > 2 && a < z && z <= len) B.step(a, z - a, n === 3
    ? t(`File 2, ${nm(1)}, comes next, from ${hx(a)} up to ${hx(z)}, where the last file starts.`, `Sıradaki 2. dosya (${nm(1)}) ${hx(a)} konumundan son dosyanın başladığı ${hx(z)} konumuna kadar sürer.`)
    : t(`Files 2 to ${n - 1} come next, from ${hx(a)} up to ${hx(z)}, where the last file starts; each runs from its own offset to the next entry’s.`, `Sıradaki 2–${n - 1}. dosyalar ${hx(a)} konumundan son dosyanın başladığı ${hx(z)} konumuna kadar sürer; her biri kendi ofsetinden sonraki girdinin ofsetine kadar gider.`));
  let out = 0;
  let down = 0;
  ents.forEach((x, k) => {
    if (x.o > len) out++;
    if (k && x.o < ents[k - 1]!.o) down++;
  });
  const checks = (out ? t(` Of the ${n} offsets, ${out} point past the end of the archive.`, ` ${n} ofsetten ${out} tanesi arşivin sonundan ötesini gösteriyor.`) : '')
    + (down ? t(` ${down} ${down === 1 ? 'offset is' : 'offsets are'} lower than the one before.`, ` ${down} ofset kendinden öncekinden küçük.`) : '');
  if (last.o >= len) B.step(last.p, 4, t(`Entry ${n}, ${nm(n - 1)}, the last file, points to ${hx(last.o)}: that is ${last.o === len ? 'the very end' : 'past the end'} of the archive at ${hx(len)}, so none of its bytes are here.`, `Son dosya olan ${n}. girdi (${nm(n - 1)}) ${hx(last.o)} konumunu gösteriyor: bu, arşivin ${hx(len)} konumundaki ${last.o === len ? 'tam sonu' : 'sonundan da ötesi'}; byte’larının hiçbiri burada yok.`) + checks);
  else B.step(last.o, len - last.o, t(`The last file, ${nm(n - 1)}, runs from ${hx(last.o)} to the end of the archive: ${hx(len)} − ${hx(last.o)} = ${size(t, len - last.o)}.`, `Son dosya (${nm(n - 1)}) ${hx(last.o)} konumundan arşivin sonuna kadar sürer: ${hx(len)} − ${hx(last.o)} = ${size(t, len - last.o)}.`) + checks);
}
