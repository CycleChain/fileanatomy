import { by, hx, reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';
import { count, peek } from './gguf';

/** The library refuses a longer header, so that a file cannot make a reader parse endless JSON. */
const MAX_HEADER = 100_000_000;
/** Header entries with a field for each part, and tensors with a field for their data; the rest of a list is one field. */
const MAX_ENTRIES = 5000;
const MAX_ROWS = 10_000;

/** Bits of one number of each type (tensor.rs, Dtype::bitsize). */
const BITS: Record<string, number> = {
  BOOL: 8, F4: 4, F6_E2M3: 6, F6_E3M2: 6, U8: 8, I8: 8, F8_E5M2: 8, F8_E4M3: 8, F8_E8M0: 8, F8_E4M3FNUZ: 8, F8_E5M2FNUZ: 8,
  I16: 16, U16: 16, F16: 16, BF16: 16, I32: 32, U32: 32, F32: 32, C64: 64, F64: 64, I64: 64, U64: 64,
};

/** No magic: a length that a header can have, then a JSON object whose first member is an object too, or an empty one. */
export function safetensorsMatch(b: Uint8Array) {
  if (b.length < 10 || b[8] !== 0x7b) return false;
  const n = Number(reader(b, true).big(0));
  return n >= 2 && n <= MAX_HEADER && /^\{(?:\s*"(?:[^"\\]|\\.)*"\s*:\s*\{|\s*\}\s*$)/.test(reader(b, true).str(8, Math.min(n, 2048)));
}

interface Member { key: string; o: number; v: number; e: number }
interface Obj { list: Member[]; close: number; ok: boolean }

const blank = (c: number | undefined) => c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09;

/** Members of the JSON object that opens at p: where each key and value stands. Stops at the first thing that is not JSON; `ok` is false then, and `close` is where the member it could not read begins. */
function members(b: Uint8Array, p: number, z: number): Obj {
  const list: Member[] = [];
  const skip = () => { while (p < z && blank(b[p])) p++; };
  /** Moves past the string that opens at p. */
  const str = () => {
    for (p++; p < z && b[p] !== 0x22; p++) if (b[p] === 0x5c) p++;
    return ++p <= z;
  };
  let o = p;
  const stop = () => ({ list, close: Math.min(o, z), ok: false });
  p++;
  skip();
  o = p;
  if (b[p] === 0x7d && p < z) return { list, close: p, ok: true };
  for (;;) {
    skip();
    o = p;
    if (p >= z || b[p] !== 0x22 || !str()) return stop();
    let key = '';
    try {
      key = JSON.parse(new TextDecoder().decode(b.subarray(o, p)));
    } catch {
      return stop();
    }
    skip();
    if (p >= z || b[p] !== 0x3a) return stop();
    p++;
    skip();
    const v = p;
    let depth = 0;
    while (p < z) {
      const c = b[p]!;
      if (c === 0x22) {
        if (!str()) return stop();
        continue;
      }
      if (c === 0x7b || c === 0x5b) depth++;
      else if (c === 0x7d || c === 0x5d) {
        if (!depth) break;
        if (!--depth) {
          // after the closing bracket only the end of this member may follow
          p++;
          skip();
          if (p < z && b[p] !== 0x2c && b[p] !== 0x7d) return stop();
          continue;
        }
      } else if (c === 0x2c && !depth) break;
      p++;
    }
    if (p >= z || p === v) return stop();
    list.push({ key, o, v, e: p });
    if (b[p] === 0x7d) return { list, close: p, ok: true };
    if (b[p] !== 0x2c) return stop();
    o = ++p;
  }
}

/** The JSON value in [o, z); undefined when it is not valid. */
const json = (b: Uint8Array, o: number, z: number): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(b.subarray(o, z)));
  } catch {
    return undefined;
  }
};
const valid = (b: Uint8Array, o: number, z: number) => {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(o, z));
    return true;
  } catch {
    return false;
  }
};
/** A list as the library reads it: 1.0, 1e3 and -0 are no whole numbers to it. */
const plain = (b: Uint8Array, o: number, z: number) => (b.subarray(o, z).some((c) => c === 0x2e || c === 0x65 || c === 0x45 || c === 0x2d) ? undefined : json(b, o, z));
/** A list of numbers that can be sizes or offsets. */
const whole = (x: unknown): x is number[] => Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0);

