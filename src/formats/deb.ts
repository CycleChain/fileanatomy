import { at, by, hx, reader } from '../core/bytes';
import type { ArchiveEntry } from '../core/archive';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

const MAX_MEMBERS = 10_000;
const MAX_TAR = 2_000;
const HDR = 60;

/** Debian packages start with the ar signature and a debian-binary member. */
export const debMatch = (b: Uint8Array) => at(b, 0, '!<arch>\n') && at(b, 8, 'debian-binary');

/** The compression a member's bytes start with. */
function packing(b: Uint8Array, o: number, t: T): [string, string] {
  if (at(b, o, '\x1f\x8b')) return ['gzip', t('gzip (DEFLATE)', 'gzip (DEFLATE)')];
  if (at(b, o, '\xfd7zXZ\0')) return ['xz', t('xz (LZMA2)', 'xz (LZMA2)')];
  if (at(b, o, '\x28\xb5\x2f\xfd')) return ['zstd', 'Zstandard'];
  if (at(b, o, 'BZh')) return ['bzip2', 'bzip2'];
  if (at(b, o + 257, 'ustar')) return ['tar', t('uncompressed tar', 'sıkıştırmasız tar')];
  return ['', ''];
}

const num = (s: string, base = 10) => {
  const x = parseInt(s.trim(), base);
  return Number.isFinite(x) && x >= 0 ? x : -1;
};

interface Member {
  /** Header offset, data offset, data size (cut at the end of the file), and the name. */
  o: number;
  d: number;
  n: number;
  size: number;
  name: string;
}

/** Walks the ar members: GNU names end in "/", BSD long names are "#1/<len>" and sit before the data. */
function members(b: Uint8Array): Member[] {
  const r = reader(b, true);
  const out: Member[] = [];
  let p = 8;
  for (let k = 0; k < MAX_MEMBERS && p + HDR <= b.length; k++) {
    let name = r.str(p, 16).trimEnd();
    const size = num(r.str(p + 48, 10));
    if (size < 0) break;
    let d = p + HDR;
    let n = size;
    const bsd = /^#1\/(\d+)$/.exec(name);
    if (bsd) {
      const len = Math.min(Number(bsd[1]), size);
      name = r.utf(d, len).replace(/\0+$/, '');
      d += len;
      n -= len;
    } else if (name.endsWith('/') && name !== '/' && name !== '//') name = name.slice(0, -1);
    out.push({ o: p, d, n: Math.max(0, Math.min(n, b.length - d)), size, name });
    p = p + HDR + size + (size & 1);
  }
  return out;
}

/** The package's ar members for the Contents tree. */
export function debEntries(b: Uint8Array): ArchiveEntry[] {
  return members(b).map((m) => ({ path: m.name, size: m.n, o: m.o, dir: false }));
}

