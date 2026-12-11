import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder, Kind } from '../core/model';
import { FB, HEAP, RELOC, RELOC_ADDEND, SHORT, VAL, wasmCode, wasmNames, wasmRelocs } from './wasm-ops';

const sectionNames = (t: T): Record<number, [string, string]> => ({
  0: ['custom', t('Named extra data; engines ignore it (debug names, producers, source maps).', 'Adı olan ek veri; çalışma ortamları yok sayar (hata ayıklama adları, üretici bilgisi, kaynak haritaları).')],
  1: ['type', t('Function signatures used by imports and functions.', 'İçe aktarımların ve fonksiyonların kullandığı fonksiyon imzaları.')],
  2: ['import', t('Functions, tables, memories, globals and tags the host must provide.', 'Ortamın sağlaması gereken fonksiyonlar, tablolar, bellekler, global’ler ve etiketler.')],
  3: ['function', t('Type index of every function defined in the module.', 'Modülde tanımlanan her fonksiyonun tür indeksi.')],
  4: ['table', t('Tables of references, used by call_indirect.', 'call_indirect’in kullandığı referans tabloları.')],
  5: ['memory', t('Linear memories and their size limits in 64 KiB pages.', 'Doğrusal bellekler ve 64 KiB’lık sayfa cinsinden sınırları.')],
  6: ['global', t('Global variables with their type and initial value.', 'Global değişkenler, türleri ve ilk değerleri.')],
  7: ['export', t('Names under which the host can reach module items.', 'Ortamın modül öğelerine eriştiği adlar.')],
  8: ['start', t('Function that runs automatically when the module is instantiated.', 'Modül örneklendiğinde kendiliğinden çalışan fonksiyon.')],
  9: ['element', t('Segments that fill tables with function references.', 'Tabloları fonksiyon referanslarıyla dolduran segmentler.')],
  10: ['code', t('Bodies of the defined functions: local variables and instructions.', 'Tanımlanan fonksiyonların gövdeleri: yerel değişkenler ve komutlar.')],
  11: ['data', t('Segments copied into linear memory.', 'Doğrusal belleğe kopyalanan segmentler.')],
  12: ['datacount', t('Number of data segments, announced before the code section.', 'Veri segmenti sayısı; code bölümünden önce bildirilir.')],
  13: ['tag', t('Exception tags (exception handling proposal).', 'İstisna etiketleri (exception handling önerisi).')],
});
const UTF8 = new TextDecoder();
const KIND = ['func', 'table', 'memory', 'global', 'tag'];
const NAME_SUB = ['module', 'functions', 'locals', 'labels', 'types', 'tables', 'memories', 'globals', 'elem segments', 'data segments', 'fields', 'tags'];

const MAX_SECTIONS = 10_000;
const MAX_ENTRIES = 50_000;
const MAX_EXPR_OPS = 64;
const MAX_LOCAL_DECLS = 1000;
/** Entries listed over the whole module; past this the viewer would drop fields anyway. */
const MAX_LISTED = 200_000;
const MAX_LISTED_TYPES = 16;
/** Bytes of function code disassembled over the whole module; each instruction is at least one byte, so its fields
 *  stay well under MAX_FIELDS. Charged by bytes, not fields, so a few huge br_tables cannot slip past it. Bodies past it stay one field each. */
const MAX_INSNS = 100_000;

class Stop {}
const STOP = new Stop();

