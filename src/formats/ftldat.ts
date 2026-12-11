import { by, hx, reader } from '../core/bytes';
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
  if (n === undefined) return B.short(b.length);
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