interface Tensor { name: string; type: string; shape: number[]; o: number; z: number; at: number; end: number; clash?: boolean }

const label = (s: string) => (s.length > 80 ? s.slice(0, 80) + '…' : s);
const shaped = (t: T, s: number[]) => (s.length ? s.map((n) => String(n)).join('×') : t('scalar', 'skaler'));

export function safetensors(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  B.group(t('Header length', 'Başlık uzunluğu'));
  if (L < 8) {
    B.add(0, 8, 'len', t('Length of the JSON header', 'JSON başlığının uzunluğu'), t('cut', 'yarım'));
    B.short(L);
    return;
  }
  const r = reader(b, true);
  const n = Number(r.big(0));
  B.add(0, 8, 'len', t('Length of the JSON header', 'JSON başlığının uzunluğu'), r.big(0) + ' byte' + (n > MAX_HEADER ? t(' · over the limit of 100 MB', ' · 100 MB sınırının üstünde') : ''), t('An unsigned 64-bit little-endian number. The format has no signature; the file starts with this.', 'İşaretsiz 64 bitlik little-endian bir sayı. Formatın imzası yoktur; dosya bununla başlar.'));
  if (n > MAX_HEADER) B.bad('error');
  else if (8 + n > L) B.bad(true);
  const start = 8 + n;
  const z = Math.min(start, L);
  if (L <= 8) return B.short(L);

  // JSON header
  B.group(t('JSON header', 'JSON başlığı'));
  if (b[8] !== 0x7b || !n) {
    if (n) B.add(8, z - 8, 'str', 'JSON', by(z - 8), t('The header must begin with { (7B).', 'Başlık { (7B) ile başlamalıdır.'));
    B.bad('error');
    if (start < L) B.add(start, L - start, 'dat', t('Data without an entry', 'Kaydı olmayan veri'), by(L - start));
    return;
  }
  const top = members(b, 8, z);
  const utf = start > L || valid(b, 8, z);
  // nothing is left to mark as the fault when the text ends right after a brace or a comma
  const open = !top.ok && top.close >= z && start <= L;
  const list: Tensor[] = [];
  const seen = new Set<string>();
  let meta: Member | null = null;
  let entries = 0;
  B.add(8, (top.list[0]?.o ?? top.close) - 8, 'str', t('Object start', 'Nesne başlangıcı'), '{' + (open ? t(' · never closed', ' · hiç kapanmıyor') : utf ? '' : t(' · the header is not valid UTF-8', ' · başlık geçerli UTF-8 değil')), t('The header is one JSON object: a member for each tensor, and __metadata__ for notes.', 'Başlık tek bir JSON nesnesidir: her tensör için bir üye, notlar için de __metadata__.'));
  if (!utf || open) B.bad('error');
  let more = -1;
  let faulty = 0;
  const told = top.list.map((x, i) => (x.key === '__metadata__' ? null : facts(b, x, top.list[i + 1]?.o ?? top.close)));
  for (const x of told) if (x?.tensor) list.push(x.tensor);
  list.sort((x, y) => x.o - y.o || x.z - y.z);
  let end = 0;
  for (const x of list) {
    x.clash = x.o < end;
    end = Math.max(end, x.z);
  }
  top.list.forEach((x, i) => {
    const next = top.list[i + 1]?.o ?? top.close;
    const show = entries < MAX_ENTRIES;
    if (!show && more < 0) more = x.o;
    entries++;
    const dup = seen.has(x.key);
    seen.add(x.key);
    if (show) B.group(x.key === '__metadata__' ? '__metadata__' : t(`Tensor: ${label(x.key)}`, `Tensör: ${label(x.key)}`));
    if (x.key === '__metadata__') meta = x;
    const wrong = x.key === '__metadata__' ? notes(b, B, x, next, dup, show) : entry(b, B, x, told[i]!, next, dup, show, L - start);
    if (!show && wrong) faulty++;
  });
  if (more >= 0) {
    B.group(t('More tensors', 'Diğer tensörler'));
    B.add(more, top.close - more, 'str', t('More entries', 'Diğer kayıtlar'), `${by(top.close - more)} · ` + t(`${count(t, entries - MAX_ENTRIES)} entries`, `${count(t, entries - MAX_ENTRIES)} kayıt`) + (faulty ? t(` · ${count(t, faulty)} not valid`, ` · ${count(t, faulty)} geçersiz`) : ''), t('Each one is an entry as above; their data is listed below.', 'Her biri yukarıdakiler gibi bir kayıttır; verileri aşağıda listelenir.'));
    if (faulty) B.bad('error');
  }
  B.group(t('End of the header', 'Başlığın sonu'));
  if (top.ok) {
    B.add(top.close, 1, 'str', t('Object end', 'Nesne sonu'), '}');
    let p = top.close + 1;
    while (p < z && blank(b[p])) p++;
    if (p > top.close + 1) B.add(top.close + 1, p - top.close - 1, 'str', t('Padding', 'Dolgu'), by(p - top.close - 1), t('Spaces after the JSON, usually as many as bring the data to a multiple of 8.', 'JSON’dan sonraki boşluklar; çoğunlukla veriyi 8’in katına getirecek kadar.'));
    if (p < z) {
      B.add(p, z - p, 'str', t('Not JSON', 'JSON değil'), by(z - p), t('Nothing but spaces may follow the object.', 'Nesneden sonra yalnızca boşluk gelebilir.'));
      B.bad('error');
    }
  } else if (top.close < z) {
    B.add(top.close, z - top.close, 'str', start > L ? t('Cut text', 'Yarım kalmış metin') : t('Not valid JSON', 'Geçerli JSON değil'), by(z - top.close), t('Reading the JSON stopped here.', 'JSON okuması burada durdu.'));
    if (start <= L) B.bad('error');
  }
  if (start > L) return B.short(L);

  const { stop, tidy } = data(b, B, list, start, top.ok);
  tour(b, B, { n, start, top, meta, list, end: stop, tidy });
}

