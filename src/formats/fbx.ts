import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

const MAGIC = 'Kaydara FBX Binary  \0';
const MAX_NODES = 50_000;
const MAX_DEPTH = 32;
const MAX_PROPS = 10_000;

export const fbxMatch = (b: Uint8Array) => at(b, 0, MAGIC) && b.length >= 27;

const ARRAY: Record<string, [string, number]> = { f: ['float32', 4], d: ['float64', 8], l: ['int64', 8], i: ['int32', 4], b: ['bool', 1] };

/** Binary FBX: a header, then a tree of node records, each with typed properties and nested nodes. */
export function fbx(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  B.group(t('Header', 'Başlık'));
  if (b.length < 23) return;
  B.add(0, 21, 'sig', t('Magic', 'Sihirli değer'), 'Kaydara FBX Binary', t('"Kaydara FBX Binary", two spaces and a zero byte; Kaydara made the format before Autodesk.', '"Kaydara FBX Binary", iki boşluk ve bir sıfır byte; formatı Autodesk’ten önce Kaydara yaptı.'));
  B.add(21, 2, 'hdr', t('Unknown', 'Bilinmeyen'), '1A 00', t('Always 1A 00.', 'Her zaman 1A 00.'));
  if (b.length < 27) return;
  const version = r.u32(23);
  B.add(23, 4, 'hdr', t('Version', 'Sürüm'), `${version} · FBX ${(version / 1000).toFixed(1)}`, t('7500 and later widen the node record offsets and lengths to 64 bits.', '7500 ve sonrası düğüm kaydı konum ve uzunluklarını 64 bite genişletir.'));
  const wide = version >= 7500;
  const W = wide ? 8 : 4;
  const head = 3 * W + 1;
  const num = (o: number) => (wide ? Number(r.big(o)) : r.u32(o));
  let nodes = 0;
  let stopped = -1;
  let closed = false;

  /** Properties of the node starting at p; returns their end. */
  const props = (p: number, n: number, z: number) => {
    for (let i = 0; i < Math.min(n, MAX_PROPS) && p < z; i++) {
      const c = String.fromCharCode(b[p]!);
      const o = p;
      let val: string;
      let len: number;
      if ('YCIFDL'.includes(c)) {
        len = 1 + { Y: 2, C: 1, I: 4, F: 4, D: 8, L: 8 }[c as 'Y']!;
        if (o + len > z) break;
        val = c === 'Y' ? String((r.u16(o + 1) << 16) >> 16) : c === 'C' ? (b[o + 1] ? 'true' : 'false') : c === 'I' ? String(r.u32(o + 1) | 0) : c === 'F' ? String(dv.getFloat32(o + 1, true)) : c === 'D' ? String(dv.getFloat64(o + 1, true)) : String(BigInt.asIntN(64, r.big(o + 1)));
        val = `${c} · ${val}`;
      } else if (c === 'S' || c === 'R') {
        if (o + 5 > z) break;
        const sl = r.u32(o + 1);
        len = 5 + sl;
        if (o + len > z) break;
        // FBX joins a name and its class with 00 01: "Cube\0\x01Geometry" reads Cube::Geometry
        val = c === 'S' ? `S · "${new TextDecoder().decode(b.subarray(o + 5, o + 5 + Math.min(sl, 200))).replace('\0\x01', '::')}"` : `R · ${by(sl)}`;
      } else if (ARRAY[c]) {
        if (o + 13 > z) break;
        const [ty, sz] = ARRAY[c]!;
        const count = r.u32(o + 1);
        const enc = r.u32(o + 5);
        const cl = r.u32(o + 9);
        len = 13 + cl;
        if (o + len > z) break;
        val = `${c} · ${ty}[${count}]${enc === 1 ? t(`, zlib ${by(cl)} of ${by(count * sz)}`, `, zlib ${by(count * sz)} içinden ${by(cl)}`) : ''}`;
      } else break;
      B.add(o, len, c === 'S' ? 'str' : 'dat', t(`Property ${i}`, `Özellik ${i}`), val, i ? '' : t('A type code, then the value: Y int16, C bool, I int32, F float, D double, L int64, S string, R raw, and arrays f d l i b with a count, an encoding (1 = zlib) and a byte length.', 'Bir tür kodu, ardından değer: Y int16, C bool, I int32, F float, D double, L int64, S dize, R ham ve sayı, kodlama (1 = zlib) ve byte uzunluğu taşıyan f d l i b dizileri.'));
      p = o + len;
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
  const top = list(27, b.length, 0, '');
  if (stopped >= 0) {
    B.group(t('Rest of the file', 'Dosyanın geri kalanı'));
    B.add(stopped, b.length - stopped, 'dat', t('More nodes', 'Diğer düğümler'), by(b.length - stopped), t('Nodes past the first 50 000 or nested too deep are not mapped one by one.', 'İlk 50 000 düğümden sonrakiler ya da çok derindekiler tek tek eşlenmez.'));
    return;
  }
  // the top-level list closes with a null record and the file with a footer that ends in a fixed 16-byte magic
  if (!closed) B.short(top);
  else if (!at(b, b.length - 16, '\xf8\x5a\x8c\x6a\xde\xf5\xd9\x7e\xec\xe9\x0c\xe3\x75\x8f\x29\x0b')) B.short(b.length);
  if (top < b.length) {
    B.group(t('Footer', 'Alt bilgi'));
    B.add(top, b.length - top, 'dat', t('Footer', 'Alt bilgi'), by(b.length - top), t('A 16-byte footer ID, padding to 16 bytes, the version again, 120 zero bytes and a fixed 16-byte magic.', '16 byte’lık alt bilgi kimliği, 16 byte’a dolgu, yeniden sürüm, 120 sıfır byte ve sabit 16 byte’lık sihirli değer.'));
  }
}
