import type { T } from './i18n';
import { MAX_FIELDS } from './model';
import type { Field, Model } from './model';

export type Level = 'error' | 'warn' | 'info';
export type Status = 'healthy' | 'suspicious' | 'broken';

export interface Finding {
  level: Level;
  /** What went wrong, so tests and the UI can tell truncation from a checksum without reading text. */
  why: 'cut' | 'chk' | 'value' | 'err' | 'tail' | 'gap' | 'raw' | 'full' | 'more';
  title: string;
  detail: string;
  /** Field to select, or -1. */
  f: number;
  o: number;
}

export interface Diagnosis {
  status: Status;
  summary: string;
  findings: Finding[];
}

/** Findings of one kind listed one by one; the rest are counted in one line. */
const PER_KIND = 5;
/** An inner unmapped region this big (or 1% of the file) is worth a warning; smaller ones are usually alignment. */
const BIG_GAP = 256;

const RANK: Record<Level, number> = { error: 0, warn: 1, info: 2 };

/** The size a field's value states ("1024 byte", "16×16, 128 byte"); parsers often clip a cut field and keep it there. */
const stated = (f: Field) => Number(/^(?:\d+×\d+, )?(\d+) byte/.exec(f.val)?.[1] ?? 0);

const zeros = (b: Uint8Array, f: Field) => {
  for (let i = f.o; i < f.o + f.n; i++) if (b[i]) return false;
  return true;
};

