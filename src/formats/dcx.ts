import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { pcx } from './pcx';

const MAGIC = 0x3ade68b1;
/** The table has 1024 slots: up to 1023 page offsets and the 0 that ends them. */
const SLOTS = 1024;
const TABLE_END = 4 + SLOTS * 4;

/** Magic 0x3ADE68B1 (little-endian), a first page offset past the table, and a PCX manufacturer byte 0x0A there. */
export function dcxMatch(b: Uint8Array) {
  if (b.length < 8) return false;
  const r = reader(b, true);
  if (r.u32(0) !== MAGIC) return false;
  const first = r.u32(4);
  return first >= 12 && first <= b.length && (first === b.length || b[first] === 0x0a);
}

/** Width and height of the PCX page at `o`, from its window xmin, ymin, xmax, ymax. */
function size(b: Uint8Array, o: number) {
  if (o + 12 > b.length || b[o] !== 0x0a) return '';
  const r = reader(b, true);
  return ` · ${r.u16(o + 8) - r.u16(o + 4) + 1} × ${r.u16(o + 10) - r.u16(o + 6) + 1} px`;
}

/** Maps a page with the PCX parser at `base`; only the last page can be cut short or have bytes past its end. */
const page = (B: Builder, base: number, prefix: string, last: boolean): Builder => ({
  t: B.t,
  group: (name) => B.group(prefix + name),
  bad: (eof) => B.bad(eof),
  bits: (spec, le) => B.bits(spec, le),
  // a page's own read order is not the container's tour
  step() {},
  short: (o) => last && B.short(base + o),
  trailing: () => last && B.trailing(),
  trait: (x) => B.trait({ ...x, o: base + x.o }),
  add: (o, n, k, name, val, desc) => B.add(base + o, n, k, name, val, desc),
});

export function dcx(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  B.group(t('Header', 'Başlık'));
  if (b.length < 4) {
    B.add(0, b.length, 'sig', t('Magic', 'Sihirli sayı'), t('cut', 'kesik'));
    return B.short(b.length);
  }
  B.add(0, 4, 'sig', t('Magic', 'Sihirli sayı'), hx(r.u32(0)), t('0x3ADE68B1 stored little-endian (B1 68 DE 3A); marks a multi-page PCX file.', 'Little-endian saklanan 0x3ADE68B1 (B1 68 DE 3A); çok sayfalı PCX dosyasını işaretler.'));

  B.group(t('Page table', 'Sayfa tablosu'));
  const pages: { i: number; o: number }[] = [];
  let p = 4;
  let ended = false;
  let past = false;
  let i = 0;
  while (p + 4 <= b.length && p < TABLE_END) {
    const o = r.u32(p);
    if (!o) {
      p = B.add(p, 4, 'hdr', t('End of table', 'Tablo sonu'), '0', t('A zero offset ends the list of pages.', 'Sıfır ofset sayfa listesini bitirir.'));
      ended = true;
      break;
    }
    i++;
    B.add(p, 4, 'len', t(`Page ${i} offset`, `Sayfa ${i} ofseti`), hx(o) + size(b, o), t('Where this page’s PCX image starts, from the start of the file.', 'Bu sayfanın PCX görüntüsünün dosya başından itibaren başladığı yer.'));
    if (o >= b.length) {
      B.bad(true);
      past = true;
    } else if (o < p + 8) B.bad();
    else pages.push({ i, o });
    p += 4;
  }
  if (!ended) {
    if (p < b.length && p < TABLE_END) B.add(p, b.length - p, 'len', t('Page offset', 'Sayfa ofseti'), t('cut', 'kesik'));
    B.short(b.length);
    return;
  }
  const tableEnd = p;
  // a page offset at or past the end: the pages it points to were cut off
  if (past) B.short(b.length);

  // pages in file order; each runs to the next page or the end of the file
  const starts = [...new Map(pages.filter((x) => x.o >= tableEnd).sort((x, y) => x.o - y.o).map((x) => [x.o, x])).values()];
  const first = starts[0]?.o ?? b.length;
  const slots = p + (((Math.min(first, TABLE_END) - p) >> 2) << 2);
  if (p < slots && b.subarray(p, slots).every((x) => !x)) {
    p = B.add(p, slots - p, 'dat', t('Unused table slots', 'Kullanılmayan tablo yuvaları'), t(`${(slots - p) / 4} × 4 byte`, `${(slots - p) / 4} × 4 byte`), t('Zero slots after the end of the table; many writers reserve all 1024.', 'Tablo sonundan sonraki sıfır yuvalar; çoğu yazıcı 1024 yuvanın hepsini ayırır.'));
  }
  if (p < first) B.add(p, first - p, 'dat', t('Unreferenced bytes', 'Başvurulmayan byte’lar'), by(first - p), t('Bytes before the first page that no table entry points to.', 'İlk sayfadan önce hiçbir tablo girdisinin göstermediği byte’lar.'));

  starts.forEach(({ i, o }, k) => {
    const next = starts[k + 1]?.o;
    pcx(b.subarray(o, next ?? b.length), page(B, o, t(`Page ${i} · `, `Sayfa ${i} · `), next === undefined));
  });
}
