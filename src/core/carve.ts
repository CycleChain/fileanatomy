// Appended data and files hidden inside a file: bytes past the last structure the parser mapped (the
// overlay), files of known formats found by their signature inside unmapped regions, and the documented
// markers of self-extracting archives and installers. Nothing here runs or unpacks code: every finding is a
// byte pattern that the format's own documentation defines, plus that format's parser accepting the bytes.
import { at, crc32, hx } from './bytes';
import type { Lang, T } from './i18n';
import { builder } from './model';
import type { Builder, Field, Model, Trait } from './model';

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
export const MAGIC: [string, string, number][] = [
  ['png', '\x89PNG\r\n\x1a\n', 0],
  ...['docx', 'xlsx', 'pptx', 'apk', 'zip'].map((k): [string, string, number] => [k, 'PK\x03\x04', 0]),
  ['elf', '\x7fELF', 0],
  ['jpeg', '\xff\xd8\xff', 0],
  ['gif', 'GIF8', 0],
  ...['webp', 'wav', 'avi'].map((k): [string, string, number] => [k, 'RIFF', 0]),
  ['rf64', 'RF64', 0],
  ['rf64', 'BW64', 0],
  ['aiff', 'FORM', 0],
  ['caf', 'caff\0\x01\0\0', 0],
  ['flac', 'fLaC', 0],
  ['ogg', 'OggS', 0],
  // keyed on the byte after the leading zero: zero runs are common and would all be candidates
  ['wasm', 'asm\x01\0\0\0', 1],
  ['class', '\xca\xfe\xba\xbe', 0],
  ['sqlite', 'SQLite format 3\0', 0],
  ['pdf', '%PDF-', 0],
  ['pe', 'MZ', 0],
  ['macho', '\xcf\xfa\xed\xfe', 0],
  ...['avif', 'heic', 'mov', 'mp4'].map((k): [string, string, number] => [k, 'ftyp', 4]),
  ['tar', 'ustar', 257],
  ['x509', '-----BEGIN ', 0],
  ['deb', '!<arch>\ndebian', 0],
  ['ar', '!<arch>\n', 0],
  ...['mkv', 'webm'].map((k): [string, string, number] => [k, '\x1a\x45\xdf\xa3', 0]),
  ['sevenzip', "7z\xbc\xaf\x27\x1c", 0],
  ['rar', 'Rar!\x1a\x07', 0],
  ['xz', '\xfd7zXZ\0', 0],
  ['msi', '\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1', 0],
  ['gltf', 'glTF', 0],
  ['fbx', 'Kaydara FBX Binary', 0],
  ['blend', 'BLENDER', 0],
  ['dds', 'DDS |', 0],
  ['dcx', '\xb1\x68\xde\x3a', 0],
  ['md2', 'IDP2\x08\0\0\0', 0],
  ['psd', '8BPS', 0],
  ['gguf', 'GGUF', 0],
];

/** Segments and fill bytes followed from a JPEG's start; its headers have far fewer. */
const JPEG_STEPS = 1000;

/** The segments after SOI lead by their lengths to a frame header and then a scan. Three signature bytes alone are too common in compressed data. */
function jpegChain(b: Uint8Array, o: number) {
  let frame = false;
  for (let p = o + 2, k = 0; k < JPEG_STEPS && b[p] === 0xff; k++) {
    const m = b[p + 1] ?? 0;
    if (m === 0xff) {
      p++;
      continue;
    }
    if (m === 0xda) return frame;
    const n = ((b[p + 2] ?? 0) << 8) | (b[p + 3] ?? 0);
    // codes below C0 and D0-D9 do not stand between the segments of a header
    if (m < 0xc0 || (m >= 0xd0 && m <= 0xd9) || n < 2) return false;
    frame ||= m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    p += 2 + n;
  }
  return false;
}

