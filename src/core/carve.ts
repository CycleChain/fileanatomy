// Appended data and files hidden inside a file: bytes past the last structure the parser mapped (the
// overlay), files of known formats found by their signature inside unmapped regions, and the documented
// markers of self-extracting archives and installers. Nothing here runs or unpacks code: every finding is a
// byte pattern that the format's own documentation defines, plus that format's parser accepting the bytes.
import { at, hx } from './bytes';
import type { Lang, T } from './i18n';
import { builder } from './model';
import type { Builder, Model, Trait } from './model';

/** The registry entries carving needs (a Format from src/formats satisfies it). */
export interface Carvable {
  key: string;
  name: string;
  category: string;
  match: (b: Uint8Array) => boolean;
  parser: (b: Uint8Array, B: Builder) => void;
}

/**
 * Signatures worth looking for inside other files: [format key, magic, where the magic sits in the file].
 * The candidate is then confirmed by the registry's own match() and parser, so this table only says where to
 * look. Formats with a short or no fixed signature (BMP, MP3 frames, TGA, OBJ, gzip...) are left out: in
 * compressed data they would turn up by chance.
 */
const MAGIC: [string, string, number][] = [
  ['png', '\x89PNG\r\n\x1a\n', 0],
  ...['docx', 'xlsx', 'pptx', 'apk', 'zip'].map((k): [string, string, number] => [k, 'PK\x03\x04', 0]),
  ['elf', '\x7fELF', 0],
  ['jpeg', '\xff\xd8\xff', 0],
  ['gif', 'GIF8', 0],
  ...['webp', 'wav', 'avi'].map((k): [string, string, number] => [k, 'RIFF', 0]),
  ['flac', 'fLaC', 0],
  ['ogg', 'OggS', 0],
  // keyed on the byte after the leading zero: zero runs are common and would all be candidates
  ['wasm', 'asm\x01\0\0\0', 1],
  ['class', '\xca\xfe\xba\xbe', 0],
  ['sqlite', 'SQLite format 3\0', 0],
  ['pdf', '%PDF-', 0],
  ['pe', 'MZ', 0],
  ['macho', '\xcf\xfa\xed\xfe', 0],
  ...['avif', 'mov', 'mp4'].map((k): [string, string, number] => [k, 'ftyp', 4]),
  ['tar', 'ustar', 257],
  ['x509', '-----BEGIN ', 0],
  ['deb', '!<arch>\ndebian', 0],
  ...['mkv', 'webm'].map((k): [string, string, number] => [k, '\x1a\x45\xdf\xa3', 0]),
  ['sevenzip', "7z\xbc\xaf\x27\x1c", 0],
  ['rar', 'Rar!\x1a\x07', 0],
  ['msi', '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 0],
  ['gltf', 'glTF', 0],
  ['fbx', 'Kaydara FBX Binary', 0],
  ['blend', 'BLENDER', 0],
  ['dds', 'DDS |', 0],
];

/** A JPEG's first marker after SOI: APPn, DQT, DHT, SOF0-3 or COM. Three bytes alone are too common. */
const jpegNext = (v: number) => (v >= 0xe0 && v <= 0xef) || v === 0xdb || v === 0xc4 || (v >= 0xc0 && v <= 0xc3) || v === 0xfe;

/** Extra checks for signatures too short to trust: an MZ stub must point at a PE header, a header's fixed fields must hold valid values. */
function plausible(key: string, b: Uint8Array, o: number) {
  if (key === 'jpeg') return jpegNext(b[o + 3] ?? 0);
  // ELF: EI_CLASS and EI_DATA are 1 or 2, EI_VERSION is 1
  if (key === 'elf') return (b[o + 4] === 1 || b[o + 4] === 2) && (b[o + 5] === 1 || b[o + 5] === 2) && b[o + 6] === 1;
  // 64-bit little-endian Mach-O: a CPU type and at least one load command
  if (key === 'macho') return o + 20 <= b.length && (b[o + 4]! | b[o + 5]! | b[o + 6]! | b[o + 7]!) !== 0 && (b[o + 16]! | b[o + 17]! | b[o + 18]! | b[o + 19]!) !== 0;
  // PNG: the first chunk is IHDR, 13 bytes long
  if (key === 'png') return at(b, o + 8, '\0\0\0\x0dIHDR');
  // WebAssembly: a known section id with a non-zero size follows the header (no section is empty)
  if (key === 'wasm') return (b[o + 8] ?? 99) <= 12 && !!b[o + 9];
  if (key === 'pe') {
    if (o + 0x40 > b.length) return false;
    const lfanew = b[o + 0x3c]! | (b[o + 0x3d]! << 8) | (b[o + 0x3e]! << 16) | (b[o + 0x3f]! << 24);
    return lfanew >= 0x40 && lfanew < 0x10000 && at(b, o + lfanew, 'PE\0\0');
  }
  return true;
}

/** Most unmapped bytes searched for signatures; a bigger file is searched in its first and last halves of this. */
export const SCAN_MAX = 32 << 20;
/** Embedded files reported per file. */
const FOUND_MAX = 24;
/** An embedded file up to this size is parsed to find where it ends; a bigger one runs to the end of its region. */
const PARSE_MAX = 4 << 20;
/** Overlay bytes searched for installer markers: their headers sit at the start of the appended data. */
const MARK_MAX = 4 << 20;

/** Candidates whose signature matched but that match() or the parser rejected, per file: past this, the scan stops. */
const REJECT_MAX = 4096;
/** Milliseconds a file's scan may take; past it, the scan stops, so no input keeps the parse worker busy. */
const TIME_MAX = 150;

/** Shannon entropy in bits per byte of b[a, z); past 4 MiB, an even sample of the bytes. */
export function entropy(b: Uint8Array, a: number, z: number) {
  const h = new Float64Array(256);
  const step = Math.max(1, Math.floor((z - a) / (4 << 20)));
  let n = 0;
  for (let i = a; i < z; i += step, n++) h[b[i]!]!++;
  let e = 0;
  for (const c of h) if (c) e -= (c / n) * Math.log2(c / n);
  return e;
}

function find(b: Uint8Array, needle: string, a: number, z: number) {
  const first = needle.charCodeAt(0);
  for (let i = b.indexOf(first, a); i >= 0 && i + needle.length <= z; i = b.indexOf(first, i + 1)) if (at(b, i, needle)) return i;
  return -1;
}

interface Hit {
  f: Carvable;
  o: number;
  /** End of the embedded file; the region's end when the parser could not say. */
  z: number;
  /** z came from the parser. */
  exact: boolean;
}

/**
 * Parses b[o, z) as format f; the end of its last mapped field, or -1 when the parser rejects the bytes:
 * it throws, flags a field as wrong or says the data is cut short. Trailing-data fields do not count.
 */
function mappedEnd(f: Carvable, b: Uint8Array, o: number, z: number, t: T) {
  const B = builder(t);
  try {
    f.parser(b.subarray(o, z), B);
  } catch {
    return -1;
  }
  const { fields, groups, short } = B.done(b.subarray(o, z));
  if (short !== undefined) return -1;
  let end = 0;
  for (const x of fields) {
    if (x.bad) return -1;
    if (x.k !== 'gap' && !TRAILING.has(x.name) && !TRAILING.has(groups[x.gi]!.name)) end = x.o + x.n;
  }
  // a signature followed by nothing the parser understands is a chance match
  return end >= 32 ? o + end : -1;
}

/** Each distinct signature once, with where it sits and the format keys that use it. */
const SIGS = [...new Map(MAGIC.map(([k, magic, off]) => [magic, { key: k, magic, off, keys: MAGIC.filter((x) => x[1] === magic).map((x) => x[0]) }])).values()];
/** Signatures by their first byte, so most bytes cost one table lookup. */
const BY: (typeof SIGS)[] = Array.from({ length: 256 }, () => []);
for (const s of SIGS) BY[s.magic.charCodeAt(0)]!.push(s);
const WANT = new Uint8Array(256).map((_, i) => (BY[i]!.length ? 1 : 0));

/** What one file's scan may still spend: rejected candidates left and the time it must stop by. */
interface Work {
  left: number;
  until: number;
}
const spent = (w: Work) => w.left <= 0 || performance.now() > w.until;

/** Per registry, the entries that own each signature, in registry order; built once, carve runs on every parse. */
const OWNERS = new WeakMap<Carvable[], Map<string, Carvable[]>>();

/** Files of known formats inside b[a, z), found by signature and confirmed by match() and the parser. */
function scan(b: Uint8Array, a: number, z: number, owners: Map<string, Carvable[]>, t: T, out: Hit[], w: Work) {
  for (let i = a; i < z && out.length < FOUND_MAX; i++) {
    if (!(i & 0xffff) && spent(w)) return;
    if (!WANT[b[i]!]) continue;
    for (const s of BY[b[i]!]!) {
      const o = i - s.off;
      if (o < a || !at(b, i, s.magic) || !plausible(s.key, b, o)) continue;
      const slice = b.subarray(o, z);
      // only the formats that own this signature are asked, in registry order (a ZIP may be a DOCX or an APK)
      const f = owners.get(s.magic)!.find((x) => x.match(slice));
      const small = z - o <= PARSE_MAX;
      const end = !f ? -1 : small ? mappedEnd(f, b, o, z, t) : z;
      if (end < 0) {
        w.left--;
        if (spent(w)) return;
        continue;
      }
      out.push({ f: f!, o, z: end, exact: small });
      i = end - 1; // what is inside an embedded file belongs to it
      break;
    }
  }
}

/**
 * Groups in which parsers map bytes past the end of their format, in both languages.
 * shortcut: matched by name; move to a Builder flag if a parser names its trailing group differently.
 */
const TRAILING = new Set(['Trailing data', 'Sondaki veri', 'Artık veri', 'Overlay', 'Ek veri (overlay)']);

/** Findings about the unmapped parts of a parsed file; `formats` is the registry, in detection order. */
export function carve(m: Model, b: Uint8Array, formats: Carvable[], lang: Lang, t: T): Trait[] {
  const out: Trait[] = [];
  if (m.full || !b.length) return out;
  // digit grouping by hand: toLocaleString is slow, and this runs on every parse
  const n = (x: number) => String(x).replace(/\B(?=(\d{3})+$)/g, lang === 'tr' ? '.' : ',');
  const host = formats.find((f) => f.name === m.fmt);
  const exe = !!host && ['pe', 'elf', 'macho'].includes(host.key);
  const last = m.fields[m.fields.length - 1];
  const tail = m.groups[m.groups.length - 1];
  // a parse that stopped on an error leaves its unread rest unmapped: that is not data past the structure's end
  const overlay: { o: number; n: number } | null =
    m.raw || m.err
      ? null
      : last?.k === 'gap'
        ? last
        : tail && TRAILING.has(tail.name) && tail.o + tail.n === b.length
          ? tail
          : last && TRAILING.has(last.name)
            ? last
            : null;
  if (overlay) {
    const e = entropy(b, overlay.o, overlay.o + overlay.n);
    const zero = e === 0 && b[overlay.o] === 0;
    out.push({
      kind: 'overlay',
      name: t('Appended data (overlay)', 'Eklenmiş veri (overlay)'),
      detail: `${n(overlay.n)} byte · ${t('entropy', 'entropi')} ${e.toFixed(2).replace('.', lang === 'tr' ? ',' : '.')}`,
      why: t(
        `The ${m.fmt} structure ends at ${hx(overlay.o)}, but the file goes on for ${n(overlay.n)} more bytes that no part of the format points to. ` +
          (zero ? 'They are all zero: likely padding.' : e > 7.5 ? 'Their entropy is near 8 bits per byte: likely compressed or encrypted data.' : e < 4 ? 'Their entropy is low: likely text, tables or padding.' : 'Their entropy is moderate: mixed data.'),
        `${m.fmt} yapısı ${hx(overlay.o)} konumunda bitiyor, ama dosya formatın hiçbir yerinden gösterilmeyen ${n(overlay.n)} byte daha sürüyor. ` +
          (zero ? 'Hepsi sıfır: büyük olasılıkla dolgu.' : e > 7.5 ? 'Entropileri byte başına 8 bite yakın: büyük olasılıkla sıkıştırılmış ya da şifreli veri.' : e < 4 ? 'Entropileri düşük: büyük olasılıkla metin, tablo ya da dolgu.' : 'Entropileri orta düzeyde: karışık veri.'),
      ),
      o: overlay.o,
      n: overlay.n,
    });
  }
  // unmapped regions, the overlay first; past SCAN_MAX in all, the rest is not searched
  const gaps: { o: number; n: number }[] = m.fields.filter((f) => f.k === 'gap' && f.n >= 8 && (!overlay || f.o < overlay.o));
  if (overlay) gaps.unshift(overlay);
  const hits: Hit[] = [];
  let budget = SCAN_MAX;
  let owners = OWNERS.get(formats);
  if (!owners) OWNERS.set(formats, (owners = new Map(SIGS.map((s) => [s.magic, formats.filter((f) => s.keys.includes(f.key))]))));
  const w: Work = { left: REJECT_MAX, until: performance.now() + TIME_MAX };
  for (const g of gaps) {
    if (budget <= 0 || hits.length >= FOUND_MAX || spent(w)) break;
    const len = Math.min(g.n, budget);
    budget -= len;
    scan(b, g.o, g.o + len, owners, t, hits, w);
  }
  const ARCHIVE = new Set(['zip', 'sevenzip', 'rar']);
  for (const h of hits) {
    const inOverlay = overlay && h.o >= overlay.o;
    out.push({
      kind: 'embedded',
      name: h.f.name,
      detail: `${n(h.z - h.o)} byte @ ${hx(h.o)}`,
      why: t(
        `The bytes at ${hx(h.o)} carry the ${h.f.name} signature and the ${h.f.name} reader accepts them, inside a region the ${m.fmt} structure does not use. ` +
          (h.exact ? 'The range is what that reader maps.' : 'The range runs to the end of the unmapped region; the embedded file may be shorter.'),
        `${hx(h.o)} konumundaki byte’lar ${h.f.name} imzasını taşıyor ve ${h.f.name} okuyucusu onları kabul ediyor; bu bölgeyi ${m.fmt} yapısı kullanmıyor. ` +
          (h.exact ? 'Aralık, o okuyucunun eşlediği kısım.' : 'Aralık, tanımsız bölgenin sonuna kadar uzanıyor; gömülü dosya daha kısa olabilir.'),
      ),
      o: h.o,
      n: h.z - h.o,
    });
    if (exe && inOverlay && ARCHIVE.has(h.f.key))
      out.push({
        kind: 'installer',
        name: t('Self-extracting archive', 'Kendi kendini açan arşiv'),
        detail: h.f.name,
        why: t(
          `A ${h.f.name} archive is appended to this executable at ${hx(h.o)}, past the end of its own structure. Programs built this way unpack the archive from their own file when run; likely a self-extracting archive or an installer.`,
          `Bu çalıştırılabilir dosyanın kendi yapısının bittiği yerden sonra, ${hx(h.o)} konumuna bir ${h.f.name} arşivi eklenmiş. Böyle derlenen programlar çalışınca arşivi kendi dosyalarından açar; büyük olasılıkla kendi kendini açan bir arşiv ya da kurulum programı.`,
        ),
        o: h.o,
        n: h.f.key === 'sevenzip' ? 6 : 4,
      });
  }
  if (exe && overlay) {
    const a = overlay.o;
    const z = Math.min(b.length, a + MARK_MAX);
    // NSIS: the first header is flags, 0xDEADBEEF, "NullsoftInst", header size, data size (fileform.h)
    const ns = find(b, 'NullsoftInst', a, z);
    if (ns >= a + 8 && at(b, ns - 4, '\xef\xbe\xad\xde'))
      out.push({
        kind: 'installer',
        name: 'NSIS',
        why: t(
          `The appended data holds the NSIS first header at ${hx(ns - 8)}: the value 0xDEADBEEF followed by the text "NullsoftInst", which the Nullsoft installer writes in front of its compressed script and files.`,
          `Eklenmiş veri ${hx(ns - 8)} konumunda NSIS ilk başlığını içeriyor: 0xDEADBEEF değeri ve ardından "NullsoftInst" metni; Nullsoft kurulum programı bunu sıkıştırılmış betiğinin ve dosyalarının önüne yazar.`,
        ),
        o: ns - 8,
        n: Math.min(28, b.length - ns + 8),
      });
    // Inno Setup: the setup data starts with a 64-byte ID, "Inno Setup Setup Data (<version>)"
    const ID = 'Inno Setup Setup Data (';
    const is = find(b, ID, a, z);
    if (is >= 0) {
      let e = is + ID.length;
      while (e < is + 64 && e < b.length && b[e] !== 0) e++;
      const id = new TextDecoder('latin1').decode(b.subarray(is, e));
      out.push({
        kind: 'installer',
        name: 'Inno Setup',
        detail: /\(([\d.]+)\)/.exec(id)?.[1] ?? '',
        why: t(
          `The appended data holds the Inno Setup ID "${id}" at ${hx(is)}, the text that starts Inno Setup's setup data; the version in it is the one that built the installer.`,
          `Eklenmiş veri ${hx(is)} konumunda Inno Setup kimliği "${id}" metnini içeriyor; bu, Inno Setup kurulum verisinin başındaki metin ve içindeki sürüm, kurulum programını derleyen sürüm.`,
        ),
        o: is,
        n: e - is,
      });
    }
  }
  return out;
}
