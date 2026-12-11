import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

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