export function deb(b: Uint8Array, B: Builder) {
  const { t } = B;
  const r = reader(b, true);
  const role: Record<string, string> = {
    'debian-binary': t('Package format version; "2.0" for every current package.', 'Paket biçimi sürümü; güncel tüm paketlerde "2.0".'),
    control: t('Control archive: the control file (name, version, dependencies), maintainer scripts and checksums.', 'Kontrol arşivi: control dosyası (ad, sürüm, bağımlılıklar), bakımcı betikleri ve sağlamalar.'),
    data: t('Data archive: the files that get installed, with their paths under /.', 'Veri arşivi: kurulacak dosyalar, / altındaki yollarıyla.'),
  };

  B.group(t('ar header', 'ar başlığı'));
  B.add(0, 8, 'sig', t('Signature', 'İmza'), '!<arch>\\n', t('Unix ar archive signature; a .deb is an ar archive with three members in a fixed order.', 'Unix ar arşivi imzası; .deb, sabit sırada üç üye içeren bir ar arşividir.'));

  const ms = members(b);
  // every package ends with its data archive; without it the file was cut
  if (!ms.some((m) => m.name.startsWith('data.tar'))) B.short(b.length);
  for (const m of ms) {
    const base = m.name.replace(/\.(gz|xz|zst|bz2|lzma)$/, '').replace(/\.tar$/, '');
    B.group(m.name || t('Member', 'Üye'));
    const p = m.o;
    B.add(p, 16, 'str', t('Member name', 'Üye adı'), r.str(p, 16).trimEnd(), t('16 characters, space padded. GNU ar ends names with "/"; "#1/<n>" means a BSD long name of n bytes stored before the data.', '16 karakter, boşlukla doldurulmuş. GNU ar adları "/" ile bitirir; "#1/<n>", verinin önünde saklanan n byte’lık BSD uzun adı demektir.'));
    const mt = num(r.str(p + 16, 12));
    B.add(p + 16, 12, 'hdr', t('Modification time', 'Değişiklik zamanı'), mt >= 0 ? new Date(mt * 1000).toISOString().replace('.000Z', 'Z') : r.str(p + 16, 12).trim(), t('Decimal seconds since 1970-01-01 UTC.', '1970-01-01 UTC’den bu yana geçen saniye, onluk tabanda.'));
    B.add(p + 28, 6, 'hdr', t('Owner ID', 'Sahip kimliği'), r.str(p + 28, 6).trim(), t('Decimal user id; 0 (root) in packages.', 'Onluk kullanıcı kimliği; paketlerde 0 (root).'));
    B.add(p + 34, 6, 'hdr', t('Group ID', 'Grup kimliği'), r.str(p + 34, 6).trim(), t('Decimal group id.', 'Onluk grup kimliği.'));
    const mode = num(r.str(p + 40, 8), 8);
    B.add(p + 40, 8, 'hdr', t('File mode', 'Dosya kipi'), mode >= 0 ? '0' + mode.toString(8) : r.str(p + 40, 8).trim(), t('Octal permission bits, e.g. 100644 for a regular file.', 'Sekizlik izin bitleri, örneğin normal dosya için 100644.'));
    B.add(p + 48, 10, 'len', t('Size', 'Boyut'), by(m.size) + (p + HDR + m.size > b.length ? t(' · past end of file', ' · dosya sonunu aşıyor') : ''), t('Decimal size of the member data (including a BSD long name).', 'Üye verisinin onluk boyutu (BSD uzun adı dahil).'));
    if (p + HDR + m.size > b.length) B.bad(true);
    B.add(p + 58, 2, 'sig', t('Header end', 'Başlık sonu'), at(b, p + 58, '`\n') ? '`\\n' : hx(r.u16(p + 58)) + t(' · expected `\\n', ' · `\\n bekleniyordu'), t('Fixed bytes 60 0A that close every member header.', 'Her üye başlığını kapatan sabit 60 0A byte’ları.'));
    if (m.d > p + HDR) B.add(p + HDR, m.d - p - HDR, 'str', t('Long name', 'Uzun ad'), m.name, t('BSD long name, stored at the start of the data.', 'Verinin başında saklanan BSD uzun adı.'));
    if (m.n) member(b, B, m, role[base] ?? role[m.name] ?? '');
    const end = m.o + HDR + m.size;
    if (m.size & 1 && end < b.length) B.add(end, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), b[end] === 10 ? '\\n' : hx(b[end]!), t('ar keeps members at even offsets: an odd-sized member is followed by one "\\n".', 'ar üyeleri çift ofsetlerde tutar: tek boyutlu bir üyeden sonra bir "\\n" gelir.'));
  }
}

