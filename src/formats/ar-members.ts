// The members of a Unix ar archive, for Debian packages and static libraries: the walk and the fields of the 60-byte header.
import { at, by, hx, reader } from '../core/bytes';
import type { Builder } from '../core/model';

/** Length of a member header. */
export const HDR = 60;

export const num = (s: string, base = 10) => {
  const x = parseInt(s.trim(), base);
  return Number.isFinite(x) && x >= 0 ? x : -1;
};

export interface Member {
  /** Header offset, data offset, data size (cut at the end of the file), and the name. */
  o: number;
  d: number;
  n: number;
  size: number;
  name: string;
  /** A thin archive names the file and holds none of its data. */
  away?: true;
}

/** Walks the ar members: GNU names end in "/", BSD long names are "#1/<len>" and sit before the data. A thin archive holds the data of its own tables only. */
export function members(b: Uint8Array, max: number, thin = false): Member[] {
  const r = reader(b, true);
  const out: Member[] = [];
  let p = 8;
  for (let k = 0; k < max && p + HDR <= b.length; k++) {
    let name = r.str(p, 16).trimEnd();
    const size = num(r.str(p + 48, 10));
    if (size < 0) break;
    if (thin && !/^\/(\/|SYM64\/)?$/.test(name)) {
      out.push({ o: p, d: p + HDR, n: 0, size, name: /^\/\d/.test(name) ? name : name.replace(/\/$/, ''), away: true });
      p += HDR;
      continue;
    }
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

/** The fields of a member's header, and of the BSD long name after it. `owner` describes the owner ID; `long` is what a "/<offset>" name stands for, null when it stands for nothing; `how` marks a header without its closing bytes. */
export function memberHeader(b: Uint8Array, B: Builder, m: Member, owner: string, long?: string | null, how?: 'error') {
  const { t } = B;
  const r = reader(b, true);
  const p = m.o;
  // GNU ar leaves the other fields of its name table empty
  const text = (o: number, n: number) => r.str(o, n).trim() || t('blank', 'boş');
  const raw = r.str(p, 16).trimEnd();
  B.add(p, 16, 'str', t('Member name', 'Üye adı'), long === null ? raw + t(' · no such long name', ' · böyle bir uzun ad yok') : long ? `${raw} → ${long}` : raw, t('16 characters, space padded. GNU ar ends names with "/"; "#1/<n>" means a BSD long name of n bytes stored before the data.', '16 karakter, boşlukla doldurulmuş. GNU ar adları "/" ile bitirir; "#1/<n>", verinin önünde saklanan n byte’lık BSD uzun adı demektir.'));
  if (long === null) B.bad('error');
  const mt = num(r.str(p + 16, 12));
  B.add(p + 16, 12, 'hdr', t('Modification time', 'Değişiklik zamanı'), mt >= 0 ? new Date(mt * 1000).toISOString().replace('.000Z', 'Z') : text(p + 16, 12), t('Decimal seconds since 1970-01-01 UTC.', '1970-01-01 UTC’den bu yana geçen saniye, onluk tabanda.'));
  B.add(p + 28, 6, 'hdr', t('Owner ID', 'Sahip kimliği'), text(p + 28, 6), owner);
  B.add(p + 34, 6, 'hdr', t('Group ID', 'Grup kimliği'), text(p + 34, 6), t('Decimal group id.', 'Onluk grup kimliği.'));
  const mode = num(r.str(p + 40, 8), 8);
  B.add(p + 40, 8, 'hdr', t('File mode', 'Dosya kipi'), mode >= 0 ? (mode ? '0' : '') + mode.toString(8) : text(p + 40, 8), t('Octal permission bits, e.g. 100644 for a regular file.', 'Sekizlik izin bitleri, örneğin normal dosya için 100644.'));
  const past = !m.away && p + HDR + m.size > b.length;
  B.add(p + 48, 10, 'len', t('Size', 'Boyut'), by(m.size) + (past ? t(' · past end of file', ' · dosya sonunu aşıyor') : ''), t('Decimal size of the member data (including a BSD long name).', 'Üye verisinin onluk boyutu (BSD uzun adı dahil).'));
  if (past) B.bad(true);
  B.add(p + 58, 2, 'sig', t('Header end', 'Başlık sonu'), at(b, p + 58, '`\n') ? '`\\n' : hx(r.u16(p + 58)) + t(' · expected `\\n', ' · `\\n bekleniyordu'), t('Fixed bytes 60 0A that close every member header.', 'Her üye başlığını kapatan sabit 60 0A byte’ları.'));
  if (!at(b, p + 58, '`\n')) B.bad(how);
  if (m.d > p + HDR) B.add(p + HDR, m.d - p - HDR, 'str', t('Long name', 'Uzun ad'), m.name, t('BSD long name, stored at the start of the data.', 'Verinin başında saklanan BSD uzun adı.'));
}

/** The byte that keeps the header after an odd-sized member at an even offset. */
export function memberPad(b: Uint8Array, B: Builder, m: Member) {
  const { t } = B;
  const end = m.o + HDR + m.size;
  if (!m.away && m.size & 1 && end < b.length) B.add(end, 1, 'dat', t('Pad byte', 'Dolgu byte’ı'), b[end] === 10 ? '\\n' : hx(b[end]!), t('ar keeps members at even offsets: an odd-sized member is followed by one "\\n".', 'ar üyeleri çift ofsetlerde tutar: tek boyutlu bir üyeden sonra bir "\\n" gelir.'));
}