/** Reads what the parser and the builder already know (clipped fields, flagged values, holes, errors) into a verdict. */
export function diagnose(m: Model, b: Uint8Array, t: T): Diagnosis {
  const out: Finding[] = [];
  const at = (f: Field) => t(` at ${f.o}`, `, konum ${f.o}`);
  const where = (f: Field) => (m.groups[f.gi]?.name && m.groups[f.gi]!.name !== f.name ? ` (${m.groups[f.gi]!.name})` : '');
  if (m.raw) out.push({ level: 'info', why: 'raw', title: t('Format not recognised', 'Format tanınmadı'), detail: t('No parser knows these bytes, so their structure cannot be checked.', 'Bu byte’ları tanıyan bir ayrıştırıcı yok; yapıları denetlenemez.'), f: -1, o: 0 });
  else if (m.err && !m.full) out.push({ level: 'error', why: 'err', title: t('The parser could not finish', 'Ayrıştırıcı sonuna kadar okuyamadı'), detail: m.err, f: -1, o: 0 });
  if (m.full) out.push({ level: 'info', why: 'full', title: t('Only part of the file was mapped', 'Dosyanın yalnızca bir kısmı eşlendi'), detail: m.err, f: -1, o: 0 });
  const last = m.fields.length - 1;
  if (m.short !== undefined) {
    const o = m.short;
    // at or past the end of the file no field covers o, so the last one is selected
    const i = m.fields.findIndex((f) => f.o + f.n > o);
    if (m.soft) out.push({ level: 'warn', why: 'cut', title: t('The closing record or padding is missing', 'Kapanış kaydı ya da dolgu yok'), detail: t(`Readers accept this, but nothing shows whether the file was cut at offset ${o}.`, `Okuyucular bunu kabul eder, ama dosyanın ${o} konumunda kesilip kesilmediği anlaşılamaz.`), f: i < 0 ? last : i, o });
    else out.push({ level: 'error', why: 'cut', title: t('Part of the file is missing', 'Dosyanın bir kısmı eksik'), detail: t(`More was expected at offset ${o}, such as a closing record or the rest of the data before it.`, `${o} konumunda daha fazlası bekleniyordu; örneğin bir kapanış kaydı ya da ondan önceki verinin kalanı.`), f: i < 0 ? last : i, o });
  }
  m.fields.forEach((f, i) => {
    const name = f.name + where(f);
    if (f.cut !== undefined)
      out.push({ level: 'error', why: 'cut', title: t(`File ends inside ${name}`, `Dosya ${name} içinde bitiyor`), detail: t(`${f.cut} bytes declared, ${f.n} present`, `${f.cut} byte bildirilmiş, ${f.n} byte var`), f: i, o: f.o });
    if (f.bad === 'eof') out.push({ level: 'error', why: 'cut', title: t(`${name} reaches past the end of the file`, `${name} dosyanın sonunu aşıyor`), detail: f.val + at(f), f: i, o: f.o });
    else if (f.bad) {
      // stored data is flagged for its own checksum (its value then says so) or for a value inside it, such as an index out of range
      const chk = f.k === 'chk' || (f.k === 'dat' && /MISMATCH|UYUŞMUYOR/.test(f.val));
      out.push({
        level: f.bad === 'error' || ((chk || f.k === 'dat') && f.bad !== 'warn') ? 'error' : 'warn',
        why: chk ? 'chk' : 'value',
        title: chk ? t(`Checksum does not match: ${name}`, `Sağlama tutmuyor: ${name}`) : t(`Unexpected value: ${name}`, `Beklenmeyen değer: ${name}`),
        detail: f.val + at(f),
        f: i,
        o: f.o,
      });
    }
    if (f.k !== 'gap' || m.raw || m.full) return;
    const blank = zeros(b, f);
    // after a missing end record the trailing bytes are the cut structure, not appended data
    if (i === last && i > 0 && !blank && m.short === undefined)
      out.push({ level: 'warn', why: 'tail', title: t('Extra data after the end of the format', 'Formatın sonundan sonra ek veri'), detail: t(`${f.n} bytes from offset ${f.o} that no structure accounts for: appended data or garbage.`, `${f.o} konumundan itibaren hiçbir yapının açıklamadığı ${f.n} byte: eklenmiş veri ya da çöp.`), f: i, o: f.o });
    else {
      const big = !blank && (f.n >= BIG_GAP || f.n * 100 >= b.length);
      out.push({ level: big ? 'warn' : 'info', why: 'gap', title: blank ? t('Zero padding', 'Sıfır dolgusu') : t('Unmapped region', 'Tanımsız bölge'), detail: t(`${f.n} bytes at offset ${f.o}`, `${f.o} konumunda ${f.n} byte`), f: i, o: f.o });
    }
  });
  // a last field that stops at the end of the file short of the size it states was cut, even when the parser clipped it quietly
  const end = m.fields[last];
  if (end && !m.raw && !out.some((x) => x.why === 'cut') && end.k !== 'len' && end.k !== 'chk' && end.k !== 'sig' && end.o + end.n === b.length && stated(end) > end.n)
    out.push({ level: 'error', why: 'cut', title: t(`File ends inside ${end.name + where(end)}`, `Dosya ${end.name + where(end)} içinde bitiyor`), detail: t(`${stated(end)} bytes declared, ${end.n} present`, `${stated(end)} byte bildirilmiş, ${end.n} byte var`), f: last, o: end.o });
  const findings = cap(out, t).sort((a, c) => RANK[a.level] - RANK[c.level] || a.o - c.o);
  const errors = findings.filter((x) => x.level === 'error').length;
  const warns = findings.filter((x) => x.level === 'warn').length;
  const status: Status = errors ? 'broken' : warns ? 'suspicious' : 'healthy';
  const summary =
    status === 'healthy'
      ? m.raw
        ? t('Unknown format: nothing to check.', 'Bilinmeyen format: denetlenecek bir şey yok.')
        : m.full
          ? m.err && m.fields.length < MAX_FIELDS ? t('No problems in the mapped part; the rest of the file was not checked.', 'Eşlenen kısımda sorun yok; dosyanın kalanı denetlenmedi.') : t(`No problems in the first ${MAX_FIELDS.toLocaleString('en-US')} fields; the rest of the file was not checked.`, `İlk ${MAX_FIELDS.toLocaleString('tr-TR')} alanda sorun yok; dosyanın kalanı denetlenmedi.`)
          : t('The structure is complete and its checks pass.', 'Yapı eksiksiz ve denetimleri geçiyor.')
      : status === 'suspicious'
        ? t(`Opens, but ${warns} thing${warns > 1 ? 's look' : ' looks'} off.`, `Açılıyor ama ${warns} şey tuhaf görünüyor.`)
        : findings.some((x) => x.why === 'cut')
          ? t('The file looks truncated: it ends before its structure does.', 'Dosya kesik görünüyor: yapısı bitmeden sona eriyor.')
          : t(`${errors} problem${errors > 1 ? 's' : ''} found.`, `${errors} sorun bulundu.`);
  return { status, summary, findings };
}

/** Keeps the first PER_KIND findings of each kind and level; a damaged file can flag thousands of fields. */
function cap(all: Finding[], t: T): Finding[] {
  const seen = new Map<string, number>();
  const kept: Finding[] = [];
  for (const x of all) {
    const key = x.level + x.why;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    if (n <= PER_KIND) kept.push(x);
  }
  for (const [key, n] of seen) {
    if (n <= PER_KIND) continue;
    const first = kept.find((x) => x.level + x.why === key)!;
    kept.push({ level: first.level, why: 'more', title: t(`${n - PER_KIND} more like “${first.title}”`, `“${first.title}” gibi ${n - PER_KIND} tane daha`), detail: '', f: -1, o: Number.MAX_SAFE_INTEGER });
  }
  return kept;
}