/** __metadata__: a map from string to string. Returns whether something in it is wrong. */
function notes(b: Uint8Array, B: Builder, x: Member, next: number, dup: boolean, show: boolean) {
  const { t } = B;
  const D: Record<string, string> = { format: t('Library whose tensors were saved: pt is PyTorch, np NumPy, tf TensorFlow.', 'Tensörleri kaydeden kütüphane: pt PyTorch, np NumPy, tf TensorFlow.') };
  const m = b[x.v] === 0x7b ? members(b, x.v, x.e) : null;
  const ok = !!m?.ok;
  if (show) {
    B.add(x.o, (m?.list[0]?.o ?? (m ? m.close : next)) - x.o, 'str', t('Notes about the file', 'Dosya hakkında notlar'), '__metadata__' + (ok ? '' : t(' · not a map of strings', ' · metin eşlemesi değil')), t('Free text for people and programs. Every value must be a string.', 'İnsanlar ve programlar için serbest metin. Her değer bir string olmalıdır.'));
    if (dup || !ok) B.bad('error');
  }
  let bad = dup || !ok;
  let rest = false;
  const seen = new Set<string>();
  m?.list.forEach((y, i) => {
    const v = json(b, y.v, y.e);
    const twice = seen.has(y.key);
    seen.add(y.key);
    const wrong = typeof v !== 'string' || twice;
    if (wrong) bad = true;
    if (!show || i >= MAX_ENTRIES) return void (rest ||= wrong);
    B.add(y.o, (m.list[i + 1]?.o ?? m.close) - y.o, 'str', label(y.key) || '""', (twice ? t('given twice · ', 'iki kez verilmiş · ') : '') + (typeof v === 'string' ? v : t('not a string', 'string değil')), Object.hasOwn(D, y.key) ? D[y.key] : '');
    if (wrong) B.bad('error');
  });
  if (show && m && m.list.length > MAX_ENTRIES) {
    B.add(m.list[MAX_ENTRIES]!.o, m.close - m.list[MAX_ENTRIES]!.o, 'str', t('More notes', 'Diğer notlar'), `${count(t, m.list.length - MAX_ENTRIES)}` + (rest ? t(' · not all valid', ' · hepsi geçerli değil') : ''));
    if (rest) B.bad('error');
  }
  if (show && m && next > m.close) B.add(m.close, next - m.close, 'str', t('End of the notes', 'Notların sonu'), ok ? '}' : by(next - m.close));
  return bad;
}

