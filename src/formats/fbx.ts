import { INFLATE_MAX, at, badFloat, by, hx, inflate, reader, typed } from '../core/bytes';
import type { Int } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { nums } from './bmp';

const MAGIC = 'Kaydara FBX Binary  \0';
const MAX_NODES = 50_000;
const MAX_DEPTH = 32;
const MAX_PROPS = 10_000;
/** Tour steps spent on top-level records one by one before the rest are summed up in one step. */
const TOUR_DETAIL = 30;
const FOOTER_MAGIC = '\xf8\x5a\x8c\x6a\xde\xf5\xd9\x7e\xec\xe9\x0c\xe3\x75\x8f\x29\x0b';

const ASCII_COMMENT = /^\s*;\s*FBX (\d+)\.(\d+)\.(\d+) project file/;
/** Comments and blank lines before the first statement that the matcher reads. */
const MAX_LEAD = 1 << 16;
const isWs = (c: number) => c === 32 || (c >= 9 && c <= 13);

/** The text form: the usual “; FBX 7.4.0 project file” comment, or FBXHeaderExtension as the first statement. */
function asciiMatch(b: Uint8Array) {
  let p = 0;
  while (p < 256 && isWs(b[p]!)) p++;
  if (b[p] !== 0x3b && !at(b, p, 'FBXHeaderExtension')) return false;
  const head = new TextDecoder().decode(b.subarray(0, MAX_LEAD));
  return ASCII_COMMENT.test(head) || /^(?:\s|;[^\n]*\n)*FBXHeaderExtension\s*:\s*\{/.test(head);
}

export const fbxMatch = (b: Uint8Array) => (at(b, 0, MAGIC) && b.length >= 27) || asciiMatch(b);

const ARRAY: Record<string, [string, number]> = { f: ['float32', 4], d: ['float64', 8], l: ['int64', 8], i: ['int32', 4], b: ['bool', 1] };

/** Nodes whose arrays are geometry; elsewhere, as in KeyAttrDataFloat, a float may carry other bits. */
const GEOMETRY = new Set(['Vertices', 'Normals', 'NormalsW', 'Binormals', 'BinormalsW', 'Tangents', 'TangentsW', 'UV', 'Transform', 'TransformLink', 'Matrix', 'Weights']);
const PLACED = /^(Lcl |Geometric)(Translation|Rotation|Scaling)$/;

/** FBX in either form. Binary: a header, then a tree of node records, each with typed properties and nested nodes. */
export function fbx(b: Uint8Array, B: Builder) {
  if (asciiMatch(b)) return ascii(b, B);
  const { t } = B;
  // byte 22 gives the byte order of every number after it
  const le = b[22] !== 1;
  const order = le ? 'little-endian' : 'big-endian';
  const r = reader(b, le);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  B.group(t('Header', 'Başlık'));
  const tooShort = () => B.step(0, b.length, t(`The file is only ${size(t, b.length)} long: the 23-byte magic and the 4-byte version need 27, so there is no record to read.`, `Dosya yalnızca ${size(t, b.length)}; 23 byte’lık sihirli değer ve 4 byte’lık sürüm için 27 byte gerekir, okunacak kayıt yok.`));
  if (b.length < 23) return tooShort();
  B.add(0, 21, 'sig', t('Magic', 'Sihirli değer'), 'Kaydara FBX Binary', t('"Kaydara FBX Binary", two spaces and a zero byte; Kaydara made the format before Autodesk.', '"Kaydara FBX Binary", iki boşluk ve bir sıfır byte; formatı Autodesk’ten önce Kaydara yaptı.'));
  B.add(21, 1, 'hdr', t('Unknown', 'Bilinmeyen'), hx(b[21]!), t('Normally 1A.', 'Normalde 1A.'));
  B.add(22, 1, 'hdr', t('Byte order', 'Byte sırası'), `${b[22]} · ${b[22]! > 1 ? '?' : order}`, t('0 = little-endian, 1 = big-endian: the order of every number after this byte.', '0 = little-endian, 1 = big-endian: bu byte’tan sonraki her sayının byte sırası.'));
  if (b.length < 27) return tooShort();
  const version = r.u32(23);
  B.add(23, 4, 'hdr', t('Version', 'Sürüm'), `${version} · FBX ${(version / 1000).toFixed(1)}`, t('7500 and later widen the node record offsets and lengths to 64 bits.', '7500 ve sonrası düğüm kaydı konum ve uzunluklarını 64 bite genişletir.'));
  const wide = version >= 7500;
  const W = wide ? 8 : 4;
  const head = 3 * W + 1;
  const num = (o: number) => (wide ? Number(r.big(o)) : r.u32(o));
  let nodes = 0;
  let stopped = -1;
  let closed = false;

  /** A C value: a bool, or in many nodes a letter with a meaning of its own (Shading 'T', key flags 'U', 's', 'n'). */
  const char = (x: number) => (x === 0 ? 'false' : x === 1 ? 'true' : x > 0x20 && x < 0x7f ? `'${String.fromCharCode(x)}'` : String(x));

  /** One property at o, inside z: its type code, length and value, or null when the code is unknown or the value does not fit. */
  const prop = (o: number, z: number) => {
    if (o >= z) return null;
    const c = String.fromCharCode(b[o]!);
    let val: string;
    let len: number;
    if ('YCZIFDL'.includes(c)) {
      len = 1 + { Y: 2, C: 1, Z: 1, I: 4, F: 4, D: 8, L: 8 }[c as 'Y']!;
      if (o + len > z) return null;
      val = c === 'Y' ? String((r.u16(o + 1) << 16) >> 16) : c === 'C' ? char(b[o + 1]!) : c === 'Z' ? String((b[o + 1]! << 24) >> 24) : c === 'I' ? String(r.u32(o + 1) | 0) : c === 'F' ? typed(t, dv.getFloat32(o + 1, le)) : c === 'D' ? typed(t, dv.getFloat64(o + 1, le)) : String(BigInt.asIntN(64, r.big(o + 1)));
      val = `${c} · ${val}`;
    } else if (c === 'S' || c === 'R') {
      if (o + 5 > z) return null;
      const sl = r.u32(o + 1);
      len = 5 + sl;
      if (o + len > z) return null;
      // FBX joins a name and its class with 00 01: "Cube\0\x01Geometry" reads Cube::Geometry
      val = c === 'S' ? `S · "${new TextDecoder().decode(b.subarray(o + 5, o + 5 + Math.min(sl, 200))).replace('\0\x01', '::')}"` : `R · ${by(sl)}`;
    } else if (ARRAY[c]) {
      if (o + 13 > z) return null;
      const [ty, sz] = ARRAY[c]!;
      const count = r.u32(o + 1);
      const enc = r.u32(o + 5);
      const cl = r.u32(o + 9);
      len = 13 + cl;
      if (o + len > z) return null;
      val = `${c} · ${ty}[${count}]${enc === 1 ? t(`, zlib ${by(cl)} of ${by(count * sz)}`, `, zlib ${by(count * sz)} içinden ${by(cl)}`) : ''}`;
    } else return null;
    return { c, len, val };
  };

  let room = INFLATE_MAX;
  /** The index of the first infinite or NaN value of the float array at o, unpacked when it is zlib data and room is left, or -1. */
  const badItem = (o: number) => {
    const w = ARRAY[String.fromCharCode(b[o]!)]![1];
    const n = r.u32(o + 1) * w;
    const enc = r.u32(o + 5);
    const z = o + 13 + r.u32(o + 9);
    if (enc === 0) return Math.floor((badFloat(b, o + 13, Math.min(z, o + 13 + n), w, le) - o - 13) / w);
    if (enc !== 1 || n > room) return -1;
    room -= n;
    return Math.floor(badFloat(inflate(b, o + 13, z, 'zlib', n)?.out ?? b.subarray(0, 0), 0, n, w, le) / w);
  };

  /** Properties of the node starting at p; returns their end. */
  const props = (p: number, n: number, z: number, node: string) => {
    // a P record of Properties70, or a Property record of Properties60, gives its name first; before version 7000 an array is one D property per value
    const geo = GEOMETRY.has(node) || ((node === 'P' || node === 'Property') && PLACED.test(prop(p, z)?.val.slice(5, -1) ?? ''));
    for (let i = 0; i < Math.min(n, MAX_PROPS) && p < z; i++) {
      const x = prop(p, z);
      if (!x) break;
      const k = 'fd'.includes(x.c) && GEOMETRY.has(node) ? badItem(p) : -1;
      B.add(p, x.len, x.c === 'S' ? 'str' : 'dat', t(`Property ${i}`, `Özellik ${i}`), x.val + (k < 0 ? '' : t(` · value ${k} is not a usable number`, ` · ${k} numaralı değer kullanılabilir bir sayı değil`)), i ? '' : t('A type code, then the value: Y int16, C one byte (0 or 1 for false or true, or a letter), Z int8, I int32, F float, D double, L int64, S string, R raw, and arrays f d l i b with a count, an encoding (1 = zlib) and a byte length.', 'Bir tür kodu, ardından değer: Y int16, C tek byte (yanlış ya da doğru için 0 ya da 1, ya da bir harf), Z int8, I int32, F float, D double, L int64, S dize, R ham ve sayı, kodlama (1 = zlib) ve byte uzunluğu taşıyan f d l i b dizileri.'));
      if (k >= 0 || (geo && 'FD'.includes(x.c) && badFloat(b, p + 1, p + x.len, x.len - 1, le) >= 0)) B.bad('warn');
      p += x.len;
    }
    return p;
  };

  /** Node records from p until a null record or z; returns where the list ends. */
  const list = (p: number, z: number, depth: number, path: string): number => {
    while (p + head <= z) {
      const end = num(p);
      if (end === 0) {
        // a null record (all zero) closes a nested list
        B.add(p, head, 'hdr', t('Null record', 'Boş kayıt'), t('end of list', 'liste sonu'), t('A record of zeros that ends a list of child nodes.', 'Bir alt düğüm listesini bitiren sıfırlardan oluşan kayıt.'));
        if (depth === 0) closed = true;
        return p + head;
      }
      if (nodes >= MAX_NODES || depth > MAX_DEPTH) {
        stopped = p;
        return z;
      }
      if (end <= p || end > z) return p;
      nodes++;
      const np = num(p + W);
      const pl = num(p + 2 * W);
      const nl = b[p + 3 * W]!;
      const name = new TextDecoder().decode(b.subarray(p + head, Math.min(p + head + nl, end)));
      const here = path ? path + ' › ' + name : name;
      if (depth <= 1) B.group(here);
      B.add(p, W, 'hdr', t('End offset', 'Bitiş konumu'), hx(end), t('Absolute offset of the end of this node, children included.', 'Alt düğümler dahil bu düğümün sonunun mutlak konumu.'));
      B.add(p + W, W, 'len', t('Property count', 'Özellik sayısı'), np);
      B.add(p + 2 * W, W, 'len', t('Property list length', 'Özellik listesi uzunluğu'), by(pl));
      B.add(p + 3 * W, 1, 'len', t('Name length', 'Ad uzunluğu'), nl);
      if (nl) B.add(p + head, Math.min(nl, end - p - head), 'str', t('Node name', 'Düğüm adı'), name);
      const ps = p + head + nl;
      const pe = Math.min(ps + pl, end);
      const q = props(ps, np, pe, name);
      if (q < pe) B.add(q, pe - q, 'dat', t('Properties', 'Özellikler'), by(pe - q));
      if (pe < end) {
        const c = list(pe, end, depth + 1, here);
        if (c < end && stopped < 0) B.add(c, end - c, 'dat', t('Node data', 'Düğüm verisi'), by(end - c));
      }
      if (stopped >= 0) return z;
      p = end;
    }
    return p;
  };
  tour();
  const top = list(27, b.length, 0, '');
  if (stopped >= 0) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(stopped, b.length - stopped, 'dat', t('More nodes', 'Diğer düğümler'), by(b.length - stopped), t('Nodes past the first 50 000 or nested too deep are not mapped one by one.', 'İlk 50 000 düğümden sonrakiler ya da çok derindekiler tek tek eşlenmez.'));
    return;
  }
  // the top-level list closes with a null record and the file with a footer that ends in a fixed 16-byte magic
  if (!closed) B.short(top);
  else if (!at(b, b.length - 16, FOOTER_MAGIC)) B.short(b.length);
  if (top < b.length) {
    B.group(t('Footer', 'Alt bilgi'));
    B.add(top, b.length - top, 'dat', t('Footer', 'Alt bilgi'), by(b.length - top), t('A 16-byte footer ID, padding to 16 bytes, the version again, 120 zero bytes and a fixed 16-byte magic.', '16 byte’lık alt bilgi kimliği, 16 byte’a dolgu, yeniden sürüm, 120 sıfır byte ve sabit 16 byte’lık sihirli değer.'));
  }

  /** Records how a reader walks the file: magic, version, then each top-level record by its end offset to the null record and the footer. */
  function tour() {
    const len = b.length;
    const loc = (x: Int) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
    /** A header field as stored: past 2^53 a uint64 is kept as a bigint so the sentence shows its real value. */
    const ex = (o: number): Int => { const v = num(o); return Number.isSafeInteger(v) ? v : r.big(o); };
    const bytes = (x: Int) => (typeof x === 'number' ? size(t, x) : t(`${loc(x)} bytes`, `${loc(x)} byte`));
    const flat = (s: string) => clip(s.replace(/[\0-\x1f\x7f]/g, '·'));
    const dec = new TextDecoder();
    const clip = (s: string) => (s.length > 60 ? s.slice(0, 60) + '…' : s);
    const nameAt = (p: number, end: number) => flat(dec.decode(b.subarray(p + head, Math.min(p + head + b[p + 3 * W]!, end))));
    const many = (n: Int) => t(n === 1 ? 'property' : 'properties', 'özellik');
    /** Up to three property values from o, or why the next one does not decode. */
    const vals = (o: number, z: number, n: number) => {
      const a: string[] = [];
      for (let i = 0; i < Math.min(n, 3); i++) {
        const x = prop(o, z);
        if (!x) {
          a.push(o >= z ? t('the property list ends there', 'özellik listesi orada bitiyor') : !'YCZIFDLSR'.includes(String.fromCharCode(b[o]!)) && !ARRAY[String.fromCharCode(b[o]!)] ? t(`type code ${hx(b[o]!)} is not one the format defines`, `${hx(b[o]!)} tür kodu formatın tanımladıklarından biri değil`) : t('its value runs past the property list', 'değeri özellik listesinin dışına taşıyor'));
          return a.join(', ');
        }
        a.push(x.c === 'R' ? `R · ${size(t, x.len - 5)}` : flat(x.val));
        o += x.len;
      }
      return a.join(', ') + (n > 3 ? ', …' : '');
    };
    /** Direct children from pe to end: how many, and the null record, bad record or nothing that stops them. */
    const kids = (pe: number, end: number) => {
      let q = pe;
      let n = 0;
      while (q + head <= end && n < MAX_NODES) {
        const e = num(q);
        if (e === 0) return { n, nul: q, bad: -1 };
        if (e <= q || e > end) return { n, nul: -1, bad: q };
        n++;
        q = e;
      }
      return { n, nul: -1, bad: -1 };
    };

    B.step(0, 23, b[21] === 0x1a && b[22]! < 2
      ? t(`Check the first 23 bytes: “Kaydara FBX Binary”, two spaces, then 00 1A 0${b[22]}. They mark a binary FBX file. The last byte is the byte order: ${b[22]}, ${order}.`, `İlk 23 byte’ı denetle: “Kaydara FBX Binary”, iki boşluk, ardından 00 1A 0${b[22]}. Bunlar ikili bir FBX dosyasını işaretler. Son byte, byte sırasıdır: ${b[22]}, ${order}.`)
      : t(`Check the first 23 bytes: “Kaydara FBX Binary”, two spaces and 00 match, but bytes 0x15 and 0x16 are ${hx(b[21]!)} ${hx(b[22]!)}, not 1A 00 or 1A 01.`, `İlk 23 byte’ı denetle: “Kaydara FBX Binary”, iki boşluk ve 00 tutuyor, ama 0x15 ve 0x16 byte’ları 1A 00 ya da 1A 01 değil, ${hx(b[21]!)} ${hx(b[22]!)}.`));
    B.step(23, 4, t(`Read the version at 0x17, a ${order} uint32: ${version}, FBX ${(version / 1000).toFixed(1)}. `, `0x17 konumundaki sürümü ${order} uint32 olarak oku: ${version}, yani FBX ${(version / 1000).toFixed(1)}. `) + (wide
      ? t('From 7500 on, EndOffset, NumProperties and PropertyListLen are uint64, so a record header is 3 × 8 + 1 = 25 bytes and a null record is 25 zero bytes.', '7500 ve sonrasında EndOffset, NumProperties ve PropertyListLen uint64’tür; kayıt başlığı 3 × 8 + 1 = 25 byte, boş kayıt da 25 sıfır byte olur.')
      : t('Below 7500, EndOffset, NumProperties and PropertyListLen are uint32, so a record header is 3 × 4 + 1 = 13 bytes and a null record is 13 zero bytes.', '7500’ün altında EndOffset, NumProperties ve PropertyListLen uint32’dir; kayıt başlığı 3 × 4 + 1 = 13 byte, boş kayıt da 13 sıfır byte olur.')));

    let used = 2;
    let p = 27;
    let k = 0;
    let last = -1;
    const rest: [number, number, string][] = [];
    const sumUp = () => {
      if (!rest.length) return;
      const [lp, lend, lname] = rest.at(-1)!;
      const names = rest.slice(0, 6).map((x) => x[2] || '?').join(', ') + (rest.length > 6 ? ', …' : '');
      B.step(lp, head + b[lp + 3 * W]!, t(`Walk the next ${loc(rest.length)} top-level record${rest.length === 1 ? '' : 's'} the same way, each from the end offset of the one before (${names}); the last, “${lname}” at ${hx(lp)}, ends at ${hx(lend)}.`, `Sonraki ${loc(rest.length)} üst düzey kaydı da aynı biçimde, her birine bir öncekinin bitiş konumundan geçerek izle (${names}); sonuncusu, ${hx(lp)} konumundaki “${lname}”, ${hx(lend)} konumunda biter.`)
        + (k >= MAX_NODES ? t(` This walk stops counting at ${loc(MAX_NODES)} records.`, ` Bu okuma ${loc(MAX_NODES)} kayıtta saymayı bırakır.`) : ''));
    };
    for (; k < MAX_NODES; k++) {
      if (p + head > len) {
        sumUp();
        if (p < len) B.step(p, len - p, t(`The file ends at ${hx(len)}: the record header at ${hx(p)} needs ${head} bytes, but only ${size(t, len - p)} ${len - p === 1 ? 'remains' : 'remain'}, so the top-level list is cut before its null record.`, `Dosya ${hx(len)} konumunda bitiyor; ${hx(p)} konumundaki kayıt başlığı ${head} byte gerektirir ama yalnızca ${size(t, len - p)} var: üst düzey liste boş kaydından önce kesilmiş.`));
        else B.step(last < 0 ? 23 : last, last < 0 ? 4 : head, t(`The file ends at ${hx(len)}, right where the next record should start: no null record closes the top-level list, and the footer is missing.`, `Dosya ${hx(len)} konumunda, sonraki kaydın başlaması gereken yerde bitiyor: üst düzey listeyi kapatan boş kayıt yok, alt bilgi de eksik.`));
        return;
      }
      const end = num(p);
      if (end === 0) {
        sumUp();
        const top = p + head;
        B.step(p, head, t(`At ${hx(p)} the end offset is 0: this ${head}-byte null record ends the top-level list after ${loc(k)} record${k === 1 ? '' : 's'}.`, `${hx(p)} konumunda bitiş konumu 0: bu ${head} byte’lık boş kayıt üst düzey listeyi ${loc(k)} kayıttan sonra bitirir.`)
          + (top < len ? '' : t(' Nothing follows it: the footer, which ends in a fixed 16-byte magic, is missing.', ' Ardından hiçbir şey gelmiyor: sabit 16 byte’lık sihirli değerle biten alt bilgi eksik.')));
        if (top < len) B.step(top, len - top, len - top >= 16 && at(b, len - 16, FOOTER_MAGIC)
          ? t(`After the null record, ${size(t, len - top)} of footer remain; they end in the fixed 16-byte footer magic.`, `Boş kayıttan sonra ${size(t, len - top)} alt bilgi kalır; bunlar sabit 16 byte’lık alt bilgi sihirli değeriyle biter.`)
          : t(`After the null record, ${size(t, len - top)} of footer remain, but they do not end in the fixed 16-byte footer magic: the footer is damaged or cut.`, `Boş kayıttan sonra ${size(t, len - top)} alt bilgi kalır, ama bunlar sabit 16 byte’lık alt bilgi sihirli değeriyle bitmiyor: alt bilgi bozuk ya da kesik.`));
        return;
      }
      if (end <= p || end > len) {
        sumUp();
        const name = nameAt(p, len);
        B.step(p, head + b[p + 3 * W]!, end <= p
          ? t(`The record “${name}” at ${hx(p)} gives end offset ${hx(end)}, not past its own start: the next record cannot be placed, so the walk stops here.`, `${hx(p)} konumundaki “${name}” kaydı ${hx(end)} bitiş konumunu veriyor; bu kendi başlangıcından ileride değil: sonraki kayıt yerleştirilemez, okuma burada durur.`)
          : t(`Read the record header at ${hx(p)}: “${name}”, end offset ${hx(ex(p))}, past the end of the file at ${hx(len)}. Either the file is cut inside this record or the offset is damaged; the top-level list never reaches its null record.`, `${hx(p)} konumundaki kayıt başlığını oku: “${name}”, bitiş konumu ${hx(ex(p))}; bu, ${hx(len)} konumundaki dosya sonunun ötesinde. Ya dosya bu kaydın içinde kesilmiş ya da konum bozuk; üst düzey liste boş kaydına hiç ulaşmıyor.`));
        return;
      }
      last = p;
      const name = nameAt(p, end);
      if (used >= TOUR_DETAIL) {
        rest.push([p, end, name]);
        p = end;
        continue;
      }
      const np = num(p + W);
      const pl = num(p + 2 * W);
      const npx = ex(p + W);
      const ps = Math.min(p + head + b[p + 3 * W]!, end);
      const pe = Math.min(ps + pl, end);
      const c = pe < end ? kids(pe, end) : null;
      const ch = !c ? t('It has no child records.', 'Alt kaydı yok.')
        : c.n >= MAX_NODES ? t(`At least ${loc(MAX_NODES)} child records follow; this walk counts no further.`, `Ardından en az ${loc(MAX_NODES)} alt kayıt gelir; bu okuma daha fazlasını saymaz.`)
        : c.nul >= 0 ? (c.n ? t(`${loc(c.n)} child record${c.n === 1 ? ' follows' : 's follow'}, closed by a null record at ${hx(c.nul)}.`, `Ardından ${loc(c.n)} alt kayıt gelir; ${hx(c.nul)} konumundaki boş kayıt onları kapatır.`) : t(`Only a null record follows, at ${hx(c.nul)}: no children.`, `Ardından yalnızca ${hx(c.nul)} konumunda bir boş kayıt gelir: alt kaydı yok.`))
        : c.bad >= 0 ? t(`${loc(c.n)} child record${c.n === 1 ? ' follows' : 's follow'}, then the one at ${hx(c.bad)} gives an end offset outside its parent, so no more children can be walked.`, `Ardından ${loc(c.n)} alt kayıt gelir; ${hx(c.bad)} konumundaki kaydın bitiş konumu üst kaydın dışında kaldığı için diğer alt kayıtlar izlenemez.`)
        : t(`${loc(c.n)} child record${c.n === 1 ? ' follows' : 's follow'}, but no null record closes them before ${hx(end)}.`, `Ardından ${loc(c.n)} alt kayıt gelir, ama ${hx(end)} konumundan önce onları kapatan bir boş kayıt yok.`);
      B.step(p, ps - p, (k ? t(`Read the record header at ${hx(p)}:`, `${hx(p)} konumundaki kayıt başlığını oku:`) : t(`Read the first record header right after the version, at ${hx(p)}:`, `Sürümden hemen sonra, ${hx(p)} konumundaki ilk kayıt başlığını oku:`))
        + t(` end offset ${hx(end)}, ${loc(npx)} ${many(npx)} in ${bytes(ex(p + 2 * W))}, name “${name}”. ${ch} The next top-level record starts at that end offset.`, ` bitiş konumu ${hx(end)}, ${bytes(ex(p + 2 * W))} içinde ${loc(npx)} özellik, ad “${name}”. ${ch} Sonraki üst düzey kayıt bu bitiş konumunda başlar.`));
      used++;
      if (np && pe > ps) {
        B.step(ps, pe - ps, t(`Read its ${loc(npx)} ${many(npx)} at ${hx(ps)}: ${vals(ps, pe, np)}.`, `${hx(ps)} konumundaki ${loc(npx)} özelliğini oku: ${vals(ps, pe, np)}.`));
        used++;
      }
      if (c && c.n && c.n < MAX_NODES) {
        // the first child is valid: kids() checked its end offset against the parent
        const cend = num(pe);
        const cnp = num(pe + W);
        const cnpx = ex(pe + W);
        const cps = Math.min(pe + head + b[pe + 3 * W]!, cend);
        const cpe = Math.min(cps + num(pe + 2 * W), cend);
        const cname = nameAt(pe, cend);
        B.step(pe, cpe - pe, cnp
          ? t(`Its first child, at ${hx(pe)}: “${cname}” with ${loc(cnpx)} ${many(cnpx)}: ${vals(cps, cpe, cnp)}.`, `İlk alt kaydı ${hx(pe)} konumunda: ${loc(cnpx)} özellikli “${cname}”: ${vals(cps, cpe, cnp)}.`)
          : t(`Its first child, at ${hx(pe)}: “${cname}” with no properties.`, `İlk alt kaydı ${hx(pe)} konumunda: özelliksiz “${cname}”.`));
        used++;
        // in Objects, show how one array property is stored: the first child of the first object whose first property is an array
        if (name === 'Objects' && cpe < cend) {
          for (let g = cpe, i = 0; i < 64 && g + head <= cend; i++) {
            const ge = num(g);
            if (ge <= g || ge > cend) break;
            const gps = Math.min(g + head + b[g + 3 * W]!, ge);
            const x = num(g + W) ? prop(gps, Math.min(gps + num(g + 2 * W), ge)) : null;
            if (x && ARRAY[x.c]) {
              const [ty, sz] = ARRAY[x.c]!;
              const count = r.u32(gps + 1);
              const enc = r.u32(gps + 5);
              const cl = r.u32(gps + 9);
              const gname = nameAt(g, ge);
              B.step(gps, x.len, t(`Inside “${cname}”, the first property of “${gname}”, at ${hx(gps)}, is an array of ${loc(count)} ${ty} values with encoding ${enc}: `, `“${cname}” içinde, “${gname}” kaydının ${hx(gps)} konumundaki ilk özelliği, kodlaması ${enc} olan ${loc(count)} ${ty} değerlik bir dizidir: `)
                + (enc === 1 ? t(`${size(t, cl)} of zlib data for ${loc(count)} × ${sz} = ${size(t, count * sz)} of values.`, `${loc(count)} × ${sz} = ${size(t, count * sz)} değer için ${size(t, cl)} zlib verisi.`)
                  : enc === 0 ? t(`${size(t, cl)} stored as is; ${loc(count)} × ${sz} = ${size(t, count * sz)}.`, `${size(t, cl)} olduğu gibi saklanır; ${loc(count)} × ${sz} = ${size(t, count * sz)}.`)
                    : t('the format defines only 0 (raw) and 1 (zlib).', 'format yalnızca 0 (ham) ve 1 (zlib) kodlamalarını tanımlar.')));
              used++;
              break;
            }
            g = ge;
          }
        }
      }
      p = end;
    }
    sumUp();
  }
}