/** One member's data: debian-binary as text, archives by their compression. */
function member(b: Uint8Array, B: Builder, m: Member, role: string) {
  const { t } = B;
  const r = reader(b, true);
  if (m.name === 'debian-binary') {
    B.add(m.d, m.n, 'str', t('Format version', 'Biçim sürümü'), r.str(m.d, Math.min(m.n, 16)).replace(/\n/g, '\\n'), role);
    return;
  }
  const [kind, label] = packing(b, m.d, t);
  if (kind === 'gzip' && m.n >= 18) {
    B.add(m.d, 2, 'sig', t('gzip signature', 'gzip imzası'), '1F 8B', role);
    B.add(m.d + 2, 1, 'hdr', t('Compression method', 'Sıkıştırma yöntemi'), b[m.d + 2] === 8 ? 'DEFLATE' : hx(b[m.d + 2]!));
    B.add(m.d + 3, 1, 'hdr', t('gzip flags', 'gzip bayrakları'), hx(b[m.d + 3]!), t('Optional header fields: 1 text, 2 header CRC, 4 extra, 8 name, 16 comment.', 'İsteğe bağlı başlık alanları: 1 metin, 2 başlık CRC’si, 4 ek alan, 8 ad, 16 yorum.'));
    // RFC 1952 FLG; bits 5 to 7 are reserved
    B.bits([
      { at: 0, name: 'FTEXT', desc: t('The data is probably ASCII text.', 'Veri büyük olasılıkla ASCII metindir.') },
      { at: 1, name: 'FHCRC', desc: t('A CRC-16 of the header follows the optional fields.', 'İsteğe bağlı alanlardan sonra başlığın CRC-16’sı gelir.') },
      { at: 2, name: 'FEXTRA', desc: t('An extra field follows the header.', 'Başlıktan sonra ek alan gelir.') },
      { at: 3, name: 'FNAME', desc: t('A NUL-terminated original file name follows.', 'NUL ile biten özgün dosya adı gelir.') },
      { at: 4, name: 'FCOMMENT', desc: t('A NUL-terminated comment follows.', 'NUL ile biten bir yorum gelir.') },
    ]);
    const mt = r.u32(m.d + 4);
    B.add(m.d + 4, 4, 'hdr', t('gzip time', 'gzip zamanı'), mt ? new Date(mt * 1000).toISOString().replace('.000Z', 'Z') : t('0 · not set', '0 · ayarlanmamış'));
    B.add(m.d + 8, 2, 'hdr', t('Extra flags and OS', 'Ek bayraklar ve işletim sistemi'), hx(r.u16(m.d + 8)));
    // shortcut: optional gzip header fields (name, comment) are left inside the compressed data; a FLG with them is rare in .deb
    B.add(m.d + 10, m.n - 18, 'dat', t('Compressed tar', 'Sıkıştırılmış tar'), by(m.n - 18), t('DEFLATE stream of the tar archive.', 'tar arşivinin DEFLATE akışı.'));
    B.add(m.d + m.n - 8, 4, 'chk', t('CRC-32', 'CRC-32'), hx(r.u32(m.d + m.n - 8)), t('CRC-32 of the uncompressed tar.', 'Sıkıştırılmamış tar’ın CRC-32’si.'));
    B.add(m.d + m.n - 4, 4, 'len', t('Uncompressed size', 'Sıkıştırılmamış boyut'), by(r.u32(m.d + m.n - 4)));
    return;
  }
  if (kind === 'tar') {
    tarMember(b, B, m, role);
    return;
  }
  B.add(m.d, m.n, 'dat', t('Member data', 'Üye verisi'), by(m.n) + (label ? ' · ' + label : ''), role);
}

/** An uncompressed tar member: its 512-byte headers and file data. */
function tarMember(b: Uint8Array, B: Builder, m: Member, role: string) {
  const { t } = B;
  const r = reader(b, true);
  const end = m.d + m.n;
  let p = m.d;
  for (let k = 0; k < MAX_TAR && p + 512 <= end; k++) {
    if (b[p] === 0) break;
    const name = r.str(p, 100).replace(/\0.*$/, '');
    const size = Math.max(0, num(r.str(p + 124, 12).replace(/\0.*$/, ''), 8));
    B.add(p, 512, 'hdr', t('tar header', 'tar başlığı'), name, k ? '' : role);
    p += 512;
    const n = Math.min(size, end - p);
    if (n > 0) B.add(p, n, 'dat', name, by(size));
    const pad = Math.min(Math.ceil(size / 512) * 512, end - p) - n;
    if (n === size && pad > 0) B.add(p + n, pad, 'dat', t('Block padding', 'Blok dolgusu'), by(pad), t('Zeros that fill the file data up to a 512-byte block.', 'Dosya verisini 512 byte’lık bloğa tamamlayan sıfırlar.'));
    p += Math.ceil(size / 512) * 512;
  }
  if (p < end) B.add(p, end - p, 'dat', t('tar end blocks', 'tar bitiş blokları'), by(end - p), t('Zero blocks that end a tar archive.', 'tar arşivini bitiren sıfır blokları.'));
}