/** Extra checks for signatures too short to trust: an MZ stub must point at a PE header, a header's fixed fields must hold valid values. */
function plausible(key: string, b: Uint8Array, o: number) {
  if (key === 'jpeg') return jpegChain(b, o);
  // GIF: four letters turn up by chance in data as large as model weights, so both versions are spelled out
  if (key === 'gif') return at(b, o, 'GIF87a') || at(b, o, 'GIF89a');
  // FORM is a common piece of text, and other IFF files start with it too
  if (key === 'aiff') return at(b, o + 8, 'AIF');
  // ELF: EI_CLASS and EI_DATA are 1 or 2, EI_VERSION is 1
  if (key === 'elf') return (b[o + 4] === 1 || b[o + 4] === 2) && (b[o + 5] === 1 || b[o + 5] === 2) && b[o + 6] === 1;
  // 64-bit little-endian Mach-O: a CPU type and at least one load command
  if (key === 'macho') return o + 20 <= b.length && (b[o + 4]! | b[o + 5]! | b[o + 6]! | b[o + 7]!) !== 0 && (b[o + 16]! | b[o + 17]! | b[o + 18]! | b[o + 19]!) !== 0;
  // XZ: the CRC-32 of the stream flags; programs that know the format hold its signature too
  if (key === 'xz') return o + 12 <= b.length && crc32(b, o + 6, o + 8) === (b[o + 8]! | (b[o + 9]! << 8) | (b[o + 10]! << 16) | (b[o + 11]! << 24)) >>> 0;
  // ar: the first member header is closed by its two fixed bytes
  if (key === 'ar') return at(b, o + 66, '`\n');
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

/** Most bytes searched for signatures; past this, the scan stops and says how far it got. */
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
 * it throws, flags a field as wrong or says the data is cut short. Trailing-data fields do not count, but a
 * parser may flag a size because of them (WAV), so the bytes before them get a second look on their own.
 */
function mappedEnd(f: Carvable, b: Uint8Array, o: number, z: number, t: T, again = false): number {
  const B = { ...builder(t), quick: true };
  try {
    f.parser(b.subarray(o, z), B);
  } catch {
    return -1;
  }
  const { fields, short } = B.done(b.subarray(o, z));
  if (short !== undefined) return -1;
  let end = 0;
  for (const x of fields) if (x.k !== 'gap' && !trailing(x)) end = x.o + x.n;
  if (fields.some((x) => x.bad)) return !again && end && fields.some(trailing) ? mappedEnd(f, b, o, o + end, t, true) : -1;
  // a signature followed by nothing the parser understands is a chance match
  return end >= 32 ? o + end : -1;
}

/** Each distinct signature once, with where it sits and the format keys that use it. */
const SIGS = [...new Map(MAGIC.map(([k, magic, off]) => [magic, { key: k, magic, off, keys: MAGIC.filter((x) => x[1] === magic).map((x) => x[0]) }])).values()];
/** Signatures by their first byte, so most bytes cost one table lookup. */
const BY: (typeof SIGS)[] = Array.from({ length: 256 }, () => []);
for (const s of SIGS) BY[s.magic.charCodeAt(0)]!.push(s);
const WANT = new Uint8Array(256).map((_, i) => (BY[i]!.length ? 1 : 0));

/** What one file's scan may still spend: rejected candidates left and the time it must stop by; `full` has no cap. */
interface Work {
  left: number;
  until: number;
  full: boolean;
  /** Bytes searched in the regions finished so far, of `total`. */
  done: number;
  total: number;
  tick?: (done: number, total: number) => void;
}
const spent = (w: Work) => !w.full && (w.left <= 0 || performance.now() > w.until);

/** Per registry, the entries that own each signature, in registry order; built once, carve runs on every parse. */
const OWNERS = new WeakMap<Carvable[], Map<string, Carvable[]>>();

/**
 * Files of known formats inside b[a, z), found by signature and confirmed by match() and the parser; where the
 * search stopped (z when it got through). A signature at the start of a data field (`own`: start to end) is the
 * payload the host format documents there (a ZIP entry, a PDF image stream), so the whole field is passed over.
 */
function scan(b: Uint8Array, a: number, z: number, owners: Map<string, Carvable[]>, t: T, out: Hit[], w: Work, own: Map<number, number>) {
  let i = a;
  for (; i < z && out.length < FOUND_MAX; i++) {
    if (!(i & 0xffff)) {
      if (spent(w)) return i;
      if (!(i & 0xfffff)) w.tick?.(w.done + i - a, w.total);
    }
    if (!WANT[b[i]!]) continue;
    for (const s of BY[b[i]!]!) {
      const o = i - s.off;
      if (o < a || !at(b, i, s.magic) || !plausible(s.key, b, o)) continue;
      const e = own.get(o);
      // skip only forward: a field no longer than the signature's offset ends before i, and is no file start
      if (e !== undefined && e - 1 > i) {
        i = e - 1;
        break;
      }
      const slice = b.subarray(o, z);
      // only the formats that own this signature are asked, in registry order (a ZIP may be a DOCX or an APK)
      const f = owners.get(s.magic)!.find((x) => x.match(slice));
      const small = z - o <= PARSE_MAX;
      const end = !f ? -1 : small ? mappedEnd(f, b, o, z, t) : z;
      if (end < 0) {
        w.left--;
        if (spent(w)) return i;
        continue;
      }
      out.push({ f: f!, o, z: end, exact: small });
      i = Math.max(i, end - 1); // what is inside an embedded file belongs to it; never step back
      break;
    }
  }
  return Math.min(i, z);
}

/** The field holds bytes past the end of its format. */
const trailing = (x: Field) => !!x.tail;

/** The field the byte at `o` belongs to (fields are sorted and contiguous). */
function fieldOf(m: Model, o: number) {
  let lo = 0;
  let hi = m.fields.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (m.fields[mid]!.o <= o) lo = mid;
    else hi = mid - 1;
  }
  return m.fields[lo];
}