/** One statement, comment, closing brace or run of blank lines of the text form; [o, e) runs to the start of the next one. */
interface Item {
  kind: 'node' | 'end' | 'comment' | 'blank' | 'stray' | 'tail';
  o: number;
  e: number;
  name: string;
  /** The block it stands in; for a closing brace, the block it closes. */
  up: Item | null;
  depth: number;
  /** Where its values start and end. */
  v: number;
  ve: number;
  /** The first values as written, how many there are, how many start with a minus sign, and their length in bytes. */
  vals: string[];
  n: number;
  neg: number;
  size: number;
  /** The count a “*24 { a: … }” array declares, or -1. */
  dim: number;
  open: boolean;
  /** Statements directly inside the block, and the offset of its closing brace. */
  kids: number;
  close: number;
}

const DESC = (t: T): Record<string, string> => ({
  FBXHeaderExtension: t('File header: the FBX version, the creation time and the program that wrote the file.', 'Dosya başlığı: FBX sürümü, oluşturulma zamanı ve dosyayı yazan program.'),
  FBXVersion: t('The same number the binary form stores after its magic: 7400 is FBX 7.4.', 'İkili biçimin sihirli değerden sonra sakladığı sayının aynısı: 7400, FBX 7.4 demektir.'),
  GlobalSettings: t('Settings of the whole scene, such as the axes, the unit scale and the frame rate.', 'Eksenler, birim ölçeği ve kare hızı gibi tüm sahneye ait ayarlar.'),
  Documents: t('The scenes in the file.', 'Dosyadaki sahneler.'),
  Definitions: t('How many objects of each type the file has, often with a template of their default properties.', 'Dosyada her türden kaç nesne olduğu; çoğu zaman varsayılan özelliklerinin şablonuyla birlikte.'),
  ObjectType: t('An object type and, inside, its count.', 'Bir nesne türü ve içinde sayısı.'),
  Objects: t('The scene data: geometry, models, materials, animation curves and other objects.', 'Sahne verisi: geometri, modeller, malzemeler, animasyon eğrileri ve diğer nesneler.'),
  Geometry: t('Mesh or shape data. In version 7 files the values are the object’s ID, its name with its class, and its kind.', 'Ağ ya da şekil verisi. Sürüm 7 dosyalarında değerler nesnenin kimliği, sınıfıyla birlikte adı ve türüdür.'),
  Model: t('An object placed in the scene, such as a mesh, a light, a camera or an empty node.', 'Sahneye yerleştirilmiş bir nesne: ağ, ışık, kamera ya da boş düğüm gibi.'),
  Material: t('A surface material with its shading model and colours.', 'Gölgeleme modeli ve renkleriyle bir yüzey malzemesi.'),
  Vertices: t('Vertex positions: x, y, z for each vertex, one after another.', 'Köşe konumları: her köşe için art arda x, y, z.'),
  PolygonVertexIndex: t('Vertex numbers of each polygon, counted from 0. A negative value ends a polygon: its vertex is minus the value, minus 1.', 'Her çokgenin köşe numaraları, 0’dan başlayarak. Negatif değer çokgeni bitirir: köşesi, değerin eksilisinden 1 çıkarılarak bulunur.'),
  Connections: t('Links between objects: which material belongs to which model, which model to which parent.', 'Nesneler arasındaki bağlar: hangi malzeme hangi modele, hangi model hangi üst nesneye ait.'),
  C: t('A connection from a child to its parent. OO joins two objects, OP joins an object to a property of another.', 'Bir alt nesneden üst nesnesine bağ. OO iki nesneyi, OP bir nesneyi başka bir nesnenin özelliğine bağlar.'),
  Connect: t('A connection from a child to its parent, both given by name. OO joins two objects, OP joins an object to a property of another.', 'Bir alt nesneden üst nesnesine bağ; ikisi de adıyla verilir. OO iki nesneyi, OP bir nesneyi başka bir nesnenin özelliğine bağlar.'),
  Properties60: t('Property list of version 6 files: each Property has a name, a type, flags and values.', 'Sürüm 6 dosyalarının özellik listesi: her Property bir ad, tür, bayraklar ve değerler taşır.'),
  Properties70: t('Property list of version 7 files: each P has a name, a type, a second type label, flags and values.', 'Sürüm 7 dosyalarının özellik listesi: her P bir ad, tür, ikinci bir tür etiketi, bayraklar ve değerler taşır.'),
  Takes: t('Animation takes, and the name of the current one.', 'Animasyon çekimleri ve geçerli olanın adı.'),
  Content: t('An embedded file, such as an image, as base64 text in quotes.', 'Görsel gibi gömülü bir dosya; tırnak içinde base64 metin olarak.'),
});