/** What the entry of a tensor says; `tensor` is missing when it gives no usable place. */
function facts(b: Uint8Array, x: Member, next: number) {
  const m = b[x.v] === 0x7b ? members(b, x.v, x.e) : null;
  const get = (k: string) => { const y = m?.list.find((q) => q.key === k); return y && (k === 'dtype' ? json : plain)(b, y.v, y.e); };
  const type = get('dtype');
  const shape = get('shape');
  const off = get('data_offsets');
  const bits = typeof type === 'string' && Object.hasOwn(BITS, type) ? BITS[type]! : 0;
  const place = whole(off) && off.length === 2 && off[1]! >= off[0]!;
  const need = bits && whole(shape) ? shape.reduce((a, d) => a * d, bits) / 8 : NaN;
  const fits = place && need === off[1]! - off[0]!;
  const lacks = ['dtype', 'shape', 'data_offsets'].filter((k) => !m?.list.some((q) => q.key === k));
  const twice = !!m && new Set(m.list.map((q) => q.key)).size < m.list.length;
  const tensor: Tensor | undefined = place ? { name: x.key, type: bits ? (type as string) : '?', shape: whole(shape) ? shape : [], o: off[0]!, z: off[1]!, at: x.o, end: next } : undefined;
  return { m, type, shape, bits, need, fits, lacks, twice, tensor };
}

/** One tensor: dtype, shape and data_offsets. Returns whether something in it is wrong. */
function entry(b: Uint8Array, B: Builder, x: Member, { m, type, shape, bits, need, fits, lacks, twice, tensor }: ReturnType<typeof facts>, next: number, dup: boolean, show: boolean, room: number) {
  const { t } = B;
  const bad = dup || twice || !m?.ok || lacks.length > 0 || !bits || !whole(shape) || !fits || !!tensor?.clash;
  if (!show) return bad;
  B.add(x.o, (m?.list[0]?.o ?? (m ? m.close : next)) - x.o, 'str', t('Name', 'Ad'), x.key + (dup || twice ? t(' · given twice', ' · iki kez verilmiş') : lacks.length ? t(` · without ${lacks.join(', ')}`, ` · eksik: ${lacks.join(', ')}`) : m?.ok ? '' : t(' · not valid', ' · geçerli değil')));
  if (dup || twice || !m?.ok || lacks.length) B.bad('error');
  m?.list.forEach((y, i) => {
    const e = m.list[i + 1]?.o ?? m.close;
    const n = e - y.o;
    if (y.key === 'dtype') {
      B.add(y.o, n, 'hdr', 'dtype', (typeof type === 'string' ? type : '?') + (bits ? '' : t(' · unknown type', ' · bilinmeyen tür')), bits ? t(`Type of the numbers: ${bits} bits each.`, `Sayıların türü: her biri ${bits} bit.`) : '');
      if (!bits) B.bad('error');
    } else if (y.key === 'shape') {
      B.add(y.o, n, 'len', 'shape', whole(shape) ? `[${shape.join(', ')}]` : t('not a list of whole numbers', 'tam sayı listesi değil'), t('Length of each dimension; the last one runs fastest (row-major order).', 'Her boyutun uzunluğu; en hızlı ilerleyen sonuncusudur (satır öncelikli sıra).'));
      if (!whole(shape)) B.bad('error');
    } else if (y.key === 'data_offsets') {
      const far = !!tensor && tensor.z > room;
      B.add(y.o, n, 'len', 'data_offsets', (tensor ? `[${tensor.o}, ${tensor.z}] · ${by(tensor.z - tensor.o)}` : t('not a pair of offsets', 'bir ofset çifti değil')) + (tensor?.clash ? t(' · starts inside another tensor', ' · başka bir tensörün içinde başlıyor') : '') + (tensor && !fits && Number.isFinite(need) ? t(` · type and shape need ${Number.isInteger(need) ? count(t, need) + ' bytes' : 'a part of a byte'}`, ` · tür ve şekil ${Number.isInteger(need) ? count(t, need) + ' byte' : 'yarım byte'} gerektiriyor`) : ''), t('Start and end of the tensor, counted from the first byte after the header. Their difference must be the size that dtype and shape give.', 'Tensörün başı ve sonu; başlıktan sonraki ilk byte’tan sayılır. Farkları, dtype ve shape’in verdiği boyut olmalıdır.'));
      if (!fits || tensor?.clash) B.bad('error');
      else if (far) B.bad(true);
    } else {
      B.add(y.o, n, 'str', label(y.key) || '""', by(n), t('Not part of the format; readers skip it or refuse the file.', 'Formatın parçası değil; okuyucular ya atlar ya da dosyayı reddeder.'));
      B.bad(json(b, y.v, y.e) === undefined ? 'error' : 'warn');
    }
  });
  if (m && next > m.close) B.add(m.close, next - m.close, 'str', t('End of the entry', 'Kaydın sonu'), m.ok ? '}' : by(next - m.close));
  return bad;
}

