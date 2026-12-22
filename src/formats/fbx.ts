import { at, by, hx, reader } from '../core/bytes';
import type { Int } from '../core/bytes';
import { size } from '../core/model';
import type { Builder } from '../core/model';

const MAGIC = 'Kaydara FBX Binary  \0';
const MAX_NODES = 50_000;
const MAX_DEPTH = 32;
const MAX_PROPS = 10_000;
/** Tour steps spent on top-level records one by one before the rest are summed up in one step. */
const TOUR_DETAIL = 30;
const FOOTER_MAGIC = '\xf8\x5a\x8c\x6a\xde\xf5\xd9\x7e\xec\xe9\x0c\xe3\x75\x8f\x29\x0b';

export const fbxMatch = (b: Uint8Array) => at(b, 0, MAGIC) && b.length >= 27;

const ARRAY: Record<string, [string, number]> = { f: ['float32', 4], d: ['float64', 8], l: ['int64', 8], i: ['int32', 4], b: ['bool', 1] };

/** Binary FBX: a header, then a tree of node records, each with typed properties and nested nodes. */
export function fbx(b: Uint8Array, B: Builder) {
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
      val = c === 'Y' ? String((r.u16(o + 1) << 16) >> 16) : c === 'C' ? char(b[o + 1]!) : c === 'Z' ? String((b[o + 1]! << 24) >> 24) : c === 'I' ? String(r.u32(o + 1) | 0) : c === 'F' ? String(dv.getFloat32(o + 1, le)) : c === 'D' ? String(dv.getFloat64(o + 1, le)) : String(BigInt.asIntN(64, r.big(o + 1)));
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

  /** Properties of the node starting at p; returns their end. */
  const props = (p: number, n: number, z: number) => {
    for (let i = 0; i < Math.min(n, MAX_PROPS) && p < z; i++) {
      const x = prop(p, z);
      if (!x) break;
      B.add(p, x.len, x.c === 'S' ? 'str' : 'dat', t(`Property ${i}`, `Özellik ${i}`), x.val, i ? '' : t('A type code, then the value: Y int16, C one byte (0 or 1 for false or true, or a letter), Z int8, I int32, F float, D double, L int64, S string, R raw, and arrays f d l i b with a count, an encoding (1 = zlib) and a byte length.', 'Bir tür kodu, ardından değer: Y int16, C tek byte (yanlış ya da doğru için 0 ya da 1, ya da bir harf), Z int8, I int32, F float, D double, L int64, S dize, R ham ve sayı, kodlama (1 = zlib) ve byte uzunluğu taşıyan f d l i b dizileri.'));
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
      const q = props(ps, np, pe);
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