export function wasm(b: Uint8Array, B: Builder) {
  const { t } = B;
  const SN = sectionNames(t);
  let q = 0;
  let end = b.length;
  let listed = 0;

  /** Unsigned LEB128 at q, at most `max` bytes, inside the current section; throws STOP when malformed. */
  const leb = (max = 5) => {
    let x = 0;
    let mul = 1;
    for (let i = 0; ; i++) {
      if (q >= end || i >= max) throw STOP;
      const c = b[q++]!;
      x += (c & 0x7f) * mul;
      mul *= 128;
      if (!(c & 0x80)) return x;
    }
  };
  const sleb = (max: number) => {
    let x = 0;
    let mul = 1;
    for (let i = 0; ; i++) {
      if (q >= end || i >= max) throw STOP;
      const c = b[q++]!;
      x += (c & 0x7f) * mul;
      mul *= 128;
      if (!(c & 0x80)) return c & 0x40 ? x - mul : x;
    }
  };
  /** Signed LEB128 as a bigint, so i64 constants above 2^53 stay exact. */
  const sleb64 = () => {
    let x = 0n;
    let sh = 0n;
    for (let i = 0; ; i++) {
      if (q >= end || i >= 10) throw STOP;
      const c = b[q++]!;
      x |= BigInt(c & 0x7f) << sh;
      sh += 7n;
      if (!(c & 0x80)) return c & 0x40 ? x - (1n << sh) : x;
    }
  };
  const u8 = () => {
    if (q >= end) throw STOP;
    return b[q++]!;
  };
  const field = (k: Kind, name: string, read: () => unknown, desc = '') => {
    const o = q;
    const v = read();
    B.add(o, q - o, k, name, v, desc);
    return v;
  };
  const num = (k: Kind, name: string, fmt: (x: number) => string = String, desc = '') => {
    const o = q;
    const v = leb();
    B.add(o, q - o, k, name, fmt(v), desc);
    return v;
  };
  const text = (n: number) => UTF8.decode(b.subarray(q, q + Math.min(n, 200)));
  const name = (label: string) => {
    const n = num('len', label + t(' length', ' uzunluğu'), by);
    if (q + n > end) throw STOP;
    const s = text(n);
    B.add(q, n, 'str', label, s);
    q += n;
    return s;
  };
  /** s33 heap type: a type index, or a negative one-byte code for an abstract type. */
  const heaptype = () => {
    const x = sleb(5);
    return x < 0 ? (HEAP[x + 128] ?? hx(x + 128)) : t('type ', 'tür ') + x;
  };
  const valtype = () => {
    const c = u8();
    // typed references (function references and GC proposals): ref / ref null followed by a heap type
    if (c === 0x63 || c === 0x64) return (c === 0x63 ? 'ref null ' : 'ref ') + heaptype();
    return VAL[c] ?? SHORT[c] ?? (HEAP[c] ? HEAP[c] + 'ref' : hx(c));
  };
  const reftype = () => field('hdr', t('Element type', 'Öğe türü'), valtype);
  const limits = () => {
    const flags = field('hdr', t('Limit flags', 'Sınır bayrakları'), u8, t('Bit 0: a maximum follows. Bit 1: shared memory. Bit 2: 64-bit addresses.', 'Bit 0: ardından üst sınır gelir. Bit 1: paylaşımlı bellek. Bit 2: 64-bit adresler.')) as number;
    B.bits([
      { at: 0, name: t('Has maximum', 'Üst sınır var'), desc: t('A maximum size follows the minimum.', 'Alt sınırdan sonra bir üst sınır gelir.') },
      { at: 1, name: t('Shared', 'Paylaşımlı'), desc: t('Shared memory, usable by several threads (threads proposal).', 'Birden çok iş parçacığının kullanabildiği paylaşımlı bellek (threads önerisi).') },
      { at: 2, name: t('64-bit index', '64 bit indeks'), desc: t('Addresses and limits are 64-bit (memory64 proposal).', 'Adresler ve sınırlar 64 bittir (memory64 önerisi).') },
    ]);
    const w = flags & 4 ? 10 : 5;
    const o = q;
    const min = leb(w);
    B.add(o, q - o, 'len', t('Minimum', 'Alt sınır'), min);
    if (flags & 1) {
      const p = q;
      const max = leb(w);
      B.add(p, q - p, 'len', t('Maximum', 'Üst sınır'), max);
    }
  };
  const expr = (label: string) =>
    field('hdr', label, () => {
      const ops: string[] = [];
      for (let i = 0; i < MAX_EXPR_OPS; i++) {
        const op = u8();
        if (op === 0x0b) return ops.join(' ; ') || 'end';
        if (op === 0x41) ops.push('i32.const ' + sleb(5));
        else if (op === 0x42) ops.push('i64.const ' + sleb64());
        else if (op === 0x43 || op === 0x44) {
          const n = op === 0x43 ? 4 : 8;
          if (q + n > end) throw STOP;
          const v = new DataView(b.buffer, b.byteOffset + q, n);
          ops.push((n === 4 ? 'f32.const ' : 'f64.const ') + (n === 4 ? v.getFloat32(0, true) : v.getFloat64(0, true)));
          q += n;
        } else if (op === 0x23) ops.push('global.get ' + leb());
        else if (op === 0xd2) ops.push('ref.func ' + leb());
        else if (op === 0xd0) ops.push('ref.null ' + heaptype());
        else if (op >= 0x6a && op <= 0x6c) ops.push(['i32.add', 'i32.sub', 'i32.mul'][op - 0x6a]!);
        else if (op >= 0x7c && op <= 0x7e) ops.push(['i64.add', 'i64.sub', 'i64.mul'][op - 0x7c]!);
        else if (op === 0xfb) {
          // GC constant instructions: struct.new(_default), array.new(_default/_fixed), any/extern conversions, ref.i31
          const k = leb();
          const e = FB[k];
          if (!e || ![0, 1, 6, 7, 8, 26, 27, 28].includes(k)) throw STOP;
          const xs: number[] = [];
          for (let j = 0; j < (e[1] as number); j++) xs.push(leb());
          ops.push([e[0], ...xs].join(' '));
        } else throw STOP;
      }
      throw STOP;
    }, t('Constant expression evaluated at instantiation, ended by 0x0B.', 'Örnekleme anında hesaplanan sabit ifade; 0x0B ile biter.'));
  const preview = (n: number) => {
    let s = '';
    for (let i = q; i < q + Math.min(n, 48); i++) s += b[i]! >= 32 && b[i]! < 127 ? String.fromCharCode(b[i]!) : '.';
    return by(n) + (n ? ' · “' + s + (n > 48 ? '…' : '') + '”' : '');
  };
  const rest = (name: string, desc = '') => {
    if (q < end) B.add(q, end - q, 'dat', name, by(end - q), desc);
    q = end;
  };
  /** A vector of entries: count, then `entry(i)` for each, capped; the unlisted tail stays one field. */
  const entries = (label: string, entry: (i: number) => void, regroup?: () => void) => {
    const n = num('len', t('Count', 'Sayı'), (x) => x + ' ' + label);
    for (let i = 0; i < n && i < MAX_ENTRIES && listed < MAX_LISTED && q < end; i++, listed++) {
      const before = q;
      entry(i);
      if (q === before) throw STOP;
    }
    regroup?.();
    rest(t('More entries (not listed)', 'Diğer kayıtlar (listelenmedi)'));
  };

  B.group(t('Module header', 'Modül başlığı'));
  B.add(0, 4, 'sig', t('Magic', 'İmza'), '00 61 73 6D', t('“\\0asm”. Every WebAssembly binary starts with these 4 bytes.', '“\\0asm”. Her WebAssembly ikili dosyası bu 4 byte ile başlar.'));
  if (b.length < 8) return;
  const component = b[6] === 1 && b[7] === 0;
  B.add(4, 4, 'hdr', t('Version', 'Sürüm'), component ? t(`${b[4]! | (b[5]! << 8)} · component (layer 1)`, `${b[4]! | (b[5]! << 8)} · bileşen (katman 1)`) : (b[4]! | (b[5]! << 8)) + t(' · core module', ' · çekirdek modül'), t(
    'Binary format version, little-endian. 1 is the core module format; byte 6 = 1 marks a component-model binary.',
    'İkili biçim sürümü, little-endian. 1 çekirdek modül biçimidir; 6. byte’ın 1 olması bileşen modeli (component model) ikilisi demektir.',
  ));
  if (component) {
    // shortcut: component-model sections are not decoded, upgrade when components become common on the web
    B.group(t('Component sections', 'Bileşen bölümleri'));
    B.add(8, b.length - 8, 'dat', t('Component body', 'Bileşen gövdesi'), by(b.length - 8));
    return;
  }

  let imported = 0;
  const names = wasmNames(b);
  const rel = wasmRelocs(b);
  const fname = (i: number) => names(i) ?? rel.funcs.get(i);
  let insns = MAX_INSNS;
  // a function section promises a code section with the bodies; without one the module was cut
  let bodies = false;
  let p = 8;
  let n = 0;
  for (; p < b.length && n < MAX_SECTIONS; n++) {
    const id = b[p]!;
    q = p + 1;
    end = b.length;
    let size: number;
    try {
      size = leb();
    } catch {
      B.group(t('Truncated section', 'Kesik bölüm'));
      B.add(p, 1, 'hdr', t('Section id', 'Bölüm kimliği'), id);
      B.short(b.length);
      break;
    }
    const s = q;
    end = Math.min(s + size, b.length);
    let custom = '';
    if (id === 0) {
      try {
        const n = leb();
        if (q + n <= end) custom = text(n);
      } catch {}
      q = s;
    }
    if (id === 3 && size > 1) bodies = true;
    if (id === 10) bodies = false;
    const [sn, sd] = SN[id] ?? [hx(id), t('Unknown section id.', 'Bilinmeyen bölüm kimliği.')];
    const sg = id === 0 ? t(`Custom section · ${custom}`, `Özel bölüm · ${custom}`) : t(`${sn} section`, `${sn} bölümü`);
    B.group(sg);
    B.add(p, 1, 'hdr', t('Section id', 'Bölüm kimliği'), `${id} · ${sn}`, sd);
    B.add(p + 1, s - p - 1, 'len', t('Section size', 'Bölüm boyutu'), by(size), t('Size of the section contents in bytes (LEB128).', 'Bölüm içeriğinin byte cinsinden boyutu (LEB128).'));
    if (s + size > b.length) B.bad(true);
    try {
      if (id === 1) {
        // type indexes count the types inside recursion groups one by one, not the entries of the section
        let ti = 0;
        // every value type is read so the next field lines up; only the first few are shown
        const sig = () => {
          const n = leb();
          const v: string[] = [];
          for (let k = 0; k < n; k++) {
            const x = valtype();
            if (k < MAX_LISTED_TYPES) v.push(x);
          }
          return '(' + v.join(', ') + (n > MAX_LISTED_TYPES ? ', … ' + n : '') + ')';
        };
        /** GC field type: a value type or a packed i8/i16, then 0 const / 1 var. */
        const fieldtype = () => {
          const c = b[q];
          const st = c === 0x78 || c === 0x77 ? (u8(), c === 0x78 ? 'i8' : 'i16') : valtype();
          const m = u8();
          if (m > 1) throw STOP;
          return (m ? 'var ' : 'const ') + st;
        };
        const COMP: Record<number, string> = { 0x60: 'func', 0x5f: 'struct', 0x5e: 'array' };
        const comp = (label: string) => {
          const form = b[q]!;
          field('hdr', label + t('Type form', 'Tür biçimi'), () => hx(u8()) + (COMP[form] ? ' · ' + COMP[form] : ''), t('0x60 a function type, 0x5F a struct, 0x5E an array (GC).', '0x60 fonksiyon türü, 0x5F struct, 0x5E dizi (GC).'));
          if (form === 0x60) {
            field('hdr', t('Parameters', 'Parametreler'), sig, t('Count, then one value type per parameter.', 'Sayı, ardından her parametre için bir değer türü.'));
            field('hdr', t('Results', 'Sonuçlar'), sig, t('Count, then one value type per result.', 'Sayı, ardından her sonuç için bir değer türü.'));
          } else if (form === 0x5f) {
            const n = num('len', t('Fields', 'Alanlar'));
            for (let k = 0; k < n; k++) field('hdr', t(`Field ${k}`, `Alan ${k}`), fieldtype, t('Storage type (i8 and i16 are packed), then mutability.', 'Saklama türü (i8 ve i16 paketlidir), ardından değiştirilebilirlik.'));
          } else if (form === 0x5e) field('hdr', t('Element', 'Öğe'), fieldtype, t('Storage type of every element, then mutability.', 'Her öğenin saklama türü, ardından değiştirilebilirlik.'));
          else throw STOP;
        };
        const sub = () => {
          const c = b[q];
          const label = `#${ti} `;
          if (c === 0x50 || c === 0x4f)
            field('hdr', label + t('Subtype', 'Alt tür'), () => {
              u8();
              const n = leb();
              const xs: number[] = [];
              for (let k = 0; k < n; k++) {
                const x = leb();
                if (k < MAX_LISTED_TYPES) xs.push(x);
              }
              return (c === 0x4f ? 'sub final' : 'sub') + (n ? t(' of ', ' üst türü ') + xs.join(', ') + (n > MAX_LISTED_TYPES ? ' …' : '') : '');
            }, t('0x50 a subtype that may be extended, 0x4F a final one; then the indexes of its supertypes.', '0x50 genişletilebilir alt tür, 0x4F son (final) alt tür; ardından üst türlerinin indeksleri.'));
          comp(c === 0x50 || c === 0x4f ? '' : label);
          ti++;
        };
        entries(t('type entries', 'tür kaydı'), () => {
          if (b[q] !== 0x4e) return sub();
          const o = q;
          u8();
          const n = leb();
          B.add(o, q - o, 'hdr', t('Recursion group', 'Özyineleme grubu'), n ? t(`${n} types · #${ti}–#${ti + n - 1}`, `${n} tür · #${ti}–#${ti + n - 1}`) : t('empty', 'boş'), t('0x4E, then the types that may refer to each other; each takes its own type index.', '0x4E, ardından birbirine başvurabilen türler; her biri kendi tür indeksini alır.'));
          for (let k = 0; k < n && listed < MAX_LISTED; k++, listed++) sub();
        });
      }
      else if (id === 2)
        entries(t('imports', 'içe aktarım'), (i) => {
          const mod = name(`#${i} ` + t('Module name', 'Modül adı'));
          const nm = name(t('Item name', 'Öğe adı'));
          const kind = field('hdr', t('Import kind', 'İçe aktarım türü'), () => {
            const k = u8();
            return k + ' · ' + (KIND[k] ?? '?');
          }, `${mod}.${nm}`) as string;
          const k = parseInt(kind);
          if (k === 0) num('hdr', t('Type index', 'Tür indeksi'), String, t('Signature from the type section.', 'type bölümündeki imza.'));
          else if (k === 1) (reftype(), limits());
          else if (k === 2) limits();
          else if (k === 3) (field('hdr', t('Value type', 'Değer türü'), valtype), field('hdr', t('Mutability', 'Değiştirilebilirlik'), () => (u8() ? 'var' : 'const')));
          else if (k === 4) (field('hdr', t('Attribute', 'Öznitelik'), u8), num('hdr', t('Type index', 'Tür indeksi')));
          else throw STOP;
          if (k === 0) imported++;
        });
      else if (id === 3) entries(t('functions', 'fonksiyon'), (i) => num('hdr', t(`Function #${imported + i} type`, `Fonksiyon #${imported + i} türü`)));
      else if (id === 4)
        entries(t('tables', 'tablo'), () => {
          const init = b[q] === 0x40;
          if (init)
            field('hdr', t('Table form', 'Tablo biçimi'), () => {
              u8();
              if (u8() !== 0) throw STOP;
              return '0x40 0x00 · ' + t('with initializer', 'ilk değerli');
            }, t('Typed function references: an initial value expression follows the limits.', 'Tipli fonksiyon referansları: sınırlardan sonra bir ilk değer ifadesi gelir.'));
          reftype();
          limits();
          if (init) expr(t('Initial value', 'İlk değer'));
        });
      else if (id === 5) entries(t('memories', 'bellek'), limits);
      else if (id === 6)
        entries(t('globals', 'global'), (i) => {
          field('hdr', `#${i} ` + t('Value type', 'Değer türü'), valtype);
          field('hdr', t('Mutability', 'Değiştirilebilirlik'), () => (u8() ? 'var' : 'const'));
          expr(t('Initial value', 'İlk değer'));
        });
      else if (id === 7)
        entries(t('exports', 'dışa aktarım'), (i) => {
          name(`#${i} ` + t('Export name', 'Dışa aktarım adı'));
          field('hdr', t('Export kind', 'Dışa aktarım türü'), () => {
            const k = u8();
            return k + ' · ' + (KIND[k] ?? '?');
          });
          num('hdr', t('Index', 'İndeks'), String, t('Index into the space of that kind; imports come first.', 'O türün indeks uzayındaki yeri; içe aktarımlar önce gelir.'));
        });
      else if (id === 8) num('hdr', t('Start function', 'Başlangıç fonksiyonu'), (x) => '#' + x);
      else if (id === 9) {
        num('len', t('Count', 'Sayı'), (x) => x + t(' segments', ' segment'));
        // shortcut: the 8 element segment encodings are not decoded one by one, upgrade if element layouts matter
        rest(t('Element segments', 'Öğe segmentleri'), t('Mode, target table, offset expression and function indexes of each segment.', 'Her segmentin modu, hedef tablosu, ofset ifadesi ve fonksiyon indeksleri.'));
      } else if (id === 10)
        entries(t('function bodies', 'fonksiyon gövdesi'), (i) => {
          const nm = fname(imported + i);
          B.group(t(`Function #${imported + i}`, `Fonksiyon #${imported + i}`) + (nm ? ' · ' + nm : ''));
          const size = num('len', t(`Body #${imported + i} size`, `Gövde #${imported + i} boyutu`), by);
          const z = q + size;
          if (z > end) throw STOP;
          const outer = end;
          end = z;
          const decls = num('len', t('Local declarations', 'Yerel bildirimler'));
          for (let k = 0; k < decls && k < MAX_LOCAL_DECLS && q < end; k++) field('hdr', t('Locals', 'Yerel değişkenler'), () => leb() + ' × ' + valtype(), t('Run-length encoded: count and value type.', 'Tekrar sayısıyla kodlanır: adet ve değer türü.'));
          // shortcut: past MAX_LOCAL_DECLS the rest of the locals and the code stay one field, upgrade if such bodies appear in practice
          if (decls > MAX_LOCAL_DECLS) rest(t('More locals and instructions', 'Diğer yerel değişkenler ve komutlar'));
          if (q < end && end - q <= insns) (wasmCode(b, q, end, B, fname, rel.at),(insns -= end - q));
          else
            rest(
              t('Instructions', 'Komutlar'),
              t(`Bytecode of the function, ending with 0x0B (end). Not disassembled: the module has more than the ${MAX_INSNS} bytes of code disassembled per file.`, `Fonksiyonun bayt kodu; 0x0B (end) ile biter. Çözülmedi: modülde dosya başına çözülen ${MAX_INSNS} byte’tan fazla kod var.`),
            );
          q = end;
          end = outer;
        }, () => B.group(sg));
      else if (id === 11)
        entries(t('segments', 'segment'), (i) => {
          const flag = num('hdr', `#${i} ` + t('Segment mode', 'Segment modu'), (x) => x + ' · ' + ([t('active', 'aktif'), t('passive', 'pasif'), t('active, explicit memory', 'aktif, belirtilmiş bellek')][x] ?? '?'), t('0 active in memory 0, 1 passive (copied by memory.init), 2 active with a memory index.', '0 bellek 0’da aktif, 1 pasif (memory.init ile kopyalanır), 2 bellek indeksiyle aktif.'));
          if (flag > 2) throw STOP;
          if (flag === 2) num('hdr', t('Memory index', 'Bellek indeksi'));
          if (flag !== 1) expr(t('Offset', 'Ofset'));
          const n = num('len', t('Data size', 'Veri boyutu'), by);
          if (q + n > end) throw STOP;
          B.add(q, n, 'dat', t('Data bytes', 'Veri byte’ları'), preview(n), t('Initial memory contents.', 'Belleğin ilk içeriği.'));
          q += n;
        });
      else if (id === 12) num('len', t('Data segment count', 'Veri segmenti sayısı'));
      else if (id === 13)
        entries(t('tags', 'etiket'), (i) => {
          field('hdr', `#${i} ` + t('Attribute', 'Öznitelik'), u8);
          num('hdr', t('Type index', 'Tür indeksi'));
        });
      else if (id === 0) {
        name(t('Custom name', 'Özel ad'));
        if (custom === 'name') {
          for (let k = 0; k < MAX_ENTRIES && listed < MAX_LISTED && q < end; k++, listed++) {
            const x = b[q]!;
            field('hdr', t('Subsection id', 'Alt bölüm kimliği'), () => u8() + ' · ' + (NAME_SUB[x] ?? '?'));
            const n = num('len', t('Subsection size', 'Alt bölüm boyutu'), by);
            if (q + n > end) throw STOP;
            B.add(q, n, 'dat', t('Subsection · ', 'Alt bölüm · ') + (NAME_SUB[x] ?? '?'), preview(n), x === 0 ? t('Debug name of the module itself.', 'Modülün kendi hata ayıklama adı.') : t('Debug names: a vector of index and name pairs.', 'Hata ayıklama adları: indeks ve ad çiftlerinden oluşan vektör.'));
            q += n;
          }
          rest(t('More subsections (not listed)', 'Diğer alt bölümler (listelenmedi)'));
        } else if (custom.startsWith('reloc.')) {
          num('hdr', t('Target section', 'Hedef bölüm'), (x) => t(`section #${x}`, `bölüm #${x}`), t('Index of the section whose values these entries patch, counting every section from 0.', 'Bu kayıtların değerlerini düzelttiği bölümün indeksi; bütün bölümler 0’dan sayılır.'));
          entries(t('relocations', 'yer değiştirme'), (i) => {
            const ty = field('hdr', `#${i} ` + t('Type', 'Tür'), () => {
              const k = u8();
              return k + ' · ' + (RELOC[k] ? 'R_WASM_' + RELOC[k] : '?');
            }) as string;
            const k = parseInt(ty);
            if (!RELOC[k]) throw STOP;
            num('hdr', t('Offset', 'Ofset'), hx, t('Where the value sits, from the start of the target section contents.', 'Değerin yeri; hedef bölüm içeriğinin başından.'));
            num('hdr', k === 6 ? t('Type index', 'Tür indeksi') : t('Symbol', 'Sembol'), (x) => (k === 6 ? String(x) : `${x}${rel.syms[x] ? ' · ' + rel.syms[x] : ''}`));
            if (RELOC_ADDEND.has(k)) field('hdr', t('Addend', 'Ek değer'), () => sleb(5));
          });
        } else if (custom === 'linking') {
          num('hdr', t('Linking version', 'Bağlama sürümü'));
          const SUB: Record<number, string> = { 5: 'segment info', 6: 'init functions', 7: 'comdat info', 8: 'symbol table' };
          for (let k = 0; k < MAX_ENTRIES && listed < MAX_LISTED && q < end; k++, listed++) {
            const x = b[q]!;
            field('hdr', t('Subsection id', 'Alt bölüm kimliği'), () => u8() + ' · ' + (SUB[x] ?? '?'));
            const n = num('len', t('Subsection size', 'Alt bölüm boyutu'), by);
            if (q + n > end) throw STOP;
            B.add(q, n, 'dat', t('Subsection · ', 'Alt bölüm · ') + (SUB[x] ?? '?'), x === 8 ? t(`${rel.syms.length} symbols`, `${rel.syms.length} sembol`) : preview(n), t('Linker metadata of a relocatable object (not loaded by engines).', 'Yer değiştirilebilir bir nesnenin bağlayıcı bilgisi (çalışma ortamları yüklemez).'));
            q += n;
          }
          rest(t('More subsections (not listed)', 'Diğer alt bölümler (listelenmedi)'));
        } else rest(t('Custom payload', 'Özel içerik'), t('Contents defined by the tool that wrote this section.', 'İçeriği bu bölümü yazan aracın tanımladığı veri.'));
      } else rest(t('Section contents', 'Bölüm içeriği'));
    } catch (e) {
      if (!(e instanceof Stop)) throw e;
    }
    p = s + size;
  }
  if (bodies && n < MAX_SECTIONS) B.short(b.length);
  if (p < b.length && n >= MAX_SECTIONS) {
    B.group(t('More sections (not listed)', 'Diğer bölümler (listelenmedi)'));
    B.add(p, b.length - p, 'dat', t('Sections', 'Bölümler'), by(b.length - p));
  }
}
