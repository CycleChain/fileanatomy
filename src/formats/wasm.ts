import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder, Kind } from '../core/model';
import { FB, FC, FD, FE, HEAP, ONE, RELOC, RELOC_ADDEND, SHORT, VAL, wasmCode, wasmNames, wasmRelocs } from './wasm-ops';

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
  9: ['element', t('Lists of references, most often to functions, usually for filling a table.', 'Çoğunlukla fonksiyonlara ait, genellikle bir tabloyu dolduran referans listeleri.')],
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
const HALT = new Stop();

export function wasm(b: Uint8Array, B: Builder) {
  const { t } = B;
  tour(b, B);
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

/** Position of each non-custom section in the order the spec requires; a decoder rejects a section that does not come later than the last one. */
const RANK: Record<number, number> = { 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 13: 6, 6: 7, 7: 8, 8: 9, 9: 10, 12: 11, 10: 12, 11: 13 };
const POW = ['', ' × 128', ' × 128²', ' × 128³', ' × 128⁴'];
/** Past this many custom sections, each run of them is skipped in one step, so the tour still reaches its last section. */
const MAX_CUSTOM_STEPS = 12;

/** Records how a decoder reads the module: the header, each section in the required order, one export followed to its body. */
function tour(b: Uint8Array, B: Builder) {
  const { t } = B;
  const len = b.length;
  const SN = sectionNames(t);
  const num = (x: number | bigint) => t(x.toLocaleString('en'), x.toLocaleString('tr'));
  /** “1 table”, “2 tables”: English only, Turkish keeps the singular after a number. */
  const pl = (n: number | bigint, one: string, many: string) => `${num(n)} ${Number(n) === 1 ? one : many}`;
  const hex = (o: number, n: number) => Array.from(b.subarray(o, o + n), (x) => x.toString(16).toUpperCase().padStart(2, '0')).join(' ');
  let q = 0;
  let z = 0;
  const u8 = () => {
    if (q >= z) throw STOP;
    return b[q++]!;
  };
  const leb = (max = 5) => {
    let x = 0;
    let mul = 1;
    for (let i = 0; ; i++) {
      if (q >= z || i >= max) throw STOP;
      const c = b[q++]!;
      if (i === 4 && c > 0x0f) throw STOP;
      x += (c & 0x7f) * mul;
      mul *= 128;
      if (!(c & 0x80)) return x;
    }
  };
  const leb64 = (max: number) => {
    let x = 0n;
    for (let i = 0; ; i++) {
      if (q >= z || i >= max) throw STOP;
      const c = b[q++]!;
      x |= BigInt(c & 0x7f) << BigInt(7 * i);
      if (!(c & 0x80)) return x;
    }
  };
  const str = () => {
    const n = leb();
    if (q + n > z) throw STOP;
    const s = UTF8.decode(b.subarray(q, q + Math.min(n, 60))).replace(/[\0-\x1f\x7f]/g, '·') + (n > 60 ? '…' : '');
    q += n;
    return s;
  };
  /** A value or reference type: one byte, or ref / ref null and a heap type. */
  const valtype = () => {
    const c = u8();
    if (c === 0x63 || c === 0x64) {
      for (let i = 0; u8() & 0x80; i++) if (i >= 4) throw STOP;
      return 'ref';
    }
    return VAL[c] ?? SHORT[c] ?? (HEAP[c] ? HEAP[c] + 'ref' : hx(c));
  };
  let halt = { o: 0, f: 0 };
  /** Limits at q: flags, minimum and, with bit 0, a maximum; flags this page does not know stop the walk. */
  const limits = () => {
    const o = q;
    const f = u8();
    if (f & ~7) throw ((halt = { o, f }), HALT);
    const w = f & 4 ? 10 : 5;
    const min = leb64(w);
    const max = f & 1 ? leb64(w) : undefined;
    return { o, n: q - o, f, min, max };
  };
  type Limits = ReturnType<typeof limits>;
  const pages = (x: bigint) => t(`${num(x)} × 64 KiB = ${num(x * 65536n)} bytes`, `${num(x)} × 64 KiB = ${num(x * 65536n)} byte`);
  const memSay = ({ o, f, min, max }: Limits, en: string, tr: string) => {
    return t(`Read the limits flags of ${en} at ${hx(o)}: ${hx(f)}.`, `${tr} ${hx(o)} konumundaki sınır bayraklarını oku: ${hx(f)}.`) + t(
      ` Bit 0 is ${f & 1 ? 'set, so a maximum follows the minimum' : 'clear, so there is no maximum'}; bit 1 is ${f & 2 ? 'set: the memory is shared between threads' : 'clear: not shared'}; bit 2 is ${f & 4 ? 'set: memory64, so the limits are 64-bit LEB128 and addresses are i64' : 'clear: 32-bit addresses'}. Minimum ${pages(min)}${max === undefined ? '' : `, maximum ${pages(max)}`}.`,
      ` Bit 0 ${f & 1 ? 'açık: alt sınırı bir üst sınır izliyor' : 'kapalı: üst sınır yok'}; bit 1 ${f & 2 ? 'açık: bellek iş parçacıkları arasında paylaşımlı' : 'kapalı: paylaşımlı değil'}; bit 2 ${f & 4 ? 'açık: memory64; sınırlar 64 bitlik LEB128, adresler i64' : 'kapalı: 32 bitlik adresler'}. Alt sınır ${pages(min)}${max === undefined ? '' : `, üst sınır ${pages(max)}`}.`,
    ) + (f & 2 && !(f & 1) ? t(' A shared memory must declare a maximum, so this one is invalid.', ' Paylaşımlı bellek bir üst sınır bildirmek zorunda; bu bellek geçersiz.') : '')
      + (max !== undefined && max < min ? t(' The maximum is below the minimum, so the limits are invalid.', ' Üst sınır alt sınırdan küçük; sınırlar geçersiz.') : '');
  };

  /** Past the module's own functions, an index names no function at all. */
  const oob = (x: number) => x - imported >= Math.max(fns, 0)
    ? t(` But only ${pl(Math.max(fns, 0), 'function is', 'functions are')} defined here, so the index is out of range and the module is invalid.`, ` Ama burada yalnızca ${num(Math.max(fns, 0))} fonksiyon tanımlı; indeks aralık dışında, modül geçersiz.`)
    : '';
  const magic = len >= 4 && b[0] === 0 && b[1] === 0x61 && b[2] === 0x73 && b[3] === 0x6d;
  if (!magic) return B.step(0, Math.min(4, len), len < 4
    ? t(`The file is only ${num(len)} bytes long, shorter than the 4-byte magic “\\0asm”: there is no module to read.`, `Dosya yalnızca ${num(len)} byte; 4 byte’lık “\\0asm” imzasından kısa: okunacak modül yok.`)
    : t(`The first 4 bytes are ${hex(0, 4)}, not 00 61 73 6D (“\\0asm”): a decoder rejects the file at once.`, `İlk 4 byte ${hex(0, 4)}; 00 61 73 6D (“\\0asm”) değil: çözücü dosyayı hemen reddeder.`));
  B.step(0, 4, t('Check the magic: 00 61 73 6D, “\\0asm”. Every WebAssembly binary starts with it.', 'İmzayı denetle: 00 61 73 6D, yani “\\0asm”. Her WebAssembly ikilisi bununla başlar.'));
  if (len < 8) return B.step(4, len - 4, t(`The 4-byte version should follow, but the file ends at ${hx(len)}: the module is cut.`, `Ardından 4 byte’lık sürüm gelmeli, ama dosya ${hx(len)} konumunda bitiyor: modül yarıda kesilmiş.`));
  const ver = (b[4]! | (b[5]! << 8) | (b[6]! << 16) | (b[7]! << 24)) >>> 0;
  if (b[6] === 1 && b[7] === 0) return B.step(4, 4, t(
    `Read the version: ${hex(4, 4)}. The last two bytes, 01 00, are layer 1: a component-model binary, not a core module. A core decoder requires version 1 and rejects it, and its sections are not walked here.`,
    `Sürümü oku: ${hex(4, 4)}. Son iki byte (01 00) katman 1 demek: çekirdek modül değil, bileşen modeli ikilisi. Çekirdek çözücü sürüm 1 ister ve bunu reddeder; bölümleri burada gezilmiyor.`,
  ));
  if (ver !== 1) return B.step(4, 4, t(`Read the version: ${hex(4, 4)} = ${num(ver)}. The core spec requires 1 (01 00 00 00), so a decoder rejects the module here.`, `Sürümü oku: ${hex(4, 4)} = ${num(ver)}. Çekirdek belirtim 1 (01 00 00 00) ister; çözücü modülü burada reddeder.`));
  B.step(4, 4, t(
    'Read the version: 01 00 00 00 = 1, little-endian, a core module. The rest is a list of sections, each an id byte, a LEB128 size and that many bytes.',
    'Sürümü oku: 01 00 00 00 = 1 (little-endian), çekirdek modül. Gerisi bir bölüm listesidir: her biri bir kimlik byte’ı, LEB128 boyut ve o kadar byte.',
  ));

  interface Sec { id: number; p: number; s: number; n: number }
  const secs: Sec[] = [];
  let p = 8;
  let cutSize = false;
  while (p < len && secs.length < MAX_SECTIONS) {
    q = p + 1;
    z = len;
    let n: number;
    try {
      n = leb();
    } catch {
      cutSize = true;
      break;
    }
    secs.push({ id: b[p]!, p, s: q, n });
    p = q + n;
  }
  const tail = p;
  const many = secs.filter((x) => x.id === 0).length > MAX_CUSTOM_STEPS;
  const sname = (id: number) => SN[id]?.[0] ?? hx(id);

  let rank = 0;
  let prev = '';
  let imported = 0;
  let fns = -1;
  let fsec: Sec | undefined;
  let code = false;
  let dc = -1;
  let firstCustom = true;
  let target: { name: string; x: number; o: number; n: number } | undefined;
  let clean = true;
  for (let i = 0; i < secs.length; i++) {
    const sec = secs[i]!;
    const { id, p, s, n } = sec;
    const e = s + n;
    if (id) {
      const r = RANK[id];
      if (r === undefined) {
        B.step(p, 1, t(`The next section at ${hx(p)} has id ${id}, which is not a known section id, so a decoder rejects the module here.`, `${hx(p)} konumundaki sonraki bölümün kimliği ${id}; bilinen bir bölüm kimliği değil, çözücü modülü burada reddeder.`));
        clean = false;
        break;
      }
      if (r <= rank) {
        B.step(p, 1, t(
          `Section ${id} (${sname(id)}) at ${hx(p)} comes after the ${prev} section. Each non-custom section may appear once, in the order type, import, function, table, memory, tag, global, export, start, element, datacount, code, data, so a decoder rejects the module here.`,
          `${hx(p)} konumundaki ${id} kimlikli bölüm (${sname(id)}), ${prev} bölümünden sonra geliyor. Özel olmayan her bölüm bir kez ve type, import, function, table, memory, tag, global, export, start, element, datacount, code, data sırasıyla gelebilir; çözücü modülü burada reddeder.`,
        ));
        clean = false;
        break;
      }
      rank = r;
      prev = sname(id);
    } else if (many) {
      let j = i;
      while (j + 1 < secs.length && secs[j + 1]!.id === 0) j++;
      // the very last section keeps its own step, so the tour ends on the real last move
      const upto = j === secs.length - 1 && !cutSize && tail >= len ? j - 1 : j;
      if (upto > i) {
        const zz = Math.min(len, secs[upto]!.s + secs[upto]!.n);
        B.step(p, zz - p, t(
          `Skip ${num(upto - i + 1)} custom sections from ${hx(p)} to ${hx(zz)} by their sizes: custom sections play no part in running the module.`,
          `${hx(p)} ile ${hx(zz)} arasındaki ${num(upto - i + 1)} özel bölümü boyutlarına bakarak geç: özel bölümlerin modülün çalışmasında payı yok.`,
        ));
        i = upto;
        continue;
      }
    }

    const lb = hex(p + 1, s - p - 1);
    const sz = i === 0
      ? t(`Read the first section at ${hx(p)}: id ${id} (${sname(id)}), then its size as LEB128, where each byte gives 7 bits, lowest first, and a set top bit means another byte follows. `, `${hx(p)} konumundaki ilk bölümü oku: kimlik ${id} (${sname(id)}), ardından LEB128 boyut; her byte 7 bit verir, en düşük önce gelir, üst bitin açık olması bir byte daha geldiğini gösterir. `)
        + (s - p === 2
          ? t(`${lb} has its top bit clear, so the size is ${num(n)}.`, `${lb} byte’ının üst biti kapalı; boyut ${num(n)}.`)
          : `${lb}: ${Array.from(b.subarray(p + 1, s), (c, k) => (c & 0x7f) + POW[k]!).join(' + ')} = ${num(n)}.`)
      : t(`Section ${id} (${sname(id)}) at ${hx(p)}, size ${num(n)}.`, `${hx(p)} konumunda ${id} kimlikli bölüm (${sname(id)}), boyut ${num(n)}.`);
    const span = t(` Its contents run ${hx(s)} + ${num(n)} = ${hx(e)}${e === len ? ', the end of the file' : ''}.`, ` İçeriği ${hx(s)} konumundan ${hx(s)} + ${num(n)} = ${hx(e)} konumuna dek uzanır${e === len ? '; burası dosyanın sonu' : ''}.`);
    if (e > len) {
      B.step(p, len - p, sz + span + t(` That is past the end of the file at ${hx(len)}: the section is cut, and a decoder stops with an unexpected end.`, ` Bu, dosyanın ${hx(len)} konumundaki sonunu aşıyor: bölüm yarıda kesilmiş; çözücü beklenmedik sonla durur.`));
      clean = false;
      break;
    }

    q = s;
    z = e;
    let more = '';
    let named = false;
    const after: [number, number, string][] = [];
    try {
      if (id === 1) {
        const c = leb();
        more = c
          ? t(` It lists ${pl(c, 'type', 'types')} (a GC recursion group counts as one).`, ` ${num(c)} tür listeliyor (GC özyineleme grubu tek sayılır).`)
          : t(' It lists 0 types.', ' 0 tür listeliyor.');
        if (c && q < z) {
          const f = b[q]!;
          if (f === 0x60) {
            u8();
            const list = () => {
              const k = leb();
              const xs: string[] = [];
              for (let j = 0; j < k && j < MAX_LISTED_TYPES; j++) {
                const v = VAL[u8()];
                if (!v) return undefined;
                xs.push(v);
              }
              return k > MAX_LISTED_TYPES ? undefined : xs.join(', ');
            };
            const ps = list();
            const rs = ps === undefined ? undefined : list();
            more += rs === undefined
              ? t(' Type 0 is 0x60, a function signature.', ' Tür 0: 0x60, fonksiyon imzası.')
              : t(` Type 0 is 0x60, a function: (${ps}) → (${rs}).`, ` Tür 0: 0x60, fonksiyon: (${ps}) → (${rs}).`);
          } else if (f === 0x4e) more += t(' Type 0 opens a recursion group (0x4E, GC).', ' Tür 0 bir özyineleme grubu açıyor (0x4E, GC).');
          else if ([0x4f, 0x50, 0x5e, 0x5f].includes(f)) more += t(` Type 0 starts with ${hx(f)}, a GC type form.`, ` Tür 0 ${hx(f)} ile başlıyor; GC tür biçimi.`);
          else more += t(` Type 0 starts with ${hx(f)}, not a type form the spec defines, so the module is invalid.`, ` Tür 0 ${hx(f)} ile başlıyor; belirtimin tanımladığı bir tür biçimi değil, modül geçersiz.`);
        }
      } else if (id === 2) {
        const c = leb();
        const kinds = [0, 0, 0, 0, 0];
        let first = '';
        let mem: Limits | undefined;
        let k = 0;
        for (; k < c && q < z; k++) {
          const mod = str();
          const nm = str();
          const kd = u8();
          let ty = -1;
          if (kd === 0) ty = leb();
          else if (kd === 1) (valtype(), limits());
          else if (kd === 2) {
            const L = limits();
            mem ??= L;
          }
          else if (kd === 3) (valtype(), u8());
          else if (kd === 4) (u8(), leb());
          else throw STOP;
          kinds[kd]!++;
          if (!k) first = t(`“${mod}.${nm}”, ${['a function with signature type ' + ty, 'a table', 'a memory', 'a global', 'a tag'][kd]}`, `“${mod}.${nm}”: ${['imza türü ' + ty + ' olan bir fonksiyon', 'tablo', 'bellek', 'global', 'etiket'][kd]}`);
        }
        if (k < c) throw STOP;
        imported = kinds[0]!;
        const EN = [['function', 'functions'], ['table', 'tables'], ['memory', 'memories'], ['global', 'globals'], ['tag', 'tags']];
        const TR = ['fonksiyon', 'tablo', 'bellek', 'global', 'etiket'];
        const list = kinds.map((x, j) => (x ? t(`${num(x)} ${EN[j]![x === 1 ? 0 : 1]}`, `${num(x)} ${TR[j]}`) : '')).filter(Boolean).join(', ');
        more = t(` ${pl(c, 'import', 'imports')}${c ? ': ' + list : ''}.`, ` ${num(c)} içe aktarım${c ? ': ' + list : ''}.`)
          + (c ? t(` The first is ${first}.`, ` İlki ${first}.`) : '')
          + (imported
            ? t(` Imported functions come first in the function index space: they take ${imported === 1 ? 'index 0' : `indexes 0–${num(imported - 1)}`}, so the module’s own functions start at ${num(imported)}.`, ` İçe aktarılan fonksiyonlar fonksiyon indeks uzayında önce gelir: ${imported === 1 ? '0 indeksini' : `0–${num(imported - 1)} indekslerini`} alırlar; modülün kendi fonksiyonları ${num(imported)} indeksinden başlar.`)
            : t(' None is a function, so the module’s own functions start at index 0.', ' Hiçbiri fonksiyon değil; modülün kendi fonksiyonları 0 indeksinden başlar.'));
        if (mem) after.push([mem.o, mem.n, kinds[2]! > 1 ? memSay(mem, 'the first imported memory', 'İlk içe aktarılan belleğin') : memSay(mem, 'the imported memory', 'İçe aktarılan belleğin')]);
      } else if (id === 3) {
        fns = leb();
        fsec = sec;
        more = !fns
          ? t(' It declares 0 functions.', ' 0 fonksiyon bildiriyor.')
          : fns === 1
            ? t(` It gives the type index of the one function defined here, which gets index ${num(imported)}.`, ` Burada tanımlanan tek fonksiyonun tür indeksini veriyor; bu fonksiyon ${num(imported)} indeksini alır.`)
            : t(` It gives the type index of each of ${num(fns)} functions defined here; they get indexes ${num(imported)}–${num(imported + fns - 1)}.`, ` Burada tanımlanan ${num(fns)} fonksiyonun her birinin tür indeksini veriyor; bu fonksiyonlar ${num(imported)}–${num(imported + fns - 1)} indekslerini alır.`);
      } else if (id === 4) {
        const c = leb();
        more = t(` ${pl(c, 'table', 'tables')}.`, ` ${num(c)} tablo.`);
        if (c && b[q] !== 0x40) {
          const ty = valtype();
          const L = limits();
          more += t(` Table 0 holds ${ty}, at least ${pl(L.min, 'entry', 'entries')}${L.max === undefined ? '' : `, at most ${num(L.max)}`}.`, ` Tablo 0 ${ty} tutuyor; en az ${num(L.min)}${L.max === undefined ? '' : `, en çok ${num(L.max)}`} girdi.`);
        }
      } else if (id === 5) {
        const c = leb();
        more = t(` ${pl(c, 'memory', 'memories')}.`, ` ${num(c)} bellek.`);
        if (c) {
          const L = limits();
          after.push([L.o, L.n, memSay(L, 'memory 0', 'Bellek 0’ın')]);
        }
      } else if (id === 6) {
        const c = leb();
        more = t(` ${pl(c, 'global', 'globals')}; a global is a value type, a mutability byte and a constant initializer ending in 0B.`, ` ${num(c)} global. Her global bir değer türü, bir değiştirilebilirlik byte’ı ve 0B ile biten sabit bir ilk değerden oluşur.`);
      } else if (id === 7) {
        const c = leb();
        let k = 0;
        for (; k < c && q < z; k++) {
          const o = q;
          const nm = str();
          const kd = u8();
          const x = leb();
          if (kd === 0 && (!target || (target.x < imported && x >= imported))) target = { name: nm, x, o, n: q - o };
        }
        if (k < c) throw STOP;
        more = t(` ${pl(c, 'export', 'exports')}; an export is a name, a kind byte and an index.`, ` ${num(c)} dışa aktarım. Her dışa aktarım bir ad, bir tür byte’ı ve bir indeksten oluşur.`) + (target ? '' : t(' None is a function.', ' Hiçbiri fonksiyon değil.'));
        if (target) {
          const { name, x, o, n } = target;
          after.push([o, n, t(`Follow export “${name}”: kind 0, a function, index ${num(x)}. `, `“${name}” dışa aktarımını izle: tür 0, fonksiyon, indeks ${num(x)}. `) + (x >= imported
            ? t(`Imported functions come first in the index space, so ${num(x)} − ${num(imported)} imported = body ${num(x - imported)} of the code section.`, `İndeks uzayında içe aktarılan fonksiyonlar önce gelir; bu yüzden ${num(x)} − ${num(imported)} içe aktarılan = code bölümündeki ${num(x - imported)} numaralı gövde.`) + oob(x)
            : t(`That is below ${num(imported)}, the number of imported functions, so it names an import, which has no body in this file.`, `Bu, içe aktarılan fonksiyon sayısı olan ${num(imported)} değerinden küçük; yani bir içe aktarımı gösteriyor ve bu dosyada gövdesi yok.`))]);
        }
      } else if (id === 8) {
        const x = leb();
        more = t(` Function ${num(x)} runs once the module is instantiated`, ` ${num(x)} numaralı fonksiyon modül örneklenince çalışır`) + (x >= imported
          ? t(`: ${num(x)} − ${num(imported)} imported = body ${num(x - imported)}.`, `: ${num(x)} − ${num(imported)} içe aktarılan = ${num(x - imported)} numaralı gövde.`) + oob(x)
          : t(': an imported function.', ': içe aktarılan bir fonksiyon.'));
      } else if (id === 9) {
        const c = leb();
        more = t(` ${pl(c, 'element segment', 'element segments')}; an element segment is a list of references, most often to functions, usually for filling a table.`, ` ${num(c)} öğe segmenti. Her öğe segmenti, çoğunlukla fonksiyonlara ait ve genellikle bir tabloyu dolduran bir referans listesidir.`);
      } else if (id === 12) {
        dc = leb();
        more = t(` It announces ${pl(dc, 'data segment', 'data segments')} before the code, so memory.init and data.drop in the bodies can be checked in one pass.`, ` Koddan önce ${num(dc)} veri segmenti bildiriyor; böylece gövdelerdeki memory.init ve data.drop tek geçişte denetlenebilir.`);
      } else if (id === 13) {
        const c = leb();
        more = t(` ${pl(c, 'exception tag', 'exception tags')}.`, ` ${num(c)} istisna etiketi.`);
      } else if (id === 10) {
        code = true;
        const c = leb();
        const f = Math.max(fns, 0);
        more = t(` ${pl(c, 'function body', 'function bodies')}; a body is a size, local declarations and instructions ending in 0B (end).`, ` ${num(c)} fonksiyon gövdesi. Her gövde bir boyut, yerel değişken bildirimleri ve 0B (end) ile biten komutlardan oluşur.`)
          + (c !== f ? t(` The function section declared ${num(f)}, and the two counts must match, so the module is invalid.`, ` function bölümü ${num(f)} bildirmişti; iki sayı eşit olmalı, modül geçersiz.`) : '');
        if (c) {
          const k = target && target.x >= imported && target.x - imported < c ? target.x - imported : 0;
          for (let j = 0; j < k; j++) {
            const n = leb();
            if (q + n > z) throw STOP;
            q += n;
          }
          const bo = q;
          const bn = leb();
          const be = q + bn;
          if (be > z) throw STOP;
          z = be;
          const decls = leb();
          const ls: string[] = [];
          for (let j = 0; j < decls; j++) {
            const r = leb();
            const ty = valtype();
            if (j < 4) ls.push(`${num(r)} × ${ty}`);
          }
          const io = q;
          const why = target && k === target.x - imported ? t(`, the body export “${target.name}” runs`, `; “${target.name}” dışa aktarımının çalıştırdığı gövde bu`) : '';
          const endOk = b[be - 1] === 0x0b;
          if (!endOk) clean = false;
          after.push([bo, be - bo, (k
            ? t(`Skip ${pl(k, 'body', 'bodies')} by ${k === 1 ? 'its size' : 'their sizes'} to reach body ${num(k)} at ${hx(bo)}`, `${num(k)} gövdeyi ${k === 1 ? 'boyutuna' : 'boyutlarına'} bakarak geç ve ${hx(bo)} konumundaki ${num(k)} numaralı gövdeye var`)
            : t(`Body 0 starts at ${hx(bo)}`, `0 numaralı gövde ${hx(bo)} konumunda başlıyor`)) + why + t(
            `. Its size, ${num(bn)}, ends it at ${hx(be)}; ${decls ? `it declares ${pl(decls, 'local group', 'local groups')}: ${ls.join(', ')}${decls > 4 ? ', …' : ''}` : 'it declares no locals beyond the parameters'}. `,
            `. Boyutu ${num(bn)}; gövde ${hx(be)} konumunda biter. ${decls ? `${num(decls)} yerel değişken grubu bildiriyor: ${ls.join(', ')}${decls > 4 ? ', …' : ''}` : 'Parametreler dışında yerel değişken bildirmiyor'}. `,
          ) + (endOk
            ? t(`Its last byte, at ${hx(be - 1)}, is 0B (end).`, `Gövdenin ${hx(be - 1)} konumundaki son byte’ı 0B (end).`)
            : t(`Its last byte, ${hx(b[be - 1]!)} at ${hx(be - 1)}, is not 0B (end), which every body must end with, so the body is malformed.`, `Gövdenin ${hx(be - 1)} konumundaki son byte’ı ${hx(b[be - 1]!)}; her gövdenin bitmesi gereken 0B (end) değil, gövde bozuk.`))]);
          if (io < be) {
            const op = u8();
            const PRE: Record<number, (x: number) => string | undefined> = { 0xfb: (x) => FB[x]?.[0], 0xfc: (x) => FC[x]?.[0], 0xfd: (x) => FD[x]?.[0], 0xfe: (x) => FE[x] };
            let mn: string | undefined = ONE[op]?.[0];
            if (PRE[op]) {
              try {
                mn = PRE[op](leb());
              } catch {
                q = io + 1;
              }
            }
            after.push([io, q - io, mn
              ? t(`The first instruction, at ${hx(io)}, is ${hex(io, q - io)}: ${mn}.`, `${hx(io)} konumundaki ilk komut ${hex(io, q - io)}: ${mn}.`)
              : t(`The first instruction, at ${hx(io)}, starts with ${hex(io, q - io)}, an opcode this page’s table does not name.`, `${hx(io)} konumundaki ilk komut ${hex(io, q - io)} ile başlıyor; bu sayfanın tablosunun adlandırmadığı bir işlem kodu.`)]);
          }
        }
      } else if (id === 11) {
        const c = leb();
        more = t(` ${pl(c, 'data segment', 'data segments')}`, ` ${num(c)} veri segmenti`);
        if (c) {
          const m = leb();
          more += [t(': segment 0 is active, copied into memory 0 at instantiation', '; segment 0 aktif, örnekleme anında bellek 0’a kopyalanır'), t(': segment 0 is passive, copied only when the code asks for it, by memory.init or, into a GC array, by array.new_data or array.init_data', '; segment 0 pasif, yalnızca kod istediğinde kopyalanır: memory.init ile belleğe ya da array.new_data veya array.init_data ile bir GC dizisine'), t(': segment 0 is active with an explicit memory index', '; segment 0 aktif ve bellek indeksini kendisi belirtir')][m] ?? t(`: segment 0 has mode ${num(m)}, which the spec does not define`, `; segment 0’ın modu ${num(m)}, belirtim bunu tanımlamıyor`);
        }
        more += '.' + (dc >= 0 && dc !== c ? t(` The datacount section said ${num(dc)}, and the two must match, so the module is invalid.`, ` datacount bölümü ${num(dc)} demişti; ikisi eşit olmalı, modül geçersiz.`) : '');
      } else {
        const nm = str();
        named = true;
        more = t(` Custom section “${nm}”`, ` “${nm}” özel bölümü`);
        if (nm === 'name') {
          const ids: string[] = [];
          for (let k = 0; k < NAME_SUB.length && q < z; k++) {
            const x = u8();
            const n = leb();
            if (q + n > z) break;
            q += n;
            ids.push(`${x} (${NAME_SUB[x] ?? '?'})`);
          }
          more += t(`: debug names, in subsections ${ids.join(', ') || 'none'}.`, `: hata ayıklama adları; alt bölümler: ${ids.join(', ') || 'yok'}.`);
        } else if (nm === 'linking') {
          const v = leb();
          more += t(`, version ${num(v)}: symbol and segment data for a linker (WebAssembly tool conventions). The file is a relocatable object, meant to be linked, not run as is.`, `, sürüm ${num(v)}: bağlayıcı için sembol ve segment bilgisi (WebAssembly araç kuralları). Dosya yer değiştirilebilir bir nesne; olduğu gibi çalıştırılmak için değil, bağlanmak için.`);
        } else if (nm.startsWith('reloc.')) {
          const ts = leb();
          const c = leb();
          const tg = secs[ts];
          more += t(`: ${num(c)} places in section ${num(ts)} (${tg ? sname(tg.id) : 'missing'}) that the linker patches.`, `: bağlayıcının düzelttiği, ${num(ts)} numaralı bölümde (${tg ? sname(tg.id) : 'yok'}) ${num(c)} yer.`);
        } else more += t(': its contents are defined by the tool that wrote it.', ': içeriğini onu yazan araç tanımlar.');
        if (firstCustom) more += t(' Custom sections may appear anywhere, and errors inside one must not make the module invalid.', ' Özel bölümler her yerde bulunabilir; içlerindeki hatalar modülü geçersiz kılmamalı.');
        firstCustom = false;
      }
    } catch (x) {
      if (x === HALT) more += t(` The limits flags at ${hx(halt.o)} are ${hx(halt.f)}: bits ${hx(halt.f & ~7)} are outside the three this page decodes, so the walk stops here.`, ` ${hx(halt.o)} konumundaki sınır bayrakları ${hx(halt.f)}: ${hx(halt.f & ~7)} bitleri bu sayfanın çözdüğü üç bayrağın dışında; okuma burada duruyor.`);
      else if (!(x instanceof Stop)) throw x;
      else if (named) {
        more += t(`: its contents cannot be read past ${hx(q)}. Errors inside a custom section do not make the module invalid, so a decoder skips it by its size.`, `: içeriği ${hx(q)} konumundan öteye okunamıyor. Özel bölümdeki hatalar modülü geçersiz kılmaz; çözücü bölümü boyutuna bakarak geçer.`);
        firstCustom = false;
      } else more += t(` Reading its entries fails at ${hx(q)}: the section is malformed, and a decoder rejects the module there.`, ` Kayıtları ${hx(q)} konumunda okunamıyor: bölüm bozuk; çözücü modülü orada reddeder.`);
      if (!named) clean = false;
    }
    B.step(p, e - p, sz + span + more);
    for (const [o, n, say] of after) B.step(o, n, say);
    if (!clean) break;
  }
  if (cutSize && clean) B.step(p, len - p, t(
    `A section starts at ${hx(p)} with id ${b[p]}, but its LEB128 size ${len - p - 1 >= 5 ? 'is not a valid u32 (longer than 5 bytes, or 2³² or more)' : 'runs to the end of the file'}: ${len - p - 1 >= 5 ? 'the module is malformed' : 'the module is cut'} here.`,
    `${hx(p)} konumunda ${b[p]} kimlikli bir bölüm başlıyor, ama LEB128 boyutu ${len - p - 1 >= 5 ? 'geçerli bir u32 değil (5 byte’tan uzun ya da 2³² veya üstü)' : 'dosya sonuna kadar sürüyor'}: modül burada ${len - p - 1 >= 5 ? 'bozuk' : 'yarıda kesilmiş'}.`,
  ));
  else if (clean && p < len) B.step(p, len - p, t(`${num(MAX_SECTIONS)} sections are walked; the rest, from ${hx(p)}, are not.`, `${num(MAX_SECTIONS)} bölüm gezildi; ${hx(p)} konumundan sonrakiler gezilmedi.`));
  else if (clean && fns > 0 && !code && fsec) B.step(fsec.p, fsec.s + fsec.n - fsec.p, t(
    `Back to the function section at ${hx(fsec.p)}: it declared ${pl(fns, 'function', 'functions')}, but no code section followed, so their bodies are missing and a decoder rejects the module.`,
    `${hx(fsec.p)} konumundaki function bölümüne dön: ${num(fns)} fonksiyon bildirmişti, ama ardından code bölümü gelmedi; gövdeler eksik, çözücü modülü reddeder.`,
  ));
}