/** Splits text FBX into items: “Name: values” statements, which “{” turns into a block, closing braces, comments and blank lines. */
function split(b: Uint8Array) {
  const len = b.length;
  const dec = new TextDecoder();
  const text = (o: number, e: number) => dec.decode(b.subarray(o, e));
  const COMMA = 0x2c, QUOTE = 0x22, SEMI = 0x3b, COLON = 0x3a, OPEN = 0x7b, CLOSE = 0x7d;
  const items: Item[] = [];
  let cut = false;
  const ws = (p: number, z = len) => {
    while (p < z && isWs(b[p]!)) p++;
    return p;
  };
  const line = (p: number) => {
    const e = b.indexOf(10, p);
    return e < 0 ? len : e + 1;
  };
  /** The next byte that is neither white space nor part of a comment. */
  const skip = (p: number, z = len) => {
    p = ws(p, z);
    while (p < z && b[p] === SEMI) p = ws(line(p), z);
    return p;
  };
  /** End of a word or a number: everything up to white space or a character with a meaning of its own. */
  const word = (p: number, z = len) => {
    while (p < z && !isWs(b[p]!) && b[p] !== COMMA && b[p] !== QUOTE && b[p] !== SEMI && b[p] !== COLON && b[p] !== OPEN && b[p] !== CLOSE) p++;
    return p;
  };
  /** The rest of the line when only white space is left on it. */
  const eat = (p: number) => {
    let q = p;
    while (q < len && b[q] !== 10 && isWs(b[q]!)) q++;
    return q >= len ? len : b[q] === 10 ? q + 1 : p;
  };
  /** The brace that closes an array, not one inside a string or a comment; -1 without one. */
  const closing = (p: number) => {
    for (; p < len; p++) {
      if (b[p] === CLOSE) return p;
      if (b[p] === SEMI) p = line(p) - 1;
      else if (b[p] === QUOTE && (p = b.indexOf(QUOTE, p + 1)) < 0) return -1;
    }
    return -1;
  };
  /** Reads the values of `it` from p, comma separated and across lines; returns the end of the last one. */
  const values = (it: Item, p: number, z: number, array = false) => {
    let end = p;
    let comma = true;
    let after = false;
    for (;;) {
      // a comment may stand between a comma and the next value, and anywhere in an array
      const q = after || array ? skip(end, z) : ws(end, z);
      if (q >= z) {
        if (z === len && comma) cut = true;
        return end;
      }
      const c = b[q]!;
      if (c === COMMA) {
        comma = after = true;
        end = q + 1;
        continue;
      }
      if (!comma) return end;
      let e: number;
      if (c === QUOTE) {
        e = b.indexOf(QUOTE, q + 1) + 1;
        if (!e || e > z) {
          if (z === len) cut = true;
          return z;
        }
      } else e = word(q, z);
      if (e === q) return end;
      // a word before a colon is the name of the next statement
      if (!(c >= 0x2b && c <= 0x39) && b[ws(e, z)] === COLON) return end;
      if (c === 0x2a && !array) {
        const s = ws(e);
        if (b[s] === OPEN) {
          it.dim = Number(text(q + 1, e));
          const close = closing(s);
          const w = skip(word(skip(s + 1)));
          if (close < 0) cut = true;
          const stop = close < 0 ? len : close;
          if (w < stop) values(it, b[w] === COLON ? w + 1 : s + 1, stop, true);
          return close < 0 ? len : close + 1;
        }
      }
      if (it.vals.length < 8) it.vals.push(text(q, Math.min(e, q + 200)));
      it.n++;
      it.size += e - q;
      if (c === 0x2d) it.neg++;
      comma = after = false;
      end = e;
    }
  };

  let up: Item | null = null;
  let depth = 0;
  let p = 0;
  while (p < len && items.length < MAX_NODES) {
    const k = ws(p);
    const add = (kind: Item['kind'], e: number, name = ''): Item => {
      const it: Item = { kind, o: p, e, name, up, depth, v: e, ve: e, vals: [], n: 0, neg: 0, size: 0, dim: -1, open: false, kids: 0, close: -1 };
      items.push(it);
      p = e;
      return it;
    };
    // whole blank lines, so that the indentation stays with the statement it belongs to
    let nl = k - 1;
    while (nl >= p && b[nl] !== 10) nl--;
    if (k >= len || nl >= p) {
      add('blank', k >= len ? len : nl + 1);
      continue;
    }
    const c = b[k]!;
    if (c === SEMI) add('comment', line(k), text(k + 1, Math.min(line(k), k + 400)).trim());
    else if (c === CLOSE && up) {
      up.close = k;
      const it = add('end', eat(k + 1), up.name);
      up = up.up;
      it.depth = --depth;
    } else {
      const quoted = c === QUOTE;
      const ne = quoted ? b.indexOf(QUOTE, k + 1) + 1 : word(k);
      const colon = ne > k ? ws(ne) : len;
      if (ne <= k || b[colon] !== COLON) {
        if (depth === 0 && (c === 0 || c === 0x1a) && b.subarray(k).every((x) => x === 0 || x === 0x1a)) add('tail', len);
        // a word or a quoted name that runs into the end of the file was cut before its colon
        else if ((quoted && !ne) || (ne > k && colon >= len)) {
          cut = true;
          add('stray', len);
        } else add('stray', line(k));
        continue;
      }
      if (up) up.kids++;
      const it = add('node', colon + 1, quoted ? text(k + 1, Math.min(ne - 1, k + 200)) : text(k, Math.min(ne, k + 200)));
      it.v = p;
      it.ve = it.e = values(it, p, len);
      const q = skip(it.e); // a comment may stand before the brace
      if (it.dim < 0 && b[q] === OPEN) {
        it.open = true;
        it.e = q + 1;
        up = it;
        depth++;
      }
      p = it.e = eat(it.e);
    }
  }
  return { items, next: p, cut: cut || (!!up && p >= len), text };
}

