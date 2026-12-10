import { by, hx, reader } from '../core/bytes';
import type { Int, Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { seq } from '../core/model';
import type { Builder } from '../core/model';

const TAG: Record<number, string> = { 1: 'Utf8', 3: 'Integer', 4: 'Float', 5: 'Long', 6: 'Double', 7: 'Class', 8: 'String', 9: 'Fieldref', 10: 'Methodref', 11: 'InterfaceMethodref', 12: 'NameAndType', 15: 'MethodHandle', 16: 'MethodType', 17: 'Dynamic', 18: 'InvokeDynamic', 19: 'Module', 20: 'Package' };
/** Bytes after the tag byte. */
const BODY: Record<number, number> = { 3: 4, 4: 4, 5: 8, 6: 8, 7: 2, 8: 2, 9: 4, 10: 4, 11: 4, 12: 4, 15: 3, 16: 2, 17: 4, 18: 4, 19: 2, 20: 2 };
const tagDesc = (t: T): Record<number, string> => ({
  1: t('Modified UTF-8 string: names, descriptors and literals.', 'Değiştirilmiş UTF-8 string: adlar, tanımlayıcılar ve sabit metinler.'),
  3: t('32-bit int constant.', '32-bit int sabiti.'),
  4: t('32-bit IEEE 754 float constant.', '32-bit IEEE 754 float sabiti.'),
  5: t('64-bit long constant; takes two pool slots.', '64-bit long sabiti; havuzda iki yer kaplar.'),
  6: t('64-bit double constant; takes two pool slots.', '64-bit double sabiti; havuzda iki yer kaplar.'),
  7: t('A class or interface, named by a Utf8 entry.', 'Bir sınıf ya da arayüz; adı bir Utf8 kaydındadır.'),
  8: t('A java.lang.String literal.', 'Bir java.lang.String sabiti.'),
  9: t('Reference to a field: owning class and name/type.', 'Bir alana referans: sahip sınıf ve ad/tür.'),
  10: t('Reference to a class method.', 'Bir sınıf metoduna referans.'),
  11: t('Reference to an interface method.', 'Bir arayüz metoduna referans.'),
  12: t('Name and descriptor pair without an owner.', 'Sahibi belirtilmemiş ad ve tanımlayıcı çifti.'),
  15: t('Method handle: reference kind and target member.', 'Metot tutamacı (handle): referans türü ve hedef üye.'),
  16: t('Method type, a method descriptor.', 'Metot türü; bir metot tanımlayıcısı.'),
  17: t('Dynamically computed constant (condy).', 'Dinamik olarak hesaplanan sabit (condy).'),
  18: t('Call site for invokedynamic: bootstrap method index and name/type.', 'invokedynamic çağrı noktası: bootstrap metot indeksi ve ad/tür.'),
  19: t('A module name.', 'Bir modül adı.'),
  20: t('A package name.', 'Bir paket adı.'),
});
const CLASS_FLAGS: [number, string][] = [[1, 'public'], [0x10, 'final'], [0x20, 'super'], [0x200, 'interface'], [0x400, 'abstract'], [0x1000, 'synthetic'], [0x2000, 'annotation'], [0x4000, 'enum'], [0x8000, 'module']];
const FIELD_FLAGS: [number, string][] = [[1, 'public'], [2, 'private'], [4, 'protected'], [8, 'static'], [0x10, 'final'], [0x40, 'volatile'], [0x80, 'transient'], [0x1000, 'synthetic'], [0x4000, 'enum']];
const METHOD_FLAGS: [number, string][] = [[1, 'public'], [2, 'private'], [4, 'protected'], [8, 'static'], [0x10, 'final'], [0x20, 'synchronized'], [0x40, 'bridge'], [0x80, 'varargs'], [0x100, 'native'], [0x400, 'abstract'], [0x800, 'strict'], [0x1000, 'synthetic']];
const flags = (table: [number, string][]) => (x: Int) => {
  const f = Number(x);
  return hx(f) + ' · ' + (table.filter(([bit]) => f & bit).map(([, n]) => n).join(' ') || '—');
};
const REF_KIND = ['', 'getField', 'getStatic', 'putField', 'putStatic', 'invokeVirtual', 'invokeStatic', 'invokeSpecial', 'newInvokeSpecial', 'invokeInterface'];
const UTF8 = new TextDecoder();
const javaVersion = (major: number) => (major >= 49 ? 'Java ' + (major - 44) : ({ 45: 'JDK 1.1', 46: 'J2SE 1.2', 47: 'J2SE 1.3', 48: 'J2SE 1.4' } as Record<number, string>)[major] ?? '?');

const MAX_CONSTANTS = 65_535;
const MAX_MEMBERS = 65_535;
const MAX_ATTRIBUTES = 65_535;
const MAX_TABLE_ROWS = 65_535;
const MAX_DEPTH = 3;
/** Attributes listed over the whole class; past this the viewer would drop fields anyway. */
const MAX_LISTED = 50_000;

export function javaClass(b: Uint8Array, B: Builder) {
  const { t } = B;
  const TD = tagDesc(t);
  const r = reader(b, false);
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);

  B.group(t('Class file header', 'Sınıf dosyası başlığı'));
  B.add(0, 4, 'sig', t('Magic', 'İmza'), 'CA FE BA BE', t('0xCAFEBABE identifies a Java class file.', '0xCAFEBABE bir Java sınıf dosyasını tanımlar.'));
  const h = seq(r, B, 4, [
    ['minor', 2, 'hdr', 'minor_version', (x) => String(x) + (x === 0xffff ? t(' · preview features', ' · önizleme özellikleri') : '')],
    ['major', 2, 'hdr', 'major_version', (x) => x + ' · ' + javaVersion(Number(x)), t('Lowest JVM release that can load the class.', 'Sınıfı yükleyebilen en eski JVM sürümü.')],
    ['n', 2, 'len', 'constant_pool_count', (x) => x + t(' (entries 1 to count−1)', ' (kayıtlar 1’den count−1’e)'), t('Pool size plus one; index 0 is never used.', 'Havuz boyutunun bir fazlası; 0. indeks hiç kullanılmaz.')],
  ]);
  if (h.n === undefined) return;

  // pass 1: where each pool entry lives, so references can be resolved in any direction
  const n = Math.min(Number(h.n), MAX_CONSTANTS);
  const cpo = new Int32Array(n).fill(-1);
  let p = 10;
  let complete = true;
  for (let i = 1; i < n; i++) {
    if (p >= b.length) {
      complete = false;
      break;
    }
    const tag = b[p]!;
    const size = tag === 1 ? (p + 3 <= b.length ? 2 + r.u16(p + 1) : -1) : (BODY[tag] ?? -1);
    if (size < 0 || p + 1 + size > b.length) {
      complete = false;
      break;
    }
    cpo[i] = p;
    p += 1 + size;
    if (tag === 5 || tag === 6) i++;
  }
  const cpEnd = p;
  const tagAt = (i: number) => (i > 0 && i < n && cpo[i]! >= 0 ? b[cpo[i]!]! : 0);
  // decoded once per entry: attribute tables look the same names up again and again
  // shortcut: Modified UTF-8 is decoded as plain UTF-8 and cut at 200 bytes, upgrade if names with NUL or astral characters matter
  const texts: (string | undefined)[] = [];
  const utf = (i: number) => (tagAt(i) === 1 ? (texts[i] ??= UTF8.decode(b.subarray(cpo[i]! + 3, cpo[i]! + 3 + Math.min(r.u16(cpo[i]! + 1), 200)))) : '?');
  const u2 = (i: number, k: number) => r.u16(cpo[i]! + 1 + k);
  const cls = (i: number) => (tagAt(i) === 7 || tagAt(i) === 19 || tagAt(i) === 20 ? utf(u2(i, 0)) : '?');
  const nat = (i: number) => (tagAt(i) === 12 ? utf(u2(i, 0)) + ':' + utf(u2(i, 2)) : '?');
  const show = (i: number): string => {
    const tg = tagAt(i);
    if (tg === 1) return utf(i);
    if (tg === 7 || tg === 19 || tg === 20) return cls(i);
    if (tg === 8 || tg === 16) return utf(u2(i, 0));
    if (tg >= 9 && tg <= 11) return cls(u2(i, 0)) + '.' + nat(u2(i, 2));
    if (tg === 12) return nat(i);
    if (tg === 17 || tg === 18) return 'bootstrap #' + u2(i, 0) + ' · ' + nat(u2(i, 2));
    if (tg === 15) return (REF_KIND[b[cpo[i]! + 1]!] || '?') + ' · ' + show2(r.u16(cpo[i]! + 2));
    if (tg === 3) return String(dv.getInt32(cpo[i]! + 1));
    if (tg === 4) return String(dv.getFloat32(cpo[i]! + 1));
    if (tg === 5) return dv.getBigInt64(cpo[i]! + 1) + 'L';
    if (tg === 6) return String(dv.getFloat64(cpo[i]! + 1));
    return '?';
  };
  // one level only: a method handle points at a member ref, never at another handle
  const show2 = (i: number) => (tagAt(i) === 15 ? '?' : show(i));
  const ref = (x: Int) => '#' + x + ' → ' + show(Number(x));

  B.group(t('Constant pool', 'Sabit havuzu'));
  for (let i = 1; i < n; i++) {
    const o = cpo[i]!;
    if (o < 0) continue;
    const tag = b[o]!;
    B.add(o, 1, 'hdr', `#${i} ` + t('tag', 'etiketi'), tag + ' · CONSTANT_' + TAG[tag], TD[tag]);
    const d = o + 1;
    if (tag === 1) {
      const L = r.u16(d);
      B.add(d, 2, 'len', 'length', by(L));
      B.add(d + 2, L, 'str', 'bytes', utf(i), TD[1]);
    } else if (tag === 7 || tag === 8 || tag === 16 || tag === 19 || tag === 20) B.add(d, 2, 'hdr', tag === 16 ? 'descriptor_index' : tag === 8 ? 'string_index' : 'name_index', ref(r.u16(d)));
    else if (tag === 3 || tag === 4) B.add(d, 4, 'dat', 'bytes', show(i));
    else if (tag === 5 || tag === 6) {
      B.add(d, 4, 'dat', 'high_bytes', hx(r.u32(d)), t('Upper 32 bits of the value, big-endian.', 'Değerin üst 32 biti, big-endian.'));
      B.add(d + 4, 4, 'dat', 'low_bytes', hx(r.u32(d + 4)) + ' → ' + show(i), t('Lower 32 bits; with high_bytes they form the constant.', 'Alt 32 bit; high_bytes ile birlikte sabiti oluşturur.'));
    } else if (tag >= 9 && tag <= 11) {
      B.add(d, 2, 'hdr', 'class_index', ref(r.u16(d)));
      B.add(d + 2, 2, 'hdr', 'name_and_type_index', ref(r.u16(d + 2)));
    } else if (tag === 12) {
      B.add(d, 2, 'hdr', 'name_index', ref(r.u16(d)));
      B.add(d + 2, 2, 'hdr', 'descriptor_index', ref(r.u16(d + 2)));
    } else if (tag === 15) {
      B.add(d, 1, 'hdr', 'reference_kind', b[d]! + ' · ' + (REF_KIND[b[d]!] || '?'), t('1–4 field get/put, 5–9 method invocation kinds.', '1–4 alan okuma/yazma, 5–9 metot çağırma türleri.'));
      B.add(d + 1, 2, 'hdr', 'reference_index', ref(r.u16(d + 1)));
    } else if (tag === 17 || tag === 18) {
      B.add(d, 2, 'hdr', 'bootstrap_method_attr_index', r.u16(d), t('Index into the BootstrapMethods attribute.', 'BootstrapMethods özniteliğindeki indeks.'));
      B.add(d + 2, 2, 'hdr', 'name_and_type_index', ref(r.u16(d + 2)));
    }
  }
  // shortcut: an unknown tag or a cut pool hides where the rest of the class starts, so parsing stops; upgrade only if new tags appear
  if (!complete) return;

  let listed = 0;
  /** Attribute table at p, bounded by `lim`; returns the offset after it. */
  const attributes = (p: number, lim: number, depth: number): number => {
    const R: Reader = { ...r, len: lim };
    const c = seq(R, B, p, [['n', 2, 'len', 'attributes_count']]);
    p = c._end;
    const count = Number(c.n ?? 0);
    for (let i = 0; i < count && i < MAX_ATTRIBUTES; i++) {
      if (p + 6 > lim) break;
      // shortcut: past MAX_LISTED attributes each table is one field, upgrade if the viewer keeps more than MAX_FIELDS
      if (listed >= MAX_LISTED) {
        // only walk the lengths, so the members after this table still line up
        const o = p;
        const first = i;
        for (; i < count && p + 6 <= lim; i++) p += 6 + r.u32(p + 2);
        B.add(o, Math.min(p, lim) - o, 'dat', t('More attributes (not listed)', 'Diğer öznitelikler (listelenmedi)'), i - first + t(' attributes', ' öznitelik'),t('Attributes past the listing limit, shown as one block.', 'Listeleme sınırını aşan öznitelikler; tek blok olarak gösterilir.'));
        break;
      }
      listed++;
      const nm = utf(r.u16(p));
      const len = r.u32(p + 2);
      B.add(p, 2, 'str', 'attribute_name_index', ref(r.u16(p)));
      B.add(p + 2, 4, 'len', 'attribute_length', by(len));
      const d = p + 6;
      const z = Math.min(d + len, lim);
      const A: Reader = { ...r, len: z };
      let q = d;
      // shortcut: bytecode is not disassembled and only Code, ConstantValue, SourceFile, Signature and LineNumberTable are decoded, upgrade per attribute when needed
      if (nm === 'Code' && depth < MAX_DEPTH) {
        const v = seq(A, B, d, [
          ['ms', 2, 'hdr', 'max_stack', undefined, t('Deepest operand stack the code needs.', 'Kodun ihtiyaç duyduğu en derin operand yığını.')],
          ['ml', 2, 'hdr', 'max_locals', undefined, t('Local variable slots, parameters included.', 'Parametreler dahil yerel değişken yuvaları.')],
          ['cl', 4, 'len', 'code_length', by],
        ]);
        q = v._end;
        if (v.cl !== undefined && q + Number(v.cl) <= z) {
          B.add(q, Number(v.cl), 'dat', 'code', by(Number(v.cl)), t('JVM bytecode instructions.', 'JVM bayt kodu komutları.'));
          q += Number(v.cl);
          const e = seq(A, B, q, [['n', 2, 'len', 'exception_table_length']]);
          q = e._end;
          for (let k = 0; k < Number(e.n ?? 0) && k < MAX_TABLE_ROWS && q + 8 <= z; k++)
            q = seq(A, B, q, [
              ['s', 2, 'len', 'start_pc'],
              ['e', 2, 'len', 'end_pc'],
              ['h', 2, 'len', 'handler_pc'],
              ['c', 2, 'hdr', 'catch_type', (x) => (x ? ref(x) : t('0 · any (finally)', '0 · tümü (finally)'))],
            ])._end;
          if (q + 2 <= z) q = attributes(q, z, depth + 1);
        }
      } else if ((nm === 'SourceFile' || nm === 'ConstantValue' || nm === 'Signature') && len === 2 && d + 2 <= z) {
        B.add(d, 2, 'hdr', nm === 'SourceFile' ? 'sourcefile_index' : nm === 'Signature' ? 'signature_index' : 'constantvalue_index', ref(r.u16(d)));
        q = d + 2;
      } else if (nm === 'LineNumberTable' && d + 2 <= z) {
        const rows = r.u16(d);
        B.add(d, 2, 'len', 'line_number_table_length', rows);
        q = d + 2;
        for (let k = 0; k < rows && k < MAX_TABLE_ROWS && q + 4 <= z; k++, q += 4) B.add(q, 4, 'hdr', 'start_pc → line_number', r.u16(q) + ' → ' + r.u16(q + 2));
      }
      if (q < z) B.add(q, z - q, 'dat', 'info', by(z - q), nm + t(' attribute contents.', ' özniteliğinin içeriği.'));
      p = d + len;
    }
    return p;
  };

  B.group(t('Class', 'Sınıf'));
  const c = seq(r, B, cpEnd, [
    ['af', 2, 'hdr', 'access_flags', flags(CLASS_FLAGS)],
    ['tc', 2, 'hdr', 'this_class', ref, t('This class, as a Class pool entry.', 'Bu sınıf; havuzdaki bir Class kaydı.')],
    ['sc', 2, 'hdr', 'super_class', (x) => (x ? ref(x) : t('0 · none (only java.lang.Object and module-info have none)', '0 · yok (yalnızca java.lang.Object ve module-info’da olmaz)')), t('Direct superclass.', 'Doğrudan üst sınıf.')],
    ['ic', 2, 'len', 'interfaces_count'],
  ]);
  p = c._end;
  for (let i = 0; i < Number(c.ic ?? 0) && i < MAX_MEMBERS && p + 2 <= b.length; i++, p += 2) B.add(p, 2, 'hdr', t(`Interface #${i}`, `Arayüz #${i}`), ref(r.u16(p)));

  for (const [label, tl, all, table] of [
    ['fields_count', t('Field', 'Alan'), t('Fields', 'Alanlar'), FIELD_FLAGS],
    ['methods_count', t('Method', 'Metot'), t('Methods', 'Metotlar'), METHOD_FLAGS],
  ] as const) {
    if (p + 2 > b.length) return;
    B.group(all);
    const count = r.u16(p);
    B.add(p, 2, 'len', label, count);
    p += 2;
    for (let i = 0; i < count && i < MAX_MEMBERS && p + 8 <= b.length; i++) {
      B.group(`${tl} · ${utf(r.u16(p + 2))} ${utf(r.u16(p + 4))}`);
      const v = seq(r, B, p, [
        ['af', 2, 'hdr', 'access_flags', flags(table)],
        ['ni', 2, 'str', 'name_index', ref],
        ['di', 2, 'str', 'descriptor_index', ref, t('Type descriptor, e.g. I for int, (Ljava/lang/String;)V for a method.', 'Tür tanımlayıcısı; ör. int için I, bir metot için (Ljava/lang/String;)V.')],
      ]);
      p = attributes(v._end, b.length, 0);
    }
  }
  if (p + 2 > b.length) return;
  B.group(t('Class attributes', 'Sınıf öznitelikleri'));
  attributes(p, b.length, 0);
}