/** The numbers, one field per tensor, for a list sorted by place. No byte may be left out or used twice. Returns where the last tensor ends, and whether they follow each other as they must. */
function data(b: Uint8Array, B: Builder, list: Tensor[], start: number, ok: boolean) {
  const { t } = B;
  const L = b.length;
  if (start < L) B.group(t('Tensor data', 'Tensör verisi'));
  let end = 0;
  let tidy = true;
  let rows = 0;
  let from = -1;
  for (const x of list) {
    if (x.clash) tidy = false;
    if (x.z === x.o && x.o <= end) continue; // empty tensors take no bytes
    const o = start + x.o;
    if (x.o !== end) tidy = false;
    if (x.o > end && start + end < L) {
      if (from >= 0) B.add(from, start + end - from, 'dat', t('More tensors', 'Diğer tensörler'), by(start + end - from)), (from = -1);
      B.add(start + end, x.o - end, 'dat', t('Hole', 'Delik'), by(x.o - end), t('No tensor uses these bytes. The library refuses such a file, because other data could hide here.', 'Bu byte’ları hiçbir tensör kullanmıyor. Kütüphane böyle bir dosyayı reddeder; çünkü buraya başka veri saklanabilir.'));
      B.bad('error');
    }
    if (o < L) {
      if (rows < MAX_ROWS) {
        // the part another tensor already covers stays with that one
        const a = Math.max(o, start + end);
        const some = a === o ? peek(t, b, o, x.z - x.o, x.type) : '';
        if (start + x.z > a) B.add(a, start + x.z - a, 'dat', label(x.name) || '""', `${by(start + x.z - a)} · ${x.type} ${shaped(t, x.shape)}` + (a > o ? t(' · lies over the tensor before', ' · önceki tensörün üstüne biniyor') : some ? ' · ' + some : ''), t(`${hx(start)} + ${x.o} = ${hx(o)}.`, `${hx(start)} + ${x.o} = ${hx(o)}.`));
        if (a > o && start + x.z > a) B.bad('error');
        rows++;
      } else if (from < 0) from = start + end;
    }
    end = Math.max(end, x.z);
  }
  const stop = start + end;
  if (from >= 0 && Math.min(stop, L) > from) B.add(from, Math.min(stop, L) - from, 'dat', t('More tensors', 'Diğer tensörler'), `${by(Math.min(stop, L) - from)} · ` + t(`${count(t, list.length - rows)} tensors`, `${count(t, list.length - rows)} tensör`));
  if (stop > L) B.short(L);
  else if (stop < L) {
    if (ok) B.group(t('Data no tensor uses', 'Hiçbir tensörün kullanmadığı veri'));
    B.add(stop, L - stop, 'dat', ok ? t('Data after the last tensor', 'Son tensörden sonraki veri') : t('Data without an entry', 'Kaydı olmayan veri'), by(L - stop), t('The file must end where the last tensor ends. The library refuses this one.', 'Dosya son tensörün bittiği yerde bitmelidir. Kütüphane bu dosyayı reddeder.'));
    B.bad('error');
    if (ok) B.trailing();
  }
  return { stop, tidy };
}

