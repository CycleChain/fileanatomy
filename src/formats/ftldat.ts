import { by, hx, reader } from '../core/bytes';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Index slots and files mapped one by one; the rest of a longer index is one field. */
const MAX_ROWS = 20_000;
/** Largest index the matcher accepts; the game's own archives hold a few thousand slots. */
const MAX_SLOTS = 1 << 16;
const MAX_PATH = 1024;

const printable = (b: Uint8Array, o: number, n: number) => {
  for (let i = o; i < o + n; i++) if (b[i]! < 0x20 || b[i]! > 0x7e) return false;
  return true;
};

/** No magic: a small index that fits the file, every used slot past the index, and a first entry with a printable path and data inside the file. */
export function ftldatMatch(b: Uint8Array) {
  if (b.length < 16) return false;
  const r = reader(b, true);
  const n = r.u32(0);
  const end = 4 + 4 * n;
  if (n < 1 || n > MAX_SLOTS || end + 8 > b.length) return false;
  let first = 0;
  for (let i = 0; i < n; i++) {
    const off = r.u32(4 + 4 * i);
    if (!off) continue;
    if (off < end || off + 8 > b.length) return false;
    first ||= off;
  }
  if (!first) return false;
  const plen = r.u32(first + 4);
  return plen >= 1 && plen <= MAX_PATH && first + 8 + plen + r.u32(first) <= b.length && printable(b, first + 8, plen);
}

