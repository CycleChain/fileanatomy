import { H2, at, by, crc32, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const MAX_CHUNKS = 20_000;
/** Partition entries the tour names one by one before it summarises the rest. */
const SHOW = 6;
/** The tour computes a data fork CRC-32 only up to this size. */
const CK_MAX = 16 << 20;

/** UDIF: the 512-byte "koly" trailer at the very end of the file. */
export const dmgMatch = (b: Uint8Array) => b.length >= 512 && at(b, b.length - 512, 'koly') && ((b[b.length - 508]! << 24) | (b[b.length - 507]! << 16) | (b[b.length - 506]! << 8) | b[b.length - 505]!) === 4;

const CHUNK = (t: T): Record<number, string> => ({
  0: t('zero fill', 'sıfır doldurma'), 1: t('raw', 'ham'), 2: t('ignored (free space)', 'yok sayılan (boş alan)'),
  0x80000004: 'ADC', 0x80000005: 'zlib', 0x80000006: 'bzip2', 0x80000007: 'LZFSE', 0x80000008: 'LZMA',
  0x7ffffffe: t('comment', 'yorum'), 0xffffffff: t('end', 'son'),
});
const VARIANT: Record<number, string> = { 1: 'device image', 2: 'partition image' };

interface Chunk {
  type: number;
  sector: number;
  sectors: number;
  off: number;
  len: number;
  part: string;
}

/** A base64 Data string decoded to a "mish" chunk table, or null when it is not one. */
function mish(data: string): Uint8Array | null {
  try {
    const m = Uint8Array.from(atob(data.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
    return m.length >= 204 && at(m, 0, 'mish') ? m : null;
  } catch {
    return null;
  }
}

/** The blkx entries of the XML property list: each partition's name and its chunk table (a base64 "mish" block). */
function chunks(xml: string): Chunk[] {
  const out: Chunk[] = [];
  const blkx = /<key>blkx<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(xml)?.[1] ?? '';
  for (const d of blkx.match(/<dict>[\s\S]*?<\/dict>/g) ?? []) {
    const name = /<key>(?:CFName|Name)<\/key>\s*<string>([^<]*)<\/string>/.exec(d)?.[1] ?? '?';
    const data = /<key>Data<\/key>\s*<data>([^<]*)<\/data>/.exec(d)?.[1];
    const m = data ? mish(data) : null;
    if (!m) continue;
    const r = reader(m, false);
    const first = Number(r.big(8));
    const base = Number(r.big(24));
    const n = r.u32(200);
    for (let i = 0; i < n && 204 + 40 * (i + 1) <= m.length && out.length < MAX_CHUNKS; i++) {
      const o = 204 + 40 * i;
      out.push({ type: r.u32(o), sector: first + Number(r.big(o + 8)), sectors: Number(r.big(o + 16)), off: base + Number(r.big(o + 24)), len: Number(r.big(o + 32)), part: name.replace(/&amp;/g, '&') });
    }
  }
  return out;
}

interface Run {
  e: number;
  type: number;
  a: number;
  secs: number;
  base: number;
  off: number;
  len: number;
}

/** Whether each checksum matches; absent when it was not checked. */
interface Checks {
  data?: boolean;
  master?: boolean;
}

/** Records how a UDIF reader walks the image: the koly trailer at the end, the XML property list it names, each partition's mish table, the chunks in the data fork, then the checksums, whose results go to `ok`. */
function tour(b: Uint8Array, B: Builder, ok: Checks = {}) {
  const { t } = B;
  const len = b.length;
  const k = len - 512;
  const num = (x: number) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  if (k < 0) return B.step(0, len, t(`The file is only ${size(t, len)} long. A UDIF image ends in a 512-byte koly trailer, so there is no trailer to read.`, `Dosya yalnızca ${size(t, len)}. UDIF kalıbı 512 byte’lık bir koly kapanışıyla biter; okunacak kapanış yok.`));
  if (!at(b, k, 'koly')) return B.step(k, 4, t(`Start at the end: the trailer should be the last 512 bytes, at ${num(len)} − 512 = ${hx(k)}. They do not start with “koly”: the file is cut or not a UDIF image, so there is nothing to follow.`, `Sondan başla: kapanış son 512 byte olmalı, yani ${num(len)} − 512 = ${hx(k)} konumunda. Bu byte’lar “koly” ile başlamıyor: dosya kesik ya da UDIF kalıbı değil; izlenecek bir şey yok.`));
  const r = reader(b, false);
  const u = (o: number) => r.u32(k + o);
  const q = (o: number) => Number(r.big(k + o));
  const C = CHUNK(t);
  const [v, hs, fl, dfo, dfl, rso, rsl, sn, sc, xo, xl, vr, secs] = [u(4), u(8), u(12), q(24), q(32), q(40), q(48), u(56), u(60), q(216), q(224), u(488), q(492)];
  const dfe = dfo + dfl;
  B.step(k, 4, t(`Start at the end: the trailer is the last 512 bytes, at ${num(len)} − 512 = ${hx(k)}. It starts with “koly”, the UDIF signature.`, `Sondan başla: kapanış son 512 byte, yani ${num(len)} − 512 = ${hx(k)} konumunda. “koly” ile başlıyor; bu UDIF imzası.`));
  B.step(k + 4, 8, t(`Version ${v}, header size ${size(t, hs)}`, `Sürüm ${v}, başlık boyutu ${size(t, hs)}`) + (v === 4 && hs === 512 ? t(': the values UDIF uses.', ': UDIF’in kullandığı değerler.') : t('; UDIF uses version 4 and 512 bytes.', '; UDIF sürüm 4 ve 512 byte kullanır.')));
  B.step(k + 12, 4, t(`Flags ${hx(fl)}: bit 0, flattened, is ${fl & 1 ? 'set: the image is one self-contained file, with no separate resource fork' : 'clear: the resources may live in a separate resource fork'}.`, `Bayraklar ${hx(fl)}: 0. bit (düzleştirilmiş) ${fl & 1 ? 'açık: kalıp kendi içinde bütün tek bir dosya, ayrı bir kaynak çatalı yok' : 'kapalı: kaynaklar ayrı bir kaynak çatalında olabilir'}.`)
    + (fl & 4 ? t(' Bit 2, internet-enabled, is set too.', ' 2. bit (internet etkin) de açık.') : ''));
  B.step(k + 24, 16, t(`Read the data fork offset and length, ${hx(dfo)} and ${size(t, dfl)}: the chunks lie between ${hx(dfo)} and ${hx(dfe)}.`, `Veri çatalının konumunu ve uzunluğunu oku, ${hx(dfo)} ve ${size(t, dfl)}: parçalar ${hx(dfo)} ile ${hx(dfe)} arasında.`)
    + (dfe > k ? t(` That runs past the trailer at ${hx(k)}: the data fork is cut.`, ` Bu, ${hx(k)} konumundaki kapanışı aşıyor: veri çatalı kesik.`) : ''));
  B.step(k + 40, 16, rso || rsl
    ? t(`The resource fork is at ${hx(rso)}, ${size(t, rsl)}. This walk follows the XML property list instead.`, `Kaynak çatalı ${hx(rso)} konumunda, ${size(t, rsl)}. Bu okuma onun yerine XML özellik listesini izler.`)
    : t('The resource fork offset and length are both 0: there is no resource fork.', 'Kaynak çatalının konumu ve uzunluğu 0: kaynak çatalı yok.'));
  B.step(k + 56, 24, !sn && !sc
    ? t('Segment number and count are 0: the image is not segmented, so it is all in this one file.', 'Bölüt numarası ve sayısı 0: kalıp bölütlü değil; tamamı bu tek dosyada.')
    : sc <= 1
    ? t(`Segment ${sn} of ${sc}: the whole image is in this one file.`, `Bölüt ${sn}/${sc}: kalıbın tamamı bu tek dosyada.`)
    : t(`Segment ${sn} of ${sc}: the image is split across ${num(sc)} files, and this walk reads only this one.`, `Bölüt ${sn}/${sc}: kalıp ${num(sc)} dosyaya bölünmüş; bu okuma yalnızca bu dosyayı okur.`));
  const vn = vr === 1 ? t('device image', 'aygıt kalıbı') : vr === 2 ? t('partition image', 'bölüm kalıbı') : t('not one the format names', 'biçimin adlandırdığı bir tür değil');
  B.step(k + 488, 12, t(`Image variant ${vr} (${vn}). Sector count ${num(secs)}: the expanded disk is ${num(secs)} × 512 = ${size(t, secs * 512)}.`, `Kalıp türü ${vr} (${vn}). Sektör sayısı ${num(secs)}: açılmış disk ${num(secs)} × 512 = ${size(t, secs * 512)}.`));
  const xe = xo + xl;
  const xs = t(`The XML offset and length are ${hx(xo)} and ${size(t, xl)}`, `XML konumu ve uzunluğu ${hx(xo)} ve ${size(t, xl)}`);
  if (!xl) return B.step(k + 216, 16, xs + t(': there is no property list, so there is no chunk table to follow.', ': özellik listesi yok, izlenecek parça tablosu da yok.'));
  B.step(k + 216, 16, xs + t(`: ${hx(xo)} + ${num(xl)} = ${hx(xe)}`, `: ${hx(xo)} + ${num(xl)} = ${hx(xe)}`) + (xe === k ? t(', where the trailer starts.', '; kapanış orada başlıyor.') : xe > k ? t(`. That runs past the trailer at ${hx(k)}: the property list is cut, so its chunk tables cannot be read.`, `. Bu, ${hx(k)} konumundaki kapanışı aşıyor: özellik listesi kesik, parça tabloları okunamaz.`) : '.'));
  if (xe > k) return;

  // latin1 keeps one character per byte, so string indexes are file offsets
  const x = new TextDecoder('latin1').decode(b.subarray(xo, xe));
  const bx = /<key>blkx<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(x);
  const open = t(`Follow the XML offset to ${hx(xo)} and parse the property list.`, `XML konumunu izleyerek ${hx(xo)} konumuna git ve özellik listesini ayrıştır.`);
  if (!bx) return B.step(xo, xl, open + t(' It has no blkx array: there is no chunk table to follow.', ' Listede blkx dizisi yok: izlenecek parça tablosu yok.'));
  B.step(xo, xl, open);
  const ax = xo + bx.index + bx[0].length - bx[1]!.length - '</array>'.length;
  const dicts = [...bx[1]!.matchAll(/<dict>[\s\S]*?<\/dict>/g)];
  B.step(xo + bx.index, 15, t(`Find the key blkx at ${hx(xo + bx.index)}: its array lists ${num(dicts.length)} entr${dicts.length === 1 ? 'y' : 'ies'}, one per partition.`, `${hx(xo + bx.index)} konumunda blkx anahtarını bul: dizisinde her bölüm için bir tane olmak üzere ${num(dicts.length)} kayıt var.`));
  if (!dicts.length) return;

  // first and last chunk with data, their count and bytes: every chunk is counted, however many there are
  let f: Run | undefined;
  let l: Run | undefined;
  let nr = 0;
  let total = 0;
  const sums: number[] = [];
  let crcs = true;
  let holes = 0;
  for (const [e, dm] of dicts.entries()) {
    const d = dm[0];
    const at0 = ax + dm.index!;
    const nm = /<key>(?:CFName|Name)<\/key>\s*<string>([^<]*)<\/string>/.exec(d);
    const name = nm ? `“${new TextDecoder().decode(b.subarray(at0 + nm.index + nm[0].length - nm[1]!.length - '</string>'.length, at0 + nm.index + nm[0].length - '</string>'.length)).replace(/&amp;/g, '&').trim()}”` : t('with no name', 'adsız');
    const dd = /<key>Data<\/key>\s*<data>([^<]*)<\/data>/.exec(d);
    const head = t(`Entry ${e}, ${name}`, `${e}. kayıt, ${name}`);
    const m = dd ? mish(dd[1]!) : null;
    const show = e < SHOW;
    if (!m) {
      crcs = false;
      if (show) dd
        ? B.step(at0 + dd.index + dd[0].length - dd[1]!.length - '</data>'.length, dd[1]!.length, head + t(': its Data does not decode to a mish table, so it is skipped.', ': Data’sı bir mish tablosuna çözülmüyor; kayıt geçilir.'))
        : B.step(at0, d.length, head + t(', has no Data: skip it.', ', Data içermiyor: geç.'));
      continue;
    }
    const mr = reader(m, false);
    const [first, cnt, base, nc] = [Number(mr.big(8)), Number(mr.big(16)), Number(mr.big(24)), mr.u32(200)];
    const fit = Math.min(nc, Math.floor((m.length - 204) / 40));
    const kinds = new Map<number, number>();
    for (let i = 0; i < fit; i++) {
      const o = 204 + 40 * i;
      const c = { e, type: mr.u32(o), a: first + Number(mr.big(o + 8)), secs: Number(mr.big(o + 16)), base, off: Number(mr.big(o + 24)), len: Number(mr.big(o + 32)) };
      kinds.set(c.type, (kinds.get(c.type) ?? 0) + 1);
      if (c.type === 0 || c.type === 2) holes++;
      else if (c.len > 0 && c.type !== 0xffffffff && c.type !== 0x7ffffffe) {
        f ??= c;
        l = c;
        nr++;
        total += c.len;
      }
    }
    const ct = mr.u32(64);
    const cb = mr.u32(68);
    if (ct === 2 && cb === 32) sums.push(mr.u32(72));
    else crcs = false;
    if (!show) continue;
    const list = [...kinds].map(([ty, n]) => `${num(n)} ${C[ty] ?? hx(ty)}`).join(', ');
    B.step(at0 + dd!.index + dd![0].length - dd![1]!.length - '</data>'.length, dd![1]!.length, head + t(
      `: decode the base64 Data into a mish table of ${size(t, m.length)}. It covers ${cnt > 1 ? `sectors ${num(first)}–${num(first + cnt - 1)}` : cnt ? `sector ${num(first)}` : 'no sectors'} and lists ${num(nc)} chunk${nc === 1 ? '' : 's'}`,
      `: base64 Data’yı ${size(t, m.length)}’lık bir mish tablosuna çöz. Tablo ${cnt > 1 ? `${num(first)}–${num(first + cnt - 1)}. sektörleri` : cnt ? `${num(first)}. sektörü` : 'hiçbir sektörü'} kapsıyor ve ${num(nc)} parça listeliyor`,
    ) + (list ? `: ${list}.` : '.') + (fit < nc ? t(` Only ${num(fit)} of them fit in the table.`, ` Bunların yalnızca ${num(fit)} tanesi tabloya sığıyor.`) : ''));
  }
  if (dicts.length > SHOW) {
    const o = ax + dicts[SHOW]!.index!;
    B.step(o, ax + bx[1]!.length - o, t(`Read the other ${num(dicts.length - SHOW)} entries the same way.`, `Kalan ${num(dicts.length - SHOW)} kaydı da aynı biçimde oku.`));
  }

  const secText = (c: Run) => c.secs === 1 ? t(`sector ${num(c.a)}`, `${num(c.a)}. sektörü`) : t(`sectors ${num(c.a)}–${num(c.a + c.secs - 1)}`, `${num(c.a)}–${num(c.a + c.secs - 1)}. sektörleri`);
  const of = (c: Run) => c.type === 1 ? t('raw data', 'ham veri') : t(C[c.type] ?? hx(c.type), `${C[c.type] ?? hx(c.type)} verisi`);
  const where = (c: Run) => dfo + c.base + c.off;
  /** A chunk outside the file is told on the data fork fields, which named where the chunks should be. */
  const stepAt = (c: Run, say: string) => where(c) < k
    ? B.step(where(c), c.len, say + (where(c) + c.len > k ? t(` It runs past the trailer at ${hx(k)}, so it is cut.`, ` Parça ${hx(k)} konumundaki kapanışı aşıyor; kesik.`) : ''))
    : B.step(k + 24, 16, say + t(` That is not before the trailer at ${hx(k)}: the chunk is missing.`, ` Bu, ${hx(k)} konumundaki kapanıştan önce değil: parça eksik.`));
  if (!f) B.step(k + 24, 16, t('No chunk holds bytes in the data fork: every sector is zero fill or free space.', 'Hiçbir parçanın veri çatalında byte’ı yok: her sektör sıfır doldurma ya da boş alan.'));
  else {
    const o = where(f);
    // only the chunk's own bytes before the trailer count towards a signature
    const h = o < k ? b.subarray(o, Math.min(o + f.len, k)) : new Uint8Array();
    const hex = Array.from(h.subarray(0, 4), (y) => H2[y]).join(' ');
    const [b0, b1] = [h[0] ?? 0, h[1] ?? 0];
    const magic = f.type === 1 ? t(' Raw: they are copied to the disk as they are.', ' Ham: diske olduğu gibi kopyalanır.')
      : !hex ? ''
      : f.type === 0x80000005 ? (h.length > 1 && (b0 & 15) === 8 && ((b0 << 8) | b1) % 31 === 0 ? t(` They start ${hex}, a zlib header.`, ` İlk byte’ları ${hex}: bir zlib başlığı.`) : t(` They start ${hex}, which is not a zlib header.`, ` İlk byte’ları ${hex}; bu bir zlib başlığı değil.`))
      : f.type === 0x80000006 && at(h, 0, 'BZh') ? t(` They start ${hex}, “BZh”, the bzip2 signature.`, ` İlk byte’ları ${hex}: “BZh”, bzip2 imzası.`)
      : f.type === 0x80000007 && at(h, 0, 'bvx') && '-12n$'.includes(String.fromCharCode(h[3] ?? 0)) ? t(` They start ${hex}, “bvx${String.fromCharCode(h[3]!)}”, an LZFSE block magic.`, ` İlk byte’ları ${hex}: “bvx${String.fromCharCode(h[3]!)}”, bir LZFSE blok imzası.`)
      : f.type === 0x80000008 && at(h, 0, '\xfd7zXZ\0') ? t(` They start ${hex}, the xz stream signature.`, ` İlk byte’ları ${hex}: xz akışı imzası.`)
      : t(` They start ${hex}.`, ` İlk byte’ları ${hex}.`);
    stepAt(f, t(
      `Jump to the first chunk with data, in entry ${f.e}: data fork ${hx(dfo)} + table base ${hx(f.base)} + chunk offset ${hx(f.off)} = ${hx(o)}. Its ${size(t, f.len)} of ${of(f)} ${f.type === 1 ? 'fill' : 'expand to'} ${secText(f)}, ${size(t, f.secs * 512)}.`,
      `${f.e}. kayıtta verisi olan ilk parçaya atla: veri çatalı ${hx(dfo)} + tablo tabanı ${hx(f.base)} + parça konumu ${hx(f.off)} = ${hx(o)}. ${size(t, f.len)}’lık ${of(f)}${f.type === 1 ? '' : ' açılınca'} ${secText(f)}, ${size(t, f.secs * 512)}’ı doldurur.`,
    ) + magic);
  }
  if (l && nr > 1) {
    const e = where(l) + l.len;
    stepAt(l, t(
      `Read the other ${nr === 2 ? 'chunk' : `${num(nr - 1)} chunks`} with data the same way, in table order: ${size(t, total)} in all. The last is at ${hx(where(l))}, ${size(t, l.len)} of ${of(l)} for ${secText(l)}, and ends at ${hx(e)}${e === dfe ? ', the end of the data fork' : ''}.`,
      `Verisi olan diğer ${nr === 2 ? '' : `${num(nr - 1)} `}parçayı da tablo sırasıyla aynı biçimde oku: toplam ${size(t, total)}. Sonuncusu ${hx(where(l))} konumunda: ${size(t, l.len)}’lık ${of(l)} ${secText(l)} doldurur ve ${hx(e)} konumunda${e === dfe ? ', veri çatalının sonunda' : ''} bitiyor.`,
    ) + (holes ? t(` ${num(holes)} zero-fill or ignored chunk${holes === 1 ? ' has' : 's have'} no bytes in the data fork.`, ` ${num(holes)} sıfır doldurma ya da yok sayılan parçanın veri çatalında byte’ı yok.`) : ''));
  }

  const [dt, db, ds] = [u(80), u(84), u(88)];
  const dh = t(`The data checksum, CRC-32 ${hx(ds)}`, `Veri sağlaması, CRC-32 ${hx(ds)}`);
  B.step(k + 80, 136, dt === 0 ? t('No data checksum is set (type 0).', 'Veri sağlaması ayarlanmamış (tür 0).')
    : dt !== 2 || db !== 32 ? t(`The data checksum has type ${dt}, ${db} bits, not the CRC-32 this walk checks.`, `Veri sağlamasının türü ${dt}, ${db} bit; bu okumanın denetlediği CRC-32 değil.`)
    : dfe > k ? dh + t(', covers the data fork, which is cut here: it cannot be checked.', ', veri çatalını kapsıyor; çatal burada kesik, denetlenemez.')
    : dfl > CK_MAX ? dh + t(`, covers the ${size(t, dfl)} data fork; this walk does not compute it over 16 MiB.`, `, ${size(t, dfl)}’lık veri çatalını kapsıyor; bu okuma 16 MiB’ın üstünde hesaplamaz.`)
    : (() => {
      const c = crc32(b, dfo, dfe);
      ok.data = c === ds;
      return t(`Check the data checksum: the CRC-32 of the data fork, ${hx(dfo)} to ${hx(dfe)}, is ${hx(c)}, and the trailer holds ${hx(ds)}: ${c === ds ? 'they match.' : 'they differ, so the data fork is damaged.'}`, `Veri sağlamasını denetle: veri çatalının (${hx(dfo)}–${hx(dfe)}) CRC-32’si ${hx(c)}, kapanışta ${hx(ds)} yazıyor: ${c === ds ? 'eşleşiyorlar.' : 'eşleşmiyorlar; veri çatalı bozuk.'}`);
    })());
  const [mt, mb, ms] = [u(352), u(356), u(360)];
  if (mt !== 2 || mb !== 32) return B.step(k + 352, 136, mt === 0 ? t('No master checksum is set (type 0).', 'Ana sağlama ayarlanmamış (tür 0).') : t(`The master checksum has type ${mt}, ${mb} bits, not the CRC-32 this walk checks.`, `Ana sağlamanın türü ${mt}, ${mb} bit; bu okumanın denetlediği CRC-32 değil.`));
  if (!crcs) return B.step(k + 352, 136, t(`The master checksum, CRC-32 ${hx(ms)}, covers the partition checksums, but not every entry has a mish table with a CRC-32: it cannot be recomputed.`, `Ana sağlama, CRC-32 ${hx(ms)}, bölüm sağlamalarını kapsıyor; ama her kaydın CRC-32’li bir mish tablosu yok: yeniden hesaplanamaz.`));
  const all = new Uint8Array(sums.length * 4);
  sums.forEach((s, i) => new DataView(all.buffer).setUint32(i * 4, s));
  const c = crc32(all, 0, all.length);
  ok.master = c === ms;
  B.step(k + 352, 136, t(
    `Check the master checksum: the CRC-32 of the ${num(sums.length)} partition checksums from the mish tables, end to end, is ${hx(c)}, and the trailer holds ${hx(ms)}: ${c === ms ? 'they match.' : 'they differ.'}`,
    `Ana sağlamayı denetle: mish tablolarındaki ${num(sums.length)} bölüm sağlamasının uç uca CRC-32’si ${hx(c)}, kapanışta ${hx(ms)} yazıyor: ${c === ms ? 'eşleşiyorlar.' : 'eşleşmiyorlar.'}`,
  ));
}

export function dmg(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, false);
  const k = b.length - 512;
  if (k < 0) {
    B.group(t('Data', 'Veri'));
    B.add(0, b.length, 'dat', t('Data', 'Veri'), by(b.length));
    tour(b, B);
    return;
  }
  // first, as it computes the checksums the fields show
  const ok: Checks = {};
  tour(b, B, ok);
  const dfo = Number(r.big(k + 24));
  const dfl = Number(r.big(k + 32));
  const xo = Number(r.big(k + 216));
  const xl = Number(r.big(k + 224));
  const C = CHUNK(t);

  // Data fork: compressed chunks listed by the blkx tables
  const xmlOk = xl > 0 && xo + xl <= k;
  const list = xmlOk ? chunks(new TextDecoder().decode(b.subarray(xo, xo + xl))) : [];
  let mapped = 0;
  const used: [number, number][] = xmlOk ? [[xo, xo + xl]] : [];
  for (const c of list) {
    if (!c.len) continue;
    const o = dfo + c.off;
    if (o < 0 || o >= k) continue;
    used.push([o, o + c.len]);
    B.group(t(`Partition ${c.part}`, `Bölüm ${c.part}`));
    B.add(o, Math.min(c.len, k - o), 'dat', t(`Chunk · ${C[c.type] ?? hx(c.type)}`, `Parça · ${C[c.type] ?? hx(c.type)}`), t(`${by(c.len)} → sectors ${c.sector}–${c.sector + c.sectors - 1} (${by(c.sectors * 512)})`, `${by(c.len)} → ${c.sector}–${c.sector + c.sectors - 1}. sektörler (${by(c.sectors * 512)})`), mapped++ ? '' : t('One run of the disk image: its compression, the 512-byte sectors it expands to, and its bytes in the data fork.', 'Disk kalıbının bir parçası: sıkıştırması, açıldığı 512 byte’lık sektörler ve veri çatalındaki byte’ları.'));
  }
  if (!mapped && dfl > 0 && dfo < k) {
    B.group(t('Data fork', 'Veri çatalı'));
    B.add(dfo, Math.min(dfl, k - dfo), 'dat', t('Data fork', 'Veri çatalı'), by(dfl), t('The disk image itself, compressed chunk by chunk.', 'Parça parça sıkıştırılmış disk kalıbının kendisi.'));
  }

  // past MAX_CHUNKS the rest of the fork does belong to chunks
  if (mapped && list.length < MAX_CHUNKS) {
    B.group(t('Data fork', 'Veri çatalı'));
    const end = Math.min(dfo + dfl, k);
    let p = dfo;
    for (const [a, z] of [...used.sort((x, y) => x[0] - y[0]), [end, end] as const]) {
      const o = Math.min(a, end);
      if (o > p) B.add(p, o - p, 'dat', t('Bytes no chunk uses', 'Hiçbir parçanın kullanmadığı byte’lar'), by(o - p), t('Inside the data fork the trailer declares, but no chunk table points here; readers skip these bytes. They are usually left over from when the image was written.', 'Kapanışın bildirdiği veri çatalının içinde, ama hiçbir parça tablosu burayı göstermiyor; okuyucular bu byte’ları atlar. Çoğunlukla kalıp yazılırken arta kalmışlardır.'));
      p = Math.max(p, z);
    }
  }

  if (xmlOk) {
    B.group(t('Property list', 'Özellik listesi'));
    B.add(xo, xl, 'str', t('XML property list', 'XML özellik listesi'), t(`${list.length} chunks in ${new Set(list.map((c) => c.part)).size} partitions`, `${new Set(list.map((c) => c.part)).size} bölümde ${list.length} parça`), t('resource-fork → blkx: one entry per partition with its name and a base64 "mish" table of chunks (type, sectors, offset, length); plst and other resources follow.', 'resource-fork → blkx: her bölüm için adı ve base64 kodlu bir "mish" parça tablosu (tür, sektörler, konum, uzunluk) içeren bir kayıt; plst ve diğer kaynaklar ardından gelir.'));
  }

  B.group(t('koly trailer', 'koly kapanışı'));
  const q = (n: number) => k + n;
  const s = (o: number, n: number, k2: Parameters<Builder['add']>[2], name: string, val: unknown, desc = '') => B.add(q(o), n, k2, name, val, desc);
  s(0, 4, 'sig', t('Signature', 'İmza'), 'koly', t('UDIF trailer: the last 512 bytes of every compressed .dmg.', 'UDIF kapanışı: her sıkıştırılmış .dmg’nin son 512 byte’ı.'));
  s(4, 4, 'hdr', t('Version', 'Sürüm'), r.u32(q(4)));
  s(8, 4, 'len', t('Header size', 'Başlık boyutu'), by(r.u32(q(8))));
  const fl = r.u32(q(12));
  s(12, 4, 'hdr', t('Flags', 'Bayraklar'), hx(fl) + (fl & 1 ? ' flattened' : '') + (fl & 4 ? ' internet-enabled' : ''));
  B.bits([
    { at: 0, name: t('Flattened', 'Düzleştirilmiş'), desc: t('kUDIFFlagsFlattened: the image is one self-contained file, with no separate resource fork.', 'kUDIFFlagsFlattened: kalıp kendi içinde bütün tek bir dosya, ayrı bir kaynak çatalı yok.') },
    { at: 2, name: t('Internet-enabled', 'İnternet etkin'), desc: t('kUDIFFlagsInternetEnabled: on older macOS versions a supporting browser copied the contents out after the download and moved the image to the trash. macOS 10.15 removed the hdiutil command that sets this flag.', 'kUDIFFlagsInternetEnabled: eski macOS sürümlerinde bunu destekleyen bir tarayıcı, indirme bitince içeriği dışarı kopyalar ve kalıbı çöpe taşırdı. Bu bayrağı ayarlayan hdiutil komutu macOS 10.15’te kaldırıldı.') },
  ], false);
  s(16, 8, 'hdr', t('Running data fork offset', 'Akan veri çatalı konumu'), hx(Number(r.big(q(16)))));
  s(24, 8, 'hdr', t('Data fork offset', 'Veri çatalı konumu'), hx(dfo));
  s(32, 8, 'len', t('Data fork length', 'Veri çatalı uzunluğu'), by(dfl));
  s(40, 8, 'hdr', t('Resource fork offset', 'Kaynak çatalı konumu'), hx(Number(r.big(q(40)))));
  s(48, 8, 'len', t('Resource fork length', 'Kaynak çatalı uzunluğu'), by(Number(r.big(q(48)))));
  s(56, 4, 'hdr', t('Segment number', 'Bölüt numarası'), r.u32(q(56)));
  s(60, 4, 'hdr', t('Segment count', 'Bölüt sayısı'), r.u32(q(60)));
  s(64, 16, 'hdr', t('Segment ID', 'Bölüt kimliği'), Array.from(b.subarray(q(64), q(80)), (x) => x.toString(16).padStart(2, '0')).join(''));
  const ck = (o: number, name: string, good?: boolean) => {
    const ty = r.u32(q(o));
    const bits = r.u32(q(o + 4));
    s(o, 8, 'hdr', t(`${name} type`, `${name} türü`), `${ty} · ${{ 0: t('none', 'yok'), 2: 'CRC-32' }[ty] ?? '?'}, ${bits} bit`);
    s(o + 8, 128, 'chk', name, ty === 2 ? hx(r.u32(q(o + 8))) + (good === undefined ? '' : good ? t(' · valid', ' · doğru') : t(' · MISMATCH', ' · UYUŞMUYOR')) : t('not set', 'ayarlanmamış'));
    if (good === false) B.bad();
  };
  ck(80, t('Data checksum', 'Veri sağlaması'), ok.data);
  s(216, 8, 'hdr', t('XML offset', 'XML konumu'), hx(xo));
  s(224, 8, 'len', t('XML length', 'XML uzunluğu'), by(xl));
  s(232, 120, 'hdr', t('Reserved', 'Ayrılmış'), '120 byte');
  ck(352, t('Master checksum', 'Ana sağlama'), ok.master);
  const v = r.u32(q(488));
  s(488, 4, 'hdr', t('Image variant', 'Kalıp türü'), `${v} · ${VARIANT[v] ?? '?'}`);
  const sc = Number(r.big(q(492)));
  s(492, 8, 'len', t('Sector count', 'Sektör sayısı'), t(`${sc} sectors (${by(sc * 512)} uncompressed)`, `${sc} sektör (sıkıştırılmamış ${by(sc * 512)})`));
  s(500, 12, 'hdr', t('Reserved', 'Ayrılmış'), '12 byte');
}
