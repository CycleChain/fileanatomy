import { at, by, hx, reader } from '../core/bytes';
import { held } from '../core/listing';
import type { ArchiveEntry } from '../core/listing';
import type { T } from '../core/i18n';
import { size } from '../core/model';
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
  return members(b).map((m) => {
    const n = m.o + HDR + m.size - m.d;
    return { path: m.name, size: m.n, o: m.o, dir: false, ...held(b, 'stored', [[m.d, n]], n) };
  });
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
    if (!at(b, p + 58, '`\n')) B.bad();
    if (m.d > p + HDR) B.add(p + HDR, m.d - p - HDR, 'str', t('Long name', 'Uzun ad'), m.name, t('BSD long name, stored at the start of the data.', 'Verinin başında saklanan BSD uzun adı.'));
    if (m.n) member(b, B, m, role[base] ?? role[m.name] ?? '');
    const end = m.o + HDR + m.size;
    if (m.size & 1 && end < b.length) B.add(end, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), b[end] === 10 ? '\\n' : hx(b[end]!), t('ar keeps members at even offsets: an odd-sized member is followed by one "\\n".', 'ar üyeleri çift ofsetlerde tutar: tek boyutlu bir üyeden sonra bir "\\n" gelir.'));
  }
  tour(b, B, ms);
}

/** Compression suffixes deb(5) allows: the control tarball takes the first four, the data tarball all six. */
const SUFFIX: Record<string, [kind: string, sig: string, en: string, tr: string]> = {
  '': ['tar', '', 'not compressed', 'sıkıştırılmamış'],
  '.gz': ['gzip', '1F 8B', 'gzip-compressed', 'gzip ile sıkıştırılmış'],
  '.xz': ['xz', 'FD 37 7A 58 5A 00', 'xz-compressed', 'xz ile sıkıştırılmış'],
  '.zst': ['zstd', '28 B5 2F FD', 'Zstandard-compressed', 'Zstandard ile sıkıştırılmış'],
  '.bz2': ['bzip2', '42 5A 68 (“BZh”)', 'bzip2-compressed', 'bzip2 ile sıkıştırılmış'],
  '.lzma': ['', '', 'LZMA-compressed', 'LZMA ile sıkıştırılmış'],
};