export function ftldat(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const u = (o: number) => (o + 4 <= b.length ? r.u32(o) : undefined);
  const spans: [number, number][] = [];
  const add = (...a: Parameters<Builder['add']>) => (spans.push([a[0], a[0] + a[1]]), B.add(...a));
  const pathAt = (off: number) => r.utf(off + 8, Math.min(u(off + 4) ?? 0, 256));

  B.group(t('Index', 'Dizin'));
  const n = u(0);
  add(0, 4, 'len', t('Index size', 'Dizin boyutu'), n === undefined ? '' : t(`${n} slots`, `${n} yuva`), t('Number of 32-bit slots in the index that follows. The game leaves spare slots at 0 so files can be added without moving the data.', 'Ardından gelen dizindeki 32 bitlik yuva sayısı. Oyun, veriyi taşımadan dosya eklenebilsin diye boş yuvaları 0 bırakır.'));
  if (n === undefined) {
    if (b.length) B.step(0, b.length, t(`The file is ${size(t, b.length)} long, too short for the 4-byte index size.`, `Dosya ${size(t, b.length)} uzunluğunda; 4 byte’lık dizin boyutu için çok kısa.`));
    return B.short(b.length);
  }
  const end = 4 + 4 * n;
  const fit = Math.min(n, Math.floor((b.length - 4) / 4));
  if (fit < n) B.short(b.length);
  const slots: number[] = [];
  for (let i = 0; i < fit; i++) {
    const off = r.u32(4 + 4 * i);
    slots.push(off);
    if (i >= MAX_ROWS) continue;
    add(4 + 4 * i, 4, 'len', t(`Slot ${i} offset`, `Yuva ${i} ofseti`), !off ? t('empty', 'boş') : off + 8 <= b.length ? `${hx(off)} · ${pathAt(off)}` : hx(off), t('Where the entry of this slot starts, from the start of the file; 0 marks an empty slot.', 'Bu yuvanın girdisinin dosya başından itibaren başladığı yer; 0 boş yuvayı gösterir.'));
    if (off && off + 8 > b.length) B.bad(true);
    else if (off && off < end) B.bad();
  }
  if (fit > MAX_ROWS) add(4 + 4 * MAX_ROWS, (fit - MAX_ROWS) * 4, 'len', t('More slots', 'Diğer yuvalar'), t(`${fit - MAX_ROWS} slots`, `${fit - MAX_ROWS} yuva`), t(`Only the first ${MAX_ROWS} slots are mapped one by one.`, `Yalnızca ilk ${MAX_ROWS} yuva tek tek gösterilir.`));
  tour(b, B, slots, n);

  const seen = new Set<number>();
  let files = 0;
  slots.forEach((off, i) => {
    if (!off || off < end || off >= b.length || seen.has(off) || files++ >= MAX_ROWS) return;
    seen.add(off);
    const size = u(off);
    const plen = u(off + 4);
    const name = pathAt(off);
    B.group(t(`File ${i}: ${name}`, `Dosya ${i}: ${name}`));
    add(off, 4, 'len', t('Data size', 'Veri boyutu'), size === undefined ? '' : by(size), t('Length of the file data that follows the path.', 'Yoldan sonra gelen dosya verisinin uzunluğu.'));
    if (size === undefined || plen === undefined) {
      if (size !== undefined) add(off + 4, 4, 'len', t('Path length', 'Yol uzunluğu'), '');
      return B.short(b.length);
    }
    const d = off + 8 + plen;
    if (d + size > b.length) (B.bad(true), B.short(b.length));
    add(off + 4, 4, 'len', t('Path length', 'Yol uzunluğu'), by(plen), t('Length of the path in bytes; the path has no closing NUL byte.', 'Yolun byte cinsinden uzunluğu; yolun sonunda NUL byte’ı yoktur.'));
    if (d > b.length) B.bad(true);
    add(off + 8, plen, 'str', t('Path', 'Yol'), name, t('Path of the file inside the archive, with forward slashes, such as data/blueprints.xml or img/ship/x.png.', 'Dosyanın arşiv içindeki yolu, eğik çizgilerle; data/blueprints.xml ya da img/ship/x.png gibi.'));
    if (d >= b.length) return;
    const head = b.subarray(d, Math.min(d + size, d + 40, b.length));
    const text = head.length && head.every((c) => c >= 0x20 || c === 9 || c === 10 || c === 13) ? ` · "${new TextDecoder().decode(head).replace(/\s+/g, ' ')}"` : '';
    add(d, size, 'dat', t('File data', 'Dosya verisi'), by(size) + text, t('The stored file, uncompressed: XML, text, PNG images or OGG audio, read as is.', 'Saklanan dosya, sıkıştırılmamış: XML, metin, PNG görüntü ya da OGG ses, olduğu gibi okunur.'));
  });

  // bytes no slot points to: space freed by a mod manager, or data after the last file
  spans.sort((a, c) => a[0] - c[0]);
  let p = 0;
  B.group(t('Unreferenced bytes', 'Başvurulmayan byte’lar'));
  for (const [o, z] of spans) {
    if (o > p && o < b.length) B.add(p, o - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(o - p), t('Bytes between entries that no slot points to: space left by a removed or replaced file.', 'Girdiler arasında hiçbir yuvanın işaret etmediği byte’lar: silinen ya da değiştirilen bir dosyadan kalan alan.'));
    p = Math.max(p, z);
  }
  if (p < b.length) {
    B.add(p, b.length - p, 'dat', t('Trailing data', 'Sondaki veri'), by(b.length - p), t('Bytes after the last file; no slot points to them.', 'Son dosyadan sonraki byte’lar; hiçbir yuva onlara işaret etmez.'));
    B.trailing();
  }
}