/** How a scan runs: `full` drops the time, size and rejection caps (an explicit request); `tick` hears its progress. */
export interface CarveOptions {
  full?: boolean;
  tick?: (done: number, total: number) => void;
}

/**
 * Findings about the unmapped and data parts of a parsed file; `formats` is the registry, in detection order.
 * When the search for embedded files stops at its cap, it sets `m.scan` to how far it got.
 */
export function carve(m: Model, b: Uint8Array, formats: Carvable[], lang: Lang, t: T, opt: CarveOptions = {}): Trait[] {
  const out: Trait[] = [];
  delete m.scan;
  if (m.full || !b.length) return out;
  // digit grouping by hand: toLocaleString is slow, and this runs on every parse
  const n = (x: number) => String(x).replace(/\B(?=(\d{3})+$)/g, lang === 'tr' ? '.' : ',');
  const host = formats.find((f) => f.name === m.fmt);
  const exe = !!host && ['pe', 'elf', 'macho'].includes(host.key);
  const last = m.fields[m.fields.length - 1];
  // the trailing fields that run to the end of the file, as one region
  let first = m.fields.length;
  while (first > 0 && trailing(m.fields[first - 1]!)) first--;
  // a parse that stopped on an error leaves its unread rest unmapped: that is not data past the structure's end
  const overlay: { o: number; n: number } | null =
    m.raw || m.err ? null : last?.k === 'gap' ? last : first < m.fields.length ? { o: m.fields[first]!.o, n: b.length - m.fields[first]!.o } : null;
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
  // Regions searched: runs of unmapped, data, text and trailing fields, since a file appended or hidden there may
  // start inside a field the host parser mapped (a PDF reads the whitespace at a PNG's start as its own). Runs
  // with unmapped or trailing bytes go first, the overlay before all; past SCAN_MAX in all, the scan stops.
  // An executable's sections are loaded content in their own right (a PE's .rsrc holds PNG icons, a Mach-O's
  // __DATA holds images) that its parser maps as one data field, so only its unmapped and trailing bytes count.
  const loose = (f: Field) => f.k === 'gap' || (!exe && (f.k === 'dat' || f.k === 'str')) || trailing(f);
  const runs: { o: number; n: number; odd: boolean }[] = [];
  const own = new Map<number, number>();
  for (const f of m.fields) {
    if (!loose(f)) continue;
    const odd = f.k === 'gap' || trailing(f);
    if (!odd) own.set(f.o, f.o + f.n);
    const r = runs[runs.length - 1];
    if (r && r.o + r.n === f.o) {
      r.n += f.n;
      r.odd ||= odd;
    } else runs.push({ o: f.o, n: f.n, odd });
  }
  const rank = (r: (typeof runs)[number]) => (overlay && r.o <= overlay.o && overlay.o < r.o + r.n ? 0 : r.odd ? 1 : 2);
  const regions = runs.filter((r) => r.n >= 8).sort((x, y) => rank(x) - rank(y) || x.o - y.o);
  const hits: Hit[] = [];
  let owners = OWNERS.get(formats);
  if (!owners) OWNERS.set(formats, (owners = new Map(SIGS.map((s) => [s.magic, formats.filter((f) => s.keys.includes(f.key))]))));
  const total = regions.reduce((a, r) => a + r.n, 0);
  const w: Work = { left: opt.full ? Infinity : REJECT_MAX, until: performance.now() + TIME_MAX, full: !!opt.full, done: 0, total, tick: opt.tick };
  let stopped = false;
  for (const g of regions) {
    if (hits.length >= FOUND_MAX) break;
    const len = opt.full ? g.n : Math.min(g.n, SCAN_MAX - w.done);
    const stop = len > 0 && !spent(w) ? scan(b, g.o, g.o + len, owners, t, hits, w, own) : g.o;
    w.done += stop - g.o;
    if (stop < g.o + g.n && hits.length < FOUND_MAX) {
      stopped = true;
      break;
    }
  }
  if (stopped) m.scan = { done: w.done, total };
  opt.tick?.(w.done, total);
  const ARCHIVE = new Set(['zip', 'sevenzip', 'rar']);
  for (const h of hits) {
    const inOverlay = overlay && h.o >= overlay.o;
    const host = fieldOf(m, h.o)!;
    // a start inside a data or text field: the host's parser reads those bytes as its own content
    const inField = host.k !== 'gap' && !trailing(host);
    out.push({
      kind: 'embedded',
      name: h.f.name,
      detail: `${n(h.z - h.o)} byte @ ${hx(h.o)}`,
      why: t(
        `The bytes at ${hx(h.o)} carry the ${h.f.name} signature and the ${h.f.name} reader accepts them, ` +
          (inField
            ? `inside the ${m.fmt} field "${host.name}", which holds ${host.k === 'str' ? 'text' : 'data'} the ${m.fmt} structure does not describe further; the file does not start where that field starts, so it is likely not the field's own content, though the format may still allow it there. `
            : `inside a region the ${m.fmt} structure does not use. `) +
          (h.exact ? 'The range is what that reader maps.' : 'The range runs to the end of the region searched; the embedded file may be shorter.'),
        `${hx(h.o)} konumundaki byte’lar ${h.f.name} imzasını taşıyor ve ${h.f.name} okuyucusu onları kabul ediyor; ` +
          (inField
            ? `bu byte’lar ${m.fmt} yapısının daha fazla tanımlamadığı ${host.k === 'str' ? 'metni' : 'veriyi'} tutan "${host.name}" alanının içinde. Dosya o alanın başında başlamıyor; yani büyük olasılıkla alanın kendi içeriği değil, ama format oraya konmasına yine de izin veriyor olabilir. `
            : `bu bölgeyi ${m.fmt} yapısı kullanmıyor. `) +
          (h.exact ? 'Aralık, o okuyucunun eşlediği kısım.' : 'Aralık, taranan bölgenin sonuna kadar uzanıyor; gömülü dosya daha kısa olabilir.'),
      ),
      o: h.o,
      n: h.z - h.o,
    });
    // in a signed program the certificate table follows the archive, so the overlay does not run to the end of the file
    if (exe && (inOverlay || trailing(host)) && ARCHIVE.has(h.f.key))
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
