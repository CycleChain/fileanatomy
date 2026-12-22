import { by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';
import { size as bytes } from '../core/model';
import { nums } from './bmp';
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
  bad: (how) => B.bad(how),
  partial: (say) => B.partial(say),
  bits: (spec, le) => B.bits(spec, le),
  // a page's own read order is not the container's tour
  step() {},
  short: (o) => last && B.short(base + o),
  trailing: () => last && B.trailing(),
  trait: (x) => B.trait({ ...x, o: base + x.o }),
  add: (o, n, k, name, val, desc) => B.add(base + o, n, k, name, val, desc),
});

/** The read-order tour: the magic, the offset table up to its 0, then each page in table order from its PCX header. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const num = nums(t);
  const len = b.length;
  if (len < 4) return B.step(0, len, t(`The file is only ${bytes(t, len)}: the 4-byte magic does not fit, so there is nothing to read.`, `Dosya yalnızca ${bytes(t, len)}: 4 byte’lık sihirli sayı sığmıyor; okunacak bir şey yok.`));
  B.step(0, 4, r.u32(0) === MAGIC
    ? t('Read the magic at 0x0: B1 68 DE 3A, 0x3ADE68B1 stored little-endian, marks a DCX file, a list of PCX pages.', '0x0 konumundaki sihirli sayıyı oku: B1 68 DE 3A, little-endian saklanan 0x3ADE68B1; PCX sayfalarından oluşan bir DCX dosyasını işaretler.')
    : t(`Read the magic at 0x0: ${hx(r.u32(0))}, not the 0x3ADE68B1 a DCX file starts with.`, `0x0 konumundaki sihirli sayıyı oku: ${hx(r.u32(0))}; bir DCX dosyasının başladığı 0x3ADE68B1 değil.`));

  const offs: number[] = [];
  let p = 4;
  while (p + 4 <= len && p < TABLE_END && r.u32(p)) offs.push(r.u32(p)), p += 4;
  const k = offs.length;
  const ended = p + 4 <= len && p < TABLE_END;
  const list = offs.slice(0, 4).map(hx).join(', ') + (k > 4 ? t(` … and ${num(k - 4)} more`, ` … ve ${num(k - 4)} tane daha`) : '');
  if (k) B.step(4, k * 4, t(`Read the page table from 0x4: ${num(k)} offset${k === 1 ? '' : 's'} of 4 bytes, one per page in page order: ${list}.`, `0x4 konumundan sayfa tablosunu oku: sayfa sırasıyla her sayfa için bir tane, 4 byte’lık ${num(k)} ofset: ${list}.`));
  if (!ended) return B.step(p >= TABLE_END ? TABLE_END - 4 : Math.min(p, len - 1), p >= TABLE_END ? 4 : Math.max(1, Math.min(4, len - p)), p >= TABLE_END
    ? t(`No 0 ends the table in its 1024 slots, up to ${hx(TABLE_END)}: the format allows at most 1023 pages, so the table is broken and its pages are not read.`, `Tablo ${hx(TABLE_END)} konumuna kadarki 1024 yuvasında bir 0 ile bitmiyor: biçim en fazla 1023 sayfaya izin verir; tablo bozuk, sayfaları okunmaz.`)
    : t(`The file ends at ${hx(len)}, inside the table, before the 0 that ends it: the pages are cut off.`, `Dosya ${hx(len)} konumunda, tablonun içinde, onu bitiren 0’dan önce bitiyor: sayfalar kesik.`));
  const tableEnd = p + 4;
  const starts = [...new Set(offs.filter((o) => o >= tableEnd && o < len))].sort((x, y) => x - y);
  const first = starts[0] ?? len;
  const slots = tableEnd + (((Math.min(first, TABLE_END) - tableEnd) >> 2) << 2);
  const unused = tableEnd < slots && b.subarray(tableEnd, slots).every((x) => !x) ? (slots - tableEnd) / 4 : 0;
  B.step(p, 4, (k
    ? t(`The 0 at ${hx(p)} ends the table after ${num(k)} page${k === 1 ? '' : 's'}.`, `${hx(p)} konumundaki 0, tabloyu ${num(k)} sayfadan sonra bitirir.`)
    : t('The first slot at 0x4 is already 0: the table lists no pages, so there is nothing more to read.', '0x4 konumundaki ilk yuva zaten 0: tablo hiç sayfa listelemiyor; okunacak başka bir şey yok.'))
    + (unused ? t(` The ${num(unused)} zero slot${unused === 1 ? '' : 's'} after it, up to ${hx(slots)}, ${unused === 1 ? 'is' : 'are'} unused${slots === TABLE_END ? ': the writer reserved all 1024' : ''}.`, ` Ardından ${hx(slots)} konumuna kadar gelen ${num(unused)} sıfır yuva kullanılmıyor${slots === TABLE_END ? ': yazıcı 1024 yuvanın hepsini ayırmış' : ''}.`) : ''));

  const name = (o: number) => offs.indexOf(o) + 1;
  // a page runs to the next page start in the file, or the end of the file
  const end = (o: number) => starts.find((x) => x > o) ?? len;
  const upTo = (e: number) => e === len ? t('the end of the file', 'dosyanın sonuna') : t(`${hx(e)}, where page ${name(e)} starts`, `${name(e)}. sayfanın başladığı ${hx(e)} konumuna`);
  const bad = (i: number, o: number) => o === len
    ? t(`Page ${i + 1}’s offset, ${hx(o)}, is the end of the file: the page is missing.`, `${i + 1}. sayfanın ofseti, ${hx(o)}, tam dosyanın sonunu gösteriyor: sayfa eksik.`)
    : o > len ? t(`Page ${i + 1}’s offset, ${hx(o)}, is past the end of the file at ${hx(len)}: the page is missing.`, `${i + 1}. sayfanın ofseti, ${hx(o)}, dosyanın ${hx(len)} konumundaki sonundan ötede: sayfa eksik.`)
    : o < tableEnd ? t(`Page ${i + 1}’s offset, ${hx(o)}, points into the magic and the table, which end at ${hx(tableEnd)}: there is no page there.`, `${i + 1}. sayfanın ofseti, ${hx(o)}, ${hx(tableEnd)} konumunda biten sihirli sayının ve tablonun içini gösteriyor: orada sayfa yok.`)
    : '';
  /** Version, depth and size from the PCX header at `o`, or why there is none. */
  const head = (o: number, e: number) => {
    if (e - o < 128) return t(` Only ${bytes(t, e - o)} ${e - o === 1 ? 'is' : 'are'} left up to ${upTo(e)}, less than the 128-byte PCX header.`, ` ${upTo(e)} kadar yalnızca ${bytes(t, e - o)} kalıyor; 128 byte’lık PCX başlığından az.`);
    if (b[o] !== 0x0a) return t(` Its first byte is ${hx(b[o]!)}, not the 0x0A a PCX header starts with.`, ` İlk byte’ı ${hx(b[o]!)}; bir PCX başlığının başladığı 0x0A değil.`);
    const [w, h] = [r.u16(o + 8) - r.u16(o + 4) + 1, r.u16(o + 10) - r.u16(o + 6) + 1];
    return t(` 0x0A, version ${b[o + 1]}, encoding ${b[o + 2]}, ${b[o + 3]} bit${b[o + 3] === 1 ? '' : 's'} per pixel in ${b[o + 65]} plane${b[o + 65] === 1 ? '' : 's'}, `, ` 0x0A, sürüm ${b[o + 1]}, kodlama ${b[o + 2]}, ${b[o + 65]} düzlemde piksel başına ${b[o + 3]} bit, `)
      + (w > 0 && h > 0 ? t(`${num(w)} × ${num(h)} px from its window.`, `penceresine göre ${num(w)} × ${num(h)} px.`) : t('and a window with no pixels.', 'pikselsiz bir pencere.'));
  };
  const ok = (o: number) => !bad(0, o) && end(o) - o >= 128 && b[o] === 0x0a;

  // the first page in table order, header, scan lines and palette
  const o = offs[0];
  if (o === undefined) return;
  if (bad(0, o)) B.step(4, 4, bad(0, o));
  else {
    const e = end(o);
    B.step(o, Math.min(128, e - o), t(`Go to page 1 at ${hx(o)}, the first offset in the table, and read its 128-byte PCX header:`, `Tablodaki ilk ofset olan ${hx(o)} konumundaki 1. sayfaya git ve 128 byte’lık PCX başlığını oku:`) + head(o, e));
    if (ok(o)) {
      const [h, planes, bpl] = [r.u16(o + 10) - r.u16(o + 6) + 1, b[o + 65]!, r.u16(o + 66)];
      const vga = b[o + 3] === 8 && planes === 1 && e - o >= 128 + 769 && b[e - 769] === 0x0c;
      const d = vga ? e - 769 : e;
      if (d > o + 128) B.step(o + 128, d - o - 128, (h > 0
        ? t(`Its scan lines follow at ${hx(o + 128)}: ${num(h)} line${h === 1 ? '' : 's'} of ${planes} plane${planes === 1 ? '' : 's'} × ${bytes(t, bpl)} decode to ${bytes(t, h * planes * bpl)}`, `Tarama satırları ${hx(o + 128)} konumunda başlar: ${planes} düzlem × ${num(bpl)} byte’lık ${num(h)} satır ${bytes(t, h * planes * bpl)} olarak çözülür`)
        : t(`The page has no rows, yet bytes follow its header at ${hx(o + 128)}`, `Sayfada satır yok, yine de başlığından sonra ${hx(o + 128)} konumunda byte’lar var`))
        + t(`; the page stores ${bytes(t, d - o - 128)} for them up to ${vga ? `the palette marker at ${hx(d)}` : upTo(e)}.`, `; sayfa bunlar için ${vga ? `${hx(d)} konumundaki palet işaretçisine` : upTo(e)} kadar ${bytes(t, d - o - 128)} saklar.`));
      else B.step(o, 128, t(`No bytes follow the header before ${vga ? `the palette marker at ${hx(d)}` : upTo(e)}: the page has no scan lines.`, `Başlıktan sonra ${vga ? `${hx(d)} konumundaki palet işaretçisine` : upTo(e)} kadar byte yok: sayfada tarama satırı yok.`));
      if (vga) B.step(d, 769, t(`With 8 bits in 1 plane, the page ends with the 0x0C marker at ${hx(d)} and a 256-colour palette of 3 bytes per entry, up to ${upTo(e)}.`, `Tek düzlemde 8 bit olduğundan sayfa ${hx(d)} konumundaki 0x0C işaretçisi ve girdi başına 3 byte’lık 256 renkli paletle biter; ${upTo(e)} kadar.`));
    }
  }

  /** One step for page `i`: where it is, its header and how far it runs. */
  const one = (i: number, lastOne: boolean) => {
    const o = offs[i]!;
    if (bad(i, o)) return B.step(4 + i * 4, 4, bad(i, o));
    const e = end(o);
    B.step(o, e - o, (lastOne ? t(`Go to the last page, page ${i + 1}, at ${hx(o)}:`, `Son sayfaya, ${hx(o)} konumundaki ${i + 1}. sayfaya git:`) : t(`Go to page ${i + 1} at ${hx(o)}:`, `${hx(o)} konumundaki ${i + 1}. sayfaya git:`))
      + head(o, e) + (e - o >= 128 ? t(` The page is ${bytes(t, e - o)}, up to ${upTo(e)}.`, ` Sayfa ${upTo(e)} kadar ${bytes(t, e - o)}.`) : ''));
  };
  if (k <= 8) {
    for (let i = 1; i < k; i++) one(i, i === k - 1);
    return;
  }
  one(1, false);
  let [good, past, inside, other] = [0, 0, 0, 0];
  for (const o of offs.slice(2, -1)) {
    if (o >= len) past++;
    else if (o < tableEnd) inside++;
    else if (ok(o)) good++;
    else other++;
  }
  const parts = [
    good && t(`${num(good)} start${good === 1 ? 's' : ''} with a PCX header`, `${num(good)} tanesi bir PCX başlığıyla başlar`),
    past && t(`${num(past)} point${past === 1 ? 's' : ''} at or past the end of the file`, `${num(past)} tanesi dosyanın sonunu ya da ötesini gösterir`),
    inside && t(`${num(inside)} point${inside === 1 ? 's' : ''} into the table`, `${num(inside)} tanesi tablonun içini gösterir`),
    other && t(`${num(other)} ${other === 1 ? 'has' : 'have'} no whole PCX header`, `${num(other)} tanesinde tam bir PCX başlığı yok`),
  ].filter(Boolean).join(', ');
  B.step(12, (k - 3) * 4, t(`Read pages 3 to ${num(k - 1)} the same way, each from its offset here in the table: ${parts}.`, `3–${num(k - 1)}. sayfaları aynı şekilde, her birini tablonun bu kısmındaki ofsetinden oku: ${parts}.`));
  one(k - 1, true);
}

export function dcx(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  tour(b, B);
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