/** Records how a package reader walks the ar members: debian-binary first, then the control and data tarballs, each found by the size in the header before it. */
function tour(b: Uint8Array, B: Builder, ms: Member[]) {
  const { t } = B;
  const r = reader(b, true);
  const len = b.length;
  if (!at(b, 0, '!<arch>\n')) {
    B.step(0, Math.min(8, len), t(`The first 8 bytes are not the ar signature !<arch>\\n (the file has ${size(t, len)}): there is no archive to walk.`, `İlk 8 byte ar imzası !<arch>\\n değil (dosya ${size(t, len)}): okunacak arşiv yok.`));
    return;
  }
  B.step(0, 8, t(
    'Check the ar signature !<arch>\\n in the first 8 bytes: a .deb is an ar archive whose members follow one another, each behind a 60-byte text header. The first header is at 0x8.',
    'İlk 8 byte’taki ar imzası !<arch>\\n’i denetle: .deb, üyeleri art arda dizilen bir ar arşividir ve her üyenin önünde 60 byte’lık bir metin başlığı bulunur. İlk başlık 0x8 konumunda.',
  ));
  const ROLE = [
    ['the member the format requires first', 'biçimin ilk sırada istediği üye'],
    ['the control tarball, which must come second', 'ikinci sırada gelmesi gereken kontrol arşivi'],
    ['the data tarball, which must come after the control tarball', 'kontrol arşivinden sonra gelmesi gereken veri arşivi'],
  ];
  const WANT = ['debian-binary', 'control.tar', 'data.tar'];
  let stage = 0;
  let p = 8;
  let last = -1;
  let skip: Member[] = [];
  const flush = () => {
    if (!skip.length) return;
    const a = skip[0]!.o;
    B.step(a, p - a, t(
      `Skip ${skip.length === 1 ? `“${skip[0]!.name}”` : `${skip.length} members`} from ${hx(a)} to ${hx(p)}: names that start with “_” mark members a reader may pass over.`,
      `${hx(a)} ile ${hx(p)} arasındaki ${skip.length === 1 ? `“${skip[0]!.name}” üyesini` : `${skip.length} üyeyi`} geç: “_” ile başlayan adlar okuyucunun atlayabileceği üyeleri gösterir.`,
    ));
    skip = [];
  };
  const cut = (m: Member) => {
    const q = m.d < len ? m.d : m.o;
    B.step(q, len - q, t(`“${m.name}” needs ${size(t, m.size)} after its header at ${hx(m.o)}, but the file ends at ${hx(len)}, ${size(t, Math.max(0, len - m.o - HDR))} in: the member is cut, and a reader stops.`, `“${m.name}”, ${hx(m.o)} konumundaki başlığından sonra ${size(t, m.size)} ister, ama dosya ${size(t, Math.max(0, len - m.o - HDR))} sonra, ${hx(len)} konumunda bitiyor: üye yarıda kesilmiş, okuyucu durur.`));
  };
  // dpkg reads the size as digits up to the first space; parseInt in num() would also take "12abc" as 12
  const badSize = (o: number) => {
    const f = r.str(o + 48, 10).trim();
    B.step(o + 48, 10, t(
      `The size field of the member header at ${hx(o)}, “${f}”, is not a decimal number: a reader cannot find where the member ends, and stops.`,
      `${hx(o)} konumundaki üye başlığının boyut alanı, “${f}”, onluk bir sayı değil: okuyucu üyenin nerede bittiğini bulamaz ve durur.`,
    ));
  };
  const decimal = (m: Member) => /^ *\d+(?: |$)/.test(r.str(m.o + 48, 10));
  let extra = 0;
  let extraAt = -1;
  for (const m of ms) {
    const end = m.o + HDR + m.size + (m.size & 1);
    if (stage === 3) {
      if (extraAt < 0) extraAt = m.o;
      extra++;
      p = end;
      continue;
    }
    if (stage > 0 && m.name.startsWith('_')) {
      if (!decimal(m)) return flush(), badSize(m.o);
      if (m.o + HDR + m.size > len) return flush(), cut(m);
      skip.push(m);
      p = end;
      continue;
    }
    flush();
    last = m.o;
    const raw = r.str(m.o, 16).trimEnd();
    const slash = raw.endsWith('/') ? t(' (stored with a closing “/”)', ' (sonunda “/” ile saklanmış)') : '';
    const fits = m.name === WANT[stage] || (stage > 0 && m.name.startsWith(WANT[stage]!));
    const fmag = at(b, m.o + 58, '`\n');
    const dec = decimal(m);
    B.step(m.o, HDR, (fits
      ? dec
        ? t(`Read the member header at ${hx(m.o)}: the name “${m.name}”${slash} is ${ROLE[stage]![0]}, and the size field at ${hx(m.o + 48)} says ${size(t, m.size)}.`, `${hx(m.o)} konumundaki üye başlığını oku: ad “${m.name}”${slash}: ${ROLE[stage]![1]}; ${hx(m.o + 48)} konumundaki boyut alanı ${size(t, m.size)} diyor.`)
        : t(`Read the member header at ${hx(m.o)}: the name “${m.name}”${slash} is ${ROLE[stage]![0]}.`, `${hx(m.o)} konumundaki üye başlığını oku: ad “${m.name}”${slash}: ${ROLE[stage]![1]}.`)
      : t(`Read the member header at ${hx(m.o)}: the name is “${m.name}”, but the format requires ${WANT[stage]}${stage ? '*' : ''} here. A reader stops at an unexpected member.`, `${hx(m.o)} konumundaki üye başlığını oku: ad “${m.name}”, ama biçim burada ${WANT[stage]}${stage ? '*' : ''} ister. Okuyucu beklenmeyen bir üyede durur.`))
      + (fits && !fmag ? t(` The header must end with 60 0A, but it ends with ${hx(b[m.o + 58]!)} ${hx(b[m.o + 59]!)}: the header is damaged, and a reader stops.`, ` Başlık 60 0A ile bitmeli, ama ${hx(b[m.o + 58]!)} ${hx(b[m.o + 59]!)} ile bitiyor: başlık bozuk, okuyucu durur.`) : ''));
    if (!fits || !fmag) return;
    if (!dec) return badSize(m.o);
    if (m.o + HDR + m.size > len) return cut(m);
    const sum = `${hx(m.o)} + 60 + ${m.size}${m.size & 1 ? ' + 1' : ''} = ${hx(end)}`;
    const pad = !(m.size & 1) ? '' : end > len
      ? t(` The + 1 is the pad byte that keeps members at even offsets, but the file ends at ${hx(len)}, before it.`, ` Buradaki + 1, üyeleri çift ofsette tutan dolgu byte’ı, ama dosya ondan önce, ${hx(len)} konumunda bitiyor.`)
      : t(' The + 1 is the pad byte that keeps members at even offsets.', ' Buradaki + 1, üyeleri çift ofsette tutan dolgu byte’ı.');
    const next = (stage < 2
      ? t(` The next header is at ${sum}.`, ` Sonraki başlık ${sum} konumunda.`)
      : t(` The member ends at ${sum}${end === len ? ', the end of the file' : ''}.`, ` Üye ${sum} konumunda${end === len ? ', dosyanın sonunda' : ''} biter.`)) + pad;
    const q = m.n ? m.d : m.o;
    const qn = m.n || HDR;
    if (stage === 0) {
      const v = r.str(m.d, Math.min(m.n, 16)).replace(/\n/g, '\\n').replace(/[\0-\x1f\x7f]/g, '·');
      const major = /^(\d+)\./.exec(v)?.[1];
      B.step(q, qn, t(`Read its ${size(t, m.size)}: “${v}”.`, `${size(t, m.size)}’lık içeriğini oku: “${v}”.`) + (major === '2'
        ? t(' The major version is 2, the one this format describes, so go on.', ' Ana sürüm 2, bu biçimin tanımladığı sürüm; devam et.') + next
        : t(` ${major ? `The major version is ${major}, not 2` : 'It does not start with a major.minor version number'}: the format says a reader must stop here.`, ` ${major ? `Ana sürüm ${major}, 2 değil` : '“ana.alt” biçiminde bir sürüm numarasıyla başlamıyor'}: biçime göre okuyucu burada durmalı.`)));
      if (major !== '2') return;
    } else {
      const suf = m.name.slice(WANT[stage]!.length);
      const z = Object.hasOwn(SUFFIX, suf) ? SUFFIX[suf] : undefined;
      const role = stage === 1 ? t('control tarball', 'kontrol arşivi') : t('data tarball', 'veri arşivi');
      if (!z || (stage === 1 && (suf === '.bz2' || suf === '.lzma'))) {
        B.step(q, qn, t(`The suffix “${suf}” is not a compression the format allows for the ${role} (${stage === 1 ? 'none, .gz, .xz or .zst' : 'none, .gz, .xz, .zst, .bz2 or .lzma'}): a reader stops.`, `“${suf}” uzantısı, biçimin ${role} için izin verdiği bir sıkıştırma değil (${stage === 1 ? 'yok, .gz, .xz ya da .zst' : 'yok, .gz, .xz, .zst, .bz2 ya da .lzma'}): okuyucu durur.`));
        return;
      }
      const [kind, sig, en, tr] = z;
      // only the member's own bytes: a short member must not borrow the next header's
      const got = packing(b.subarray(0, m.d + m.n), m.d, t)[0];
      let say: string;
      if (kind === 'tar') {
        const first = r.str(m.d, Math.min(100, m.n)).replace(/\0.*$/s, '').replace(/[\0-\x1f\x7f]/g, '·');
        say = got === 'tar'
          ? t(`The name has no compression suffix, so the ${role} is a plain tar archive: “ustar” at ${hx(m.d + 257)} confirms it, and its first entry is “${first}”.`, `Adda sıkıştırma uzantısı yok, yani ${role} düz bir tar arşivi: ${hx(m.d + 257)} konumundaki “ustar” bunu doğruluyor; ilk kaydı “${first}”.`)
          : m.n < 262
            ? t(`The name has no compression suffix, so the ${role} should be a plain tar archive, but its ${size(t, m.n)} are too few to hold a tar header.`, `Adda sıkıştırma uzantısı yok, yani ${role} düz bir tar arşivi olmalı, ama ${size(t, m.n)}’lık veri bir tar başlığına yetmez.`)
            : t(`The name has no compression suffix, so the ${role} should be a plain tar archive, but there is no “ustar” at ${hx(m.d + 257)}.`, `Adda sıkıştırma uzantısı yok, yani ${role} düz bir tar arşivi olmalı, ama ${hx(m.d + 257)} konumunda “ustar” yok.`);
      } else {
        const head = t(`The name ends in “${suf}”, so the ${role} is ${en}`, `Ad “${suf}” uzantısıyla bitiyor, yani ${role} ${tr}`);
        say = (!kind
          ? head + t('; that format has no signature to check.', '; bu biçimin denetlenecek bir imzası yok.')
          : got === kind
            ? head + t(`, and its data at ${hx(m.d)} starts with ${sig} as it must.`, `; ${hx(m.d)} konumundaki verisi de olması gerektiği gibi ${sig} ile başlıyor.`)
            : head + t(`, but its data at ${hx(m.d)} does not start with ${sig}: the bytes do not match the name.`, `, ama ${hx(m.d)} konumundaki verisi ${sig} ile başlamıyor: byte’lar adla uyuşmuyor.`))
          + t(` This walk does not unpack its ${size(t, m.size)}.`, ` Bu okuma ${size(t, m.size)}’lık veriyi açmaz.`);
      }
      B.step(q, qn, say + next);
    }
    stage++;
    p = end;
  }
  flush();
  if (extra) B.step(extraAt, Math.min(p, len) - extraAt, t(
    `${extra === 1 ? '1 more member follows' : `${extra} more members follow`} the data tarball, up to ${hx(Math.min(p, len))}: the format says a reader ignores members after data.tar.`,
    `Veri arşivinden sonra ${hx(Math.min(p, len))} konumuna kadar ${extra} üye daha geliyor: biçime göre okuyucu data.tar’dan sonraki üyeleri yok sayar.`,
  ));
  const missing = [t('debian-binary', 'debian-binary'), t('the control tarball', 'kontrol arşivi'), t('the data tarball', 'veri arşivi')][stage];
  if (p < len) {
    if (len - p < HDR) B.step(p, len - p, stage < 3
      ? t(`Only ${size(t, len - p)} are left at ${hx(p)}, too few for a 60-byte member header: the file is cut, and ${missing} is missing.`, `${hx(p)} konumunda yalnızca ${size(t, len - p)} kaldı; 60 byte’lık bir üye başlığına yetmez: dosya yarıda kesilmiş, ${missing} eksik.`)
      : t(`The ${size(t, len - p)} at ${hx(p)} after the last member are too few for a member header: they belong to no member.`, `Son üyeden sonra ${hx(p)} konumundaki ${size(t, len - p)}, bir üye başlığına yetmez: hiçbir üyeye ait değil.`));
    else if (ms.length < MAX_MEMBERS) badSize(p);
    else B.step(p, HDR, t(
      `This walk stops after ${MAX_MEMBERS.toLocaleString('en')} members: the member header at ${hx(p)} and everything after it are not read.`,
      `Bu okuma ${MAX_MEMBERS.toLocaleString('tr')} üyeden sonra durur: ${hx(p)} konumundaki üye başlığı ve sonrası okunmaz.`,
    ));
  } else if (stage < 3) B.step(last >= 0 ? last : 0, last >= 0 ? HDR : 8, t(
    `The file ends at ${hx(len)} here: ${missing} is missing, so there are no files to install.`,
    `Dosya burada, ${hx(len)} konumunda bitiyor: ${missing} eksik, kurulacak dosya yok.`,
  ));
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