/** Text FBX: the same node tree as the binary form, written as “Name: values { … }”. */
function ascii(b: Uint8Array, B: Builder) {
  const { t } = B;
  const D = DESC(t);
  const { items, next, cut, text } = split(b);
  const num = nums(t);
  const flat = (o: number, e: number) => text(o, Math.min(e, o + 400)).replace(/\s+/g, ' ').trim();
  const unquote = (s = '') => s.replace(/^"|"$/g, '');
  const nodes = items.filter((x) => x.kind === 'node');
  const ver = nodes.find((x) => x.name === 'FBXVersion' && x.up?.name === 'FBXHeaderExtension');
  // from version 7 on connections name objects by ID, so the names are looked up
  const ids = new Map<string, string>([['0', t('scene root', 'sahne kökü')]]);
  for (const x of nodes) if (x.up?.name === 'Objects' && /^\d+$/.test(x.vals[0] ?? '') && x.vals[1]) ids.set(x.vals[0]!, unquote(x.vals[1]));
  const isLink = (x: Item) => x.name === 'C' && x.up?.name === 'Connections';
  const ends = (x: Item) => [x.vals[1] ?? '?', x.vals[2] ?? '?'].map((v) => ids.get(v) ?? unquote(v)) as [string, string];
  const count = (n: number, one: string, many: string, tr: string) => t(`${num(n)} ${n === 1 ? one : many}`, `${num(n)} ${tr}`);
  const inside = (x: Item) => (x.name === 'Objects' ? count(x.kids, 'object', 'objects', 'nesne') : x.name === 'Connections' ? count(x.kids, 'connection', 'connections', 'bağlantı') : count(x.kids, 'statement', 'statements', 'ifade'));
  const value = (x: Item) => {
    const raw = flat(x.v, x.ve);
    const a = x.name === 'Content' && x.size > 160 ? t(`base64 text, ${num(x.size)} characters`, `base64 metin, ${num(x.size)} karakter`)
      : x === ver && /^\d+$/.test(raw) ? `${raw} · FBX ${(Number(raw) / 1000).toFixed(1)}`
        : x.dim >= 0 || x.n > 16 ? count(x.n, 'value', 'values', 'değer') + (x.dim >= 0 && x.dim !== x.n ? (Number.isFinite(x.dim) ? t(`, ${num(x.dim)} declared`, `, bildirilen ${num(x.dim)}`) : t(', far more declared', ', bildirilen çok daha fazla')) : '')
          : raw;
    return [a, x.name === 'Vertices' && x.n && x.n % 3 === 0 ? count(x.n / 3, 'vertex', 'vertices', 'köşe') : '', x.name === 'PolygonVertexIndex' && x.neg ? count(x.neg, 'polygon', 'polygons', 'çokgen') : '', isLink(x) ? ends(x).join(' → ') : '', x.open ? inside(x) : ''].filter(Boolean).join(' · ');
  };

  const lead = items.find((x) => x.kind === 'comment');
  const banner = lead && ASCII_COMMENT.test(';' + lead.name) ? lead : undefined;

  B.group(t('Header', 'Başlık'));
  const seen = new Set<string>();
  /** The top-level statement the current group belongs to, and the object inside Objects. */
  let top: Item | null = null;
  let sub: Item | null = null;
  // a comment above a top-level statement is part of its group
  let ahead: Item[] = [];
  const put = (x: Item) => {
    const n = x.e - x.o;
    if (x.kind === 'blank') B.add(x.o, n, 'str', t('Blank line', 'Boş satır'), '');
    else if (x.kind === 'comment') {
      if (x === banner) B.add(x.o, n, 'sig', t('Version comment', 'Sürüm yorumu'), x.name, t('A comment, since it starts with “;”, but its text marks the file as FBX and names the version.', '“;” ile başladığı için bir yorum; ama metni dosyanın FBX olduğunu gösterir ve sürümü söyler.'));
      else B.add(x.o, n, 'str', t('Comment', 'Yorum'), x.name);
    } else if (x.kind === 'tail') {
      B.add(x.o, n, 'dat', t('Trailing data', 'Sondaki veri'), by(n));
      B.trailing();
    } else if (x.kind === 'stray') {
      B.add(x.o, n, 'str', t('Unexpected text', 'Beklenmeyen metin'), flat(x.o, x.e), t('Text that is neither a statement, a comment nor a closing brace.', 'Ne ifade, ne yorum, ne de kapanış ayracı olan metin.'));
      if (!(cut && x.e >= b.length)) B.bad('error');
    } else if (x.kind === 'end') B.add(x.o, n, 'hdr', t('End of block', 'Blok sonu'), x.name);
    else {
      const first = !seen.has(x.name) && Object.hasOwn(D, x.name);
      seen.add(x.name);
      B.add(x.o, n, x.open || x === ver ? 'hdr' : x.vals[0]?.startsWith('"') ? 'str' : 'dat', x.name, value(x), first ? D[x.name] : '');
      if (x.dim >= 0 && x.dim !== x.n && !(cut && x.e >= b.length)) B.bad('warn');
    }
  };
  for (const x of items) {
    if (x.depth === 0 && x.kind !== 'end' && x.kind !== 'node') {
      ahead.push(x);
      continue;
    }
    // what stands before the first statement stays in the header group
    if (!top) (ahead.forEach(put), (ahead = []));
    if (x.kind === 'node' && x.depth === 0) (B.group(x.name), (top = x), (sub = null));
    else if (top?.name === 'Objects' && x.depth === 1 && x.kind === 'node' && x.open) (B.group(`Objects › ${x.name}`), (sub = x));
    else if (sub && x.kind === 'end' && x.depth === 0) (B.group('Objects'), (sub = null));
    ahead.forEach(put);
    ahead = [];
    put(x);
  }
  ahead.forEach(put);
  const capped = next < b.length;
  if (capped) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(next, b.length - next, 'dat', t('More nodes', 'Diğer düğümler'), by(b.length - next), t('Lines past the first 50 000 are not mapped one by one.', 'İlk 50 000 satırdan sonrakiler tek tek eşlenmez.'));
    B.partial(t('Only the first 50,000 lines are mapped; the rest of the file was not read.', 'Yalnızca ilk 50.000 satır eşlendi; dosyanın geri kalanı okunmadı.'));
  } else if (cut || !nodes.length) B.short(b.length);
  asciiTour();

  /** Records how a reader walks the text: the version, each top-level block to its closing brace, and inside Objects and Connections the first mesh and the first link. */
  function asciiTour() {
    const clip = (s: string) => (s.length > 60 ? s.slice(0, 60) + '…' : s);
    /** The bytes of an item without the indentation and the blank rest of its line. */
    const span = (x: Item): [number, number] => {
      let [o, e] = [x.o, x.e];
      while (o < e - 1 && isWs(b[o]!)) o++;
      while (e > o + 1 && isWs(b[e - 1]!)) e--;
      return [o, e - o];
    };
    if (banner) {
      const m = ASCII_COMMENT.exec(';' + banner.name)!;
      B.step(...span(banner), t(`Read the first comment: “${clip(banner.name)}”. It marks a text FBX file and names the version, ${m[1]}.${m[2]}. The binary form starts with “Kaydara FBX Binary” instead.`, `İlk yorumu oku: “${clip(banner.name)}”. Metin bir FBX dosyasını işaretler ve sürümü söyler: ${m[1]}.${m[2]}. İkili biçim bunun yerine “Kaydara FBX Binary” ile başlar.`));
    }
    else if (nodes[0]) B.step(...span(nodes[0]), t('There is no “; FBX …” comment: the file is known by its first statement, FBXHeaderExtension.', '“; FBX …” yorumu yok: dosya ilk ifadesinden, FBXHeaderExtension’dan tanınır.'));
    const tops = nodes.filter((x) => x.depth === 0);
    const kids = (up: Item) => nodes.filter((x) => x.up === up);
    const told = new Set<string>();
    /** True once for each part shown in detail. */
    const once = (k: string) => !told.has(k) && !!told.add(k);
    let used = 0;
    for (const [i, x] of tops.entries()) {
      // before version 6 every object is a top-level block of its own
      if (tops[i - 1]?.name === x.name) continue;
      let run = 1;
      while (tops[i + run]?.name === x.name) run++;
      const [o, n] = span(x);
      if (used >= TOUR_DETAIL - 6) {
        const last = tops.at(-1)!;
        B.step(...span(last), t(`Read the other ${count(tops.length - i, 'top-level statement', 'top-level statements', '')} the same way, up to “${clip(last.name)}” at ${hx(span(last)[0])}.`, `Kalan ${num(tops.length - i)} üst düzey ifadeyi de aynı biçimde, ${hx(span(last)[0])} konumundaki “${clip(last.name)}” ifadesine kadar oku.`));
        break;
      }
      used++;
      const vals = x.n ? clip(flat(x.v, x.ve)) : '';
      B.step(o, n, !x.open ? t(`Read the statement at ${hx(o)}: ${clip(x.name)}, with ${vals ? `the value ${vals}` : 'no value'}.`, `${hx(o)} konumundaki ifadeyi oku: ${clip(x.name)}, ${vals ? `değeri ${vals}` : 'değeri yok'}.`)
        : t(`Open the block “${clip(x.name)}”${vals ? ` (${vals})` : ''} at ${hx(o)}: it holds ${inside(x)}, `, `${hx(o)} konumundaki “${clip(x.name)}” bloğunu${vals ? ` (${vals})` : ''} aç: içinde ${inside(x)} var, `)
          + (x.close >= 0 ? t(`and its closing brace is at ${hx(x.close)}.`, `kapanış ayracı ${hx(x.close)} konumunda.`) : capped ? t('and it goes on past the lines this page reads.', 'bu sayfanın okuduğu satırlardan sonra da sürüyor.') : t('but the file ends before its closing brace.', 'ama dosya kapanış ayracından önce bitiyor.'))
        + (run > 1 ? t(` ${num(run - 1)} more “${clip(x.name)}” ${run === 2 ? 'follows' : 'follow'}.`, ` Ardından ${num(run - 1)} “${clip(x.name)}” daha gelir.`) : ''));
      if (x === ver?.up) B.step(...span(ver), t(`Inside it, FBXVersion gives the version: ${value(ver)}.`, `İçindeki FBXVersion sürümü verir: ${value(ver)}.`));
      if (x.name === 'Connections' && x.kids && once('link')) {
        const c = kids(x)[0]!;
        const [from, to] = ends(c);
        if (c.n >= 3) B.step(...span(c), t(`The first connection, ${clip(flat(c.v, c.ve))}, puts “${clip(from)}” under “${clip(to)}”.`, `İlk bağlantı, ${clip(flat(c.v, c.ve))}: “${clip(from)}”, “${clip(to)}” altına bağlanır.`) + (c.name === 'C' ? t(' A reader finds both by the IDs that start the objects.', ' Okuyucu ikisini de nesnelerin başındaki kimliklerle bulur.') : t(' Before version 7 the names themselves are the keys.', ' Sürüm 7’den önce anahtar, adların kendisidir.')));
      }
      if ((x.name !== 'Objects' && x.name !== 'Model') || told.has('mesh')) continue;
      const stop = tops[i + run]?.o ?? next;
      const vx = nodes.find((y) => y.name === 'Vertices' && y.n >= 3 && y.up && y.o > x.o && y.o < stop);
      if (!vx) continue;
      told.add('mesh');
      const mesh = vx.up!;
      const name = clip(unquote(mesh.vals.find((v) => v.includes('::')) ?? mesh.name));
      B.step(...span(vx), t(`The first mesh, “${name}”, starts with Vertices: ${value(vx)}. The first vertex is x ${vx.vals[0]}, y ${vx.vals[1]}, z ${vx.vals[2]}.`, `İlk ağ, “${name}”, Vertices ile başlar: ${value(vx)}. İlk köşe x ${vx.vals[0]}, y ${vx.vals[1]}, z ${vx.vals[2]}.`));
      const pi = kids(mesh).find((y) => y.name === 'PolygonVertexIndex');
      const k = pi ? pi.vals.findIndex((v) => /^-\d+$/.test(v)) : -1;
      if (pi && k >= 0) {
        const poly = pi.vals.slice(0, k + 1);
        const lastV = -Number(poly[k]) - 1;
        B.step(...span(pi), t(`PolygonVertexIndex says how they join: ${value(pi)}. The first polygon is ${poly.join(', ')}; the negative value ends it and stands for vertex ${-Number(poly[k])} − 1 = ${lastV}.`, `PolygonVertexIndex köşelerin nasıl birleştiğini söyler: ${value(pi)}. İlk çokgen ${poly.join(', ')}; negatif değer onu bitirir ve ${-Number(poly[k])} − 1 = ${lastV} numaralı köşeyi gösterir.`));
      }
    }
    const end = Math.max(0, next - 1);
    if (capped) B.step(next, b.length - next, t(`This page reads only the first ${num(items.length)} lines; the ${size(t, b.length - next)} from ${hx(next)} are not read.`, `Bu sayfa yalnızca ilk ${num(items.length)} satırı okur; ${hx(next)} konumundan başlayan ${size(t, b.length - next)} okunmaz.`));
    else B.step(end, 1, cut || !nodes.length ? t(`The file ends at ${hx(b.length)} in the middle of a statement or a block: it was cut.`, `Dosya ${hx(b.length)} konumunda, bir ifadenin ya da bloğun ortasında bitiyor: kesilmiş.`)
      : t(`The file ends at ${hx(b.length)} with every block closed, after ${count(nodes.length, 'statement', 'statements', '')}. The text form has no closing record.`, `Dosya ${hx(b.length)} konumunda, ${num(nodes.length)} ifadeden sonra ve bütün bloklar kapanmış olarak bitiyor. Metin biçiminin bir kapanış kaydı yoktur.`));
  }
}