/** The reader's walk: index size, slot table, then the entry each used slot points to, in slot order. */
function tour(b: Uint8Array, B: Builder, slots: number[], n: number) {
  const { t } = B;
  const r = reader(b, true);
  const L = b.length;
  const end = 4 + 4 * n;
  const fit = slots.length;
  const sl = (k: number) => (k === 1 ? '1 slot' : `${k} slots`);
  /** Whether a slot from a to z - 1 is used; whether a slot offset falls in [a, z). */
  const any = (a: number, z: number) => slots.slice(a, z).some(Boolean);
  const hit = (a: number, z: number) => slots.some((o) => o >= a && o < z);
  B.step(0, 4, !n
    ? t('Read the index size at 0, a little-endian u32: 0 slots, so there is no slot table and the archive holds no files.', '0 konumundaki dizin boyutunu oku, little-endian u32: 0 yuva; yuva tablosu yok, arşivde dosya yok.')
    : t(`Read the index size at 0, a little-endian u32: ${sl(n)} of 4 bytes, so the slot table runs from 0x4 to ${hx(end)}.`, `0 konumundaki dizin boyutunu oku, little-endian u32: 4 byte’lık ${n} yuva; yuva tablosu 0x4 ile ${hx(end)} arasındadır.`)
      + (fit ? '' : t(` The file ends at ${hx(L)}, before the first slot.`, ` Dosya ilk yuvadan önce, ${hx(L)} konumunda biter.`)));
  if (!fit) return;

  let used = 0, inIdx = 0, past = 0, dup = 0;
  const seen = new Set<number>();
  const ok: number[] = [];
  slots.forEach((off, i) => {
    if (!off) return;
    used++;
    if (off < end) inIdx++;
    else if (off + 8 > L) past++;
    else if (seen.has(off)) dup++;
    else (seen.add(off), ok.push(i));
  });
  const en: string[] = [], tr: string[] = [];
  if (inIdx) (en.push(`${inIdx === 1 ? 'one points' : `${inIdx} point`} inside the index itself`), tr.push(`${inIdx} tanesi dizinin içini gösterir`));
  if (past) (en.push(`${past === 1 ? 'one leaves' : `${past} leave`} no room for an 8-byte entry header before the end of the file`), tr.push(`${past} tanesinde dosya bitmeden 8 byte’lık girdi başlığına yer kalmaz`));
  if (dup) (en.push(`${dup === 1 ? 'one repeats' : `${dup} repeat`} an offset listed before`), tr.push(`${dup} tanesi daha önce geçen bir ofseti yineler`));
  B.step(4, 4 * fit, t(`Read the ${sl(fit)}, ${fit === 1 ? '' : 'each '}a u32 offset from the start of the file: ${used === fit ? 'all used' : `${used} used, ${fit - used} empty (0)`}.`, `${fit} yuvayı oku; ${fit === 1 ? '' : 'her biri '}dosya başından bir u32 ofset: ${used === fit ? 'hepsi dolu' : `${used} dolu, ${fit - used} boş (0)`}.`)
    + (fit < n ? t(` The table needs ${n} × 4 = ${4 * n} bytes up to ${hx(end)}, but the file ends at ${hx(L)}: only ${fit === 1 ? '1 slot is' : `${fit} slots are`} here.`, ` Tablo ${n} × 4 = ${4 * n} byte ile ${hx(end)} konumuna kadar sürmeli, ama dosya ${hx(L)} konumunda biter: yalnızca ${fit} yuva burada.`) : '')
    + (en.length ? t(` Of the used ones, ${en.join(', ')}, so no new entry is read from ${inIdx + past + dup === 1 ? 'it' : 'them'}.`, ` Dolu olanlardan ${tr.join(', ')}; ${inIdx + past + dup === 1 ? 'ondan' : 'onlardan'} yeni bir girdi okunmaz.`) : '')
    + (ok.length ? '' : used ? t(' No slot leads to an entry that can be read.', ' Hiçbir yuva okunabilir bir girdiye götürmez.') : t(' Every slot is empty: the archive holds no files.', ' Tüm yuvalar boş: arşivde dosya yok.')));
  if (!ok.length) return;

  const entry = (i: number) => {
    const off = slots[i]!;
    const S = r.u32(off), P = r.u32(off + 4), d = off + 8 + P;
    return { i, off, S, P, d, end: d + S };
  };
  type E = ReturnType<typeof entry>;
  const nm = (e: E) => r.utf(e.off + 8, Math.min(e.P, 256)) + (e.P > 256 ? '…' : '');
  /** The path as a hop names it: never the bytes past a cut, which are not a path. */
  const pth = (e: E) => e.d > L
    ? e.off + 8 < L ? t(`path length ${size(t, e.P)}, but the file ends ${size(t, L - e.off - 8)} into it`, `yol uzunluğu ${size(t, e.P)}, ama dosya yolun ${size(t, L - e.off - 8)}’ında biter`) : t(`path length ${size(t, e.P)}, but the file ends before the path`, `yol uzunluğu ${size(t, e.P)}, ama dosya yoldan önce biter`)
    : e.P ? t(`path “${nm(e)}”`, `yol “${nm(e)}”`) : t('no path', 'yol yok');
  const es = ok.map(entry);
  const far = es.reduce((a, e) => Math.max(a, e.end), 0);
  const cut = (e: E) => (e.end > L ? t(` The file ends at ${hx(L)}, ${size(t, e.end - L)} short.`, ` Dosya ${hx(L)} konumunda biter; ${size(t, e.end - L)} eksik.`) : '');
  const tail = (e: E) => (e.end < far ? t(` An entry of an earlier slot ends further on, at ${hx(far)}.`, ` Daha önceki bir yuvanın girdisi daha ileride, ${hx(far)} konumunda biter.`) : '')
    + (far === L ? t(' That is the end of the file.', ' Bu, dosyanın sonudur.')
      : far < L ? hit(far, L)
        ? t(` ${size(t, L - far)} follow${L - far === 1 ? 's' : ''} up to the end of the file at ${hx(L)}; a slot points into them, with no room for an entry header.`, ` Ardından dosyanın ${hx(L)} konumundaki sonuna kadar ${size(t, L - far)} gelir; bir yuva bunların içine işaret eder, ama girdi başlığına yer yok.`)
        : t(` ${size(t, L - far)} follow${L - far === 1 ? 's' : ''} up to the end of the file at ${hx(L)}; no slot points to them.`, ` Ardından dosyanın ${hx(L)} konumundaki sonuna kadar ${size(t, L - far)} gelir; hiçbir yuva onlara işaret etmez.`)
        : t(` The file ends at ${hx(L)}, ${size(t, far - L)} short.`, ` Dosya ${hx(L)} konumunda biter; ${size(t, far - L)} eksik.`));
  const has = (e: E) => e.S > 0 && e.d < L;
  const data = (e: E, last: boolean) => (has(e) ? B.step(e.d, e.S, t(`Its ${size(t, e.S)} of data run${e.S === 1 ? 's' : ''} from ${hx(e.off + 8)} + ${e.P} = ${hx(e.d)} to ${hx(e.end)}.`, `${size(t, e.S)}’lık verisi ${hx(e.off + 8)} + ${e.P} = ${hx(e.d)} konumundan ${hx(e.end)} konumuna kadar uzanır.`) + (last ? tail(e) : cut(e))) : undefined);
  const hop = (p: E, e: E, last: boolean) => {
    const gap = hit(p.end, e.off) ? '' : t(' (no slot points to the bytes between)', ' (aradaki byte’lara hiçbir yuva işaret etmez)');
    const skip = last ? any(e.i + 1, fit) : any(p.i + 1, e.i);
    const rel = e.off === p.end ? t('right there', 'tam oraya') : e.off > p.end ? t(`${size(t, e.off - p.end)} further on, to ${hx(e.off)}${gap}`, `${size(t, e.off - p.end)} ileride, ${hx(e.off)} konumuna${gap}`) : t(`back to ${hx(e.off)}, before that end`, `geride, ${hx(e.off)} konumuna, o bitişten önceye`);
    const body = t(`${p === es[0] ? 'The first entry' : 'The entry before'} ends at ${hx(p.d)} + ${p.S} = ${hx(p.end)}. The ${last ? 'last' : 'next'} ${skip ? 'slot that leads to a new entry' : 'used slot'}, slot ${e.i}, points ${rel}: data size ${size(t, e.S)}, ${pth(e)}.`,
      `${p === es[0] ? 'İlk girdi' : 'Önceki girdi'} ${hx(p.d)} + ${p.S} = ${hx(p.end)} konumunda biter. ${skip ? `Yeni bir girdiye götüren ${last ? 'son' : 'sonraki'} yuva` : `${last ? 'Son' : 'Sonraki'} dolu yuva`}, ${e.i}. yuva, ${rel} işaret eder: veri boyutu ${size(t, e.S)}, ${pth(e)}.`);
    B.step(e.off, 8 + e.P, body + (last && !has(e) ? tail(e) : ''));
    if (last) data(e, true);
  };

  const e = es[0]!;
  const c = es.length;
  B.step(4 + 4 * e.i, 4, t(`The first ${any(0, e.i) ? 'slot that leads to an entry' : 'used slot'}, slot ${e.i}, holds ${hx(e.off)}: the first entry starts there.`, `${any(0, e.i) ? 'Bir girdiye götüren ilk yuva' : 'İlk dolu yuva'}, ${e.i}. yuva, ${hx(e.off)} değerini tutar: ilk girdi orada başlar.`));
  B.step(e.off, 4, t(`Read the data size at ${hx(e.off)}: ${size(t, e.S)}.`, `${hx(e.off)} konumundaki veri boyutunu oku: ${size(t, e.S)}.`));
  B.step(e.off + 4, 4, t(`Read the path length at ${hx(e.off + 4)}: ${size(t, e.P)}; the path has no closing zero byte.`, `${hx(e.off + 4)} konumundaki yol uzunluğunu oku: ${size(t, e.P)}; yolun sonunda sıfır byte’ı yoktur.`)
    + (e.P ? '' : t(' The entry has no path.', ' Girdinin yolu yok.'))
    + (e.d > L && e.off + 8 === L ? t(' The file ends right after it: the path is missing and no data follows.', ' Dosya hemen ardından biter: yol eksik, ardından veri gelmez.') : ''));
  if (e.d > L) return void (e.off + 8 < L && B.step(e.off + 8, e.P, t(`Read the path from ${hx(e.off + 8)}: it should be ${size(t, e.P)}, but only ${size(t, L - e.off - 8)} are left, so the path is cut and no data follows.`, `${hx(e.off + 8)} konumundan yolu oku: ${size(t, e.P)} olmalı, ama yalnızca ${size(t, L - e.off - 8)} kalmış; yol kesik, ardından veri gelmez.`)));
  const nodata = !e.S ? t(` The data size is 0, so the entry ends at ${hx(e.d)}.`, ` Veri boyutu 0; girdi ${hx(e.d)} konumunda biter.`)
    : e.d === L ? t(` The file ends right after it, so none of the ${size(t, e.S)} of data are here.`, ` Dosya hemen ardından biter; ${size(t, e.S)} verinin hiçbiri burada değil.`) : '';
  if (e.P) B.step(e.off + 8, e.P, t(`Read the path, ${size(t, e.P)} from ${hx(e.off + 8)}: “${nm(e)}”.`, `${hx(e.off + 8)} konumundan ${size(t, e.P)}’lık yolu oku: “${nm(e)}”.`) + nodata + (!e.S && c === 1 ? tail(e) : ''));
  data(e, c === 1);
  if (!has(e) && !e.P && c === 1) B.step(e.off, 8, (nodata + tail(e)).trim());
  if (c === 1) return;
  hop(e, es[1]!, c === 2);
  if (c > 3) {
    const m = es.slice(2, -1), m0 = m[0]!;
    const span = Math.max(8, Math.min(L, m.reduce((a, x) => Math.max(a, x.end), 0)) - m0.off);
    B.step(m0.off, span, m.length === 1
      ? t(`Read the next entry, slot ${m0.i}, the same way: ${pth(m0)}, ${size(t, m0.S)} of data.`, `Sonraki girdiyi, ${m0.i}. yuvanınkini, aynı şekilde oku: ${pth(m0)}, ${size(t, m0.S)} veri.`)
      : t(`Read the next ${m.length} entries, slots ${m0.i} to ${m.at(-1)!.i}, the same way: each is a data size, a path length, the path and the data.`, `Sonraki ${m.length} girdiyi, ${m0.i}. yuvadan ${m.at(-1)!.i}. yuvaya kadar, aynı şekilde oku: her biri bir veri boyutu, bir yol uzunluğu, yol ve veriden oluşur.`));
  }
  if (c > 2) hop(es[c - 2]!, es[c - 1]!, true);
}