function tour(b: Uint8Array, B: Builder, x: { n: number; start: number; top: Obj; meta: Member | null; list: Tensor[]; end: number; tidy: boolean }) {
  const { t } = B;
  const L = b.length;
  B.step(0, 8, t(`Read a 64-bit number: the header takes ${size(t, x.n)}. There is no signature to check, so a reader looks whether the number can be true.`, `64 bitlik bir sayı oku: başlık ${size(t, x.n)}. Denetlenecek bir imza yoktur; okuyucu sayının doğru olup olamayacağına bakar.`));
  B.step(8, x.n, t(`Read that many bytes as JSON. They begin with { and hold ${count(t, x.top.list.length)} members. Up to here a program knows every tensor and has not touched a weight.`, `O kadar byte’ı JSON olarak oku. { ile başlar ve ${count(t, x.top.list.length)} üye içerir. Buraya kadar program bütün tensörleri öğrendi ve tek bir ağırlığa dokunmadı.`));
  if (x.meta) B.step(x.meta.o, x.meta.e - x.meta.o, t('One member, __metadata__, is text about the file. It is not a tensor.', 'Üyelerden biri, __metadata__, dosya hakkında metindir; tensör değildir.'));
  const a = x.list.find((y) => y.z > y.o);
  if (a) {
    B.step(a.at, a.end - a.at, t(`“${label(a.name)}” has type ${a.type} and shape [${a.shape.join(', ')}]. Its data runs from ${a.o} to ${a.z}, counted from the end of the header.`, `“${label(a.name)}”: türü ${a.type}, şekli [${a.shape.join(', ')}]. Verisi, başlığın sonundan sayılarak ${a.o} ile ${a.z} arasındadır.`));
    if (x.start + a.o < L) B.step(x.start + a.o, a.z - a.o, t(`The header ends at ${hx(x.start)}, so the tensor starts at ${hx(x.start)} + ${a.o} = ${hx(x.start + a.o)}. Its ${size(t, a.z - a.o)} can be used as they are.`, `Başlık ${hx(x.start)} konumunda biter; tensör ${hx(x.start)} + ${a.o} = ${hx(x.start + a.o)} konumunda başlar. ${size(t, a.z - a.o)} olduğu gibi kullanılabilir.`));
  }
  if (x.start >= L) return;
  B.step(x.start, L - x.start, x.end !== L
    ? t(`Check that the last tensor ends where the file ends. It does not: it ends at ${hx(x.end)} and the file at ${hx(L)}.`, `Son tensörün dosyanın bittiği yerde bittiğini denetle. Öyle değil: tensör ${hx(x.end)}, dosya ${hx(L)} konumunda bitiyor.`)
    : x.tidy
      ? t('Check that the tensors follow each other without a hole and that the last one ends where the file ends. They do.', 'Tensörlerin arada boşluk bırakmadan art arda geldiğini ve sonuncusunun dosyanın bittiği yerde bittiğini denetle. Öyle.')
      : t('Check that the tensors follow each other without a hole. They do not, so the library refuses the file.', 'Tensörlerin arada boşluk bırakmadan art arda geldiğini denetle. Öyle değil; kütüphane bu yüzden dosyayı reddeder.'));
}
