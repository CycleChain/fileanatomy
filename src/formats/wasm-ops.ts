// WebAssembly instruction decoder, written from the WebAssembly core specification (binary format, §5.4):
// MVP, sign extension, saturating truncation and bulk memory (0xFC), reference types, typed references,
// tail calls, GC (0xFB), SIMD and relaxed SIMD (0xFD), threads atomics (0xFE), multi-value block types, exception handling
// (legacy try/catch/delegate and try_table/throw_ref), memory64 and multi-memory memargs. Relocatable objects get the
// symbol names of their relocations (tool-conventions Linking.md). Proposals not yet at phase 4 are not decoded.
import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

export const VAL: Record<number, string> = { 0x7f: 'i32', 0x7e: 'i64', 0x7d: 'f32', 0x7c: 'f64', 0x7b: 'v128' };
/** Abstract heap types; as a value type each byte alone is the shorthand `<name>ref` (0x71 none → nullref etc.). */
export const HEAP: Record<number, string> = { 0x74: 'noexn', 0x73: 'nofunc', 0x72: 'noextern', 0x71: 'none', 0x70: 'func', 0x6f: 'extern', 0x6e: 'any', 0x6d: 'eq', 0x6c: 'i31', 0x6b: 'struct', 0x6a: 'array', 0x69: 'exn' };
export const SHORT: Record<number, string> = { 0x74: 'nullexnref', 0x73: 'nullfuncref', 0x72: 'nullexternref', 0x71: 'nullref' };

/** Immediate layouts: bt block type, l label, lt label table, f function, ci type+table, ty type, sel value types,
 *  x index, m memarg, mi memory index, i32/i64/f32/f64 constants, ht heap type, tt try_table (block type + catch clauses). */
type Imm = '' | 'bt' | 'l' | 'lt' | 'f' | 'ci' | 'ty' | 'sel' | 'x' | 'm' | 'mi' | 'i32' | 'i64' | 'f32' | 'f64' | 'ht' | 'tt';
/** Labels and value types written into one instruction's text; the rest is counted, so one br_table cannot flood the view. */
const MAX_LIST = 64;
const list = (xs: string[], n: number) => xs.join(' ') + (n > xs.length ? ` … +${n - xs.length}` : '');

/** A float constant as text: keeps the sign of zero and the NaN payload, which String() drops. */
export function floatText(dv: DataView, at: number, size: 4 | 8, le: boolean): string {
  const x = size === 4 ? dv.getFloat32(at, le) : dv.getFloat64(at, le);
  if (Object.is(x, -0)) return '-0';
  if (!Number.isNaN(x)) return String(x);
  const bits = size === 4 ? BigInt(dv.getUint32(at, le)) : dv.getBigUint64(at, le);
  const top = BigInt(size * 8 - 1);
  const payload = bits & ((1n << (size === 4 ? 23n : 52n)) - 1n);
  return (bits >> top ? '-' : '') + 'nan:0x' + payload.toString(16);
}

/** Names in a compact form: a token starting with "." keeps the prefix of the previous name; "-" is an unassigned code. */
const expand = (s: string) => {
  let pre = '';
  return s
    .trim()
    .split(/\s+/)
    .map((x) => {
      if (x === '-') return '';
      if (x.startsWith('.')) return pre + x;
      pre = x.slice(0, x.indexOf('.'));
      return x;
    });
};

export const ONE: [string, Imm][] = [];
const set = (at: number, names: string, imm: Imm = '') => expand(names).forEach((n, i) => n && (ONE[at + i] = [n, imm]));
set(0x00, 'unreachable nop');
set(0x02, 'block loop if', 'bt');
set(0x05, 'else');
set(0x06, 'try', 'bt');
set(0x07, 'catch throw', 'x');
// rethrow and delegate name a label, but it is a handler, not a jump target, so the depth is shown as a number
set(0x09, 'rethrow', 'x');
set(0x0a, 'throw_ref');
set(0x0b, 'end');
set(0x0c, 'br br_if', 'l');
set(0x0e, 'br_table', 'lt');
set(0x0f, 'return');
set(0x10, 'call', 'f');
set(0x11, 'call_indirect', 'ci');
set(0x12, 'return_call', 'f');
set(0x13, 'return_call_indirect', 'ci');
set(0x14, 'call_ref return_call_ref', 'ty');
set(0x18, 'delegate', 'x');
set(0x19, 'catch_all');
set(0x1a, 'drop select');
set(0x1c, 'select', 'sel');
set(0x1f, 'try_table', 'tt');
set(0x20, 'local.get .set .tee global.get .set table.get .set', 'x');
set(0x28, 'i32.load i64.load f32.load f64.load i32.load8_s .load8_u .load16_s .load16_u i64.load8_s .load8_u .load16_s .load16_u .load32_s .load32_u', 'm');
set(0x36, 'i32.store i64.store f32.store f64.store i32.store8 .store16 i64.store8 .store16 .store32', 'm');
set(0x3f, 'memory.size .grow', 'mi');
set(0x41, 'i32.const', 'i32');
set(0x42, 'i64.const', 'i64');
set(0x43, 'f32.const', 'f32');
set(0x44, 'f64.const', 'f64');
const CMP_I = '.eqz .eq .ne .lt_s .lt_u .gt_s .gt_u .le_s .le_u .ge_s .ge_u';
const CMP_F = '.eq .ne .lt .gt .le .ge';
const ARI_I = '.clz .ctz .popcnt .add .sub .mul .div_s .div_u .rem_s .rem_u .and .or .xor .shl .shr_s .shr_u .rotl .rotr';
const ARI_F = '.abs .neg .ceil .floor .trunc .nearest .sqrt .add .sub .mul .div .min .max .copysign';
const typed = (ty: string, ops: string) => ops.replace(/(^|\s)\./, `$1${ty}.`);
set(0x45, typed('i32', CMP_I));
set(0x50, typed('i64', CMP_I));
set(0x5b, typed('f32', CMP_F));
set(0x61, typed('f64', CMP_F));
set(0x67, typed('i32', ARI_I));
set(0x79, typed('i64', ARI_I));
set(0x8b, typed('f32', ARI_F));
set(0x99, typed('f64', ARI_F));
set(
  0xa7,
  `i32.wrap_i64 .trunc_f32_s .trunc_f32_u .trunc_f64_s .trunc_f64_u i64.extend_i32_s .extend_i32_u .trunc_f32_s .trunc_f32_u .trunc_f64_s .trunc_f64_u
   f32.convert_i32_s .convert_i32_u .convert_i64_s .convert_i64_u .demote_f64 f64.convert_i32_s .convert_i32_u .convert_i64_s .convert_i64_u .promote_f32
   i32.reinterpret_f32 i64.reinterpret_f64 f32.reinterpret_i32 f64.reinterpret_i64 i32.extend8_s .extend16_s i64.extend8_s .extend16_s .extend32_s`,
);
set(0xd0, 'ref.null', 'ht');
set(0xd1, 'ref.is_null');
set(0xd2, 'ref.func', 'f');
set(0xd3, 'ref.eq ref.as_non_null');
set(0xd5, 'br_on_null br_on_non_null', 'l');

/** 0xFC prefix: name and how many u32 indexes follow. */
export const FC: [string, number][] = [
  ...expand('i32.trunc_sat_f32_s .trunc_sat_f32_u .trunc_sat_f64_s .trunc_sat_f64_u i64.trunc_sat_f32_s .trunc_sat_f32_u .trunc_sat_f64_s .trunc_sat_f64_u').map((n): [string, number] => [n, 0]),
  ['memory.init', 2],
  ['data.drop', 1],
  ['memory.copy', 2],
  ['memory.fill', 1],
  ['table.init', 2],
  ['elem.drop', 1],
  ['table.copy', 2],
  ['table.grow', 1],
  ['table.size', 1],
  ['table.fill', 1],
];

/** 0xFD prefix (SIMD): m memarg, ml memarg + lane, v 16-byte constant, s 16 shuffle lanes, n lane index. */
type Simd = '' | 'm' | 'ml' | 'v' | 's' | 'n';
export const FD: [string, Simd][] = [];
const simd = (at: number, names: string, imm: Simd = '') => expand(names).forEach((n, i) => n && (FD[at + i] = [n, imm]));
simd(0, 'v128.load .load8x8_s .load8x8_u .load16x4_s .load16x4_u .load32x2_s .load32x2_u .load8_splat .load16_splat .load32_splat .load64_splat .store', 'm');
simd(12, 'v128.const', 'v');
simd(13, 'i8x16.shuffle', 's');
simd(14, 'i8x16.swizzle .splat i16x8.splat i32x4.splat i64x2.splat f32x4.splat f64x2.splat');
simd(21, 'i8x16.extract_lane_s .extract_lane_u .replace_lane i16x8.extract_lane_s .extract_lane_u .replace_lane i32x4.extract_lane .replace_lane i64x2.extract_lane .replace_lane f32x4.extract_lane .replace_lane f64x2.extract_lane .replace_lane', 'n');
const CMP_V = '.eq .ne .lt_s .lt_u .gt_s .gt_u .le_s .le_u .ge_s .ge_u';
simd(35, typed('i8x16', CMP_V));
simd(45, typed('i16x8', CMP_V));
simd(55, typed('i32x4', CMP_V));
simd(65, typed('f32x4', CMP_F));
simd(71, typed('f64x2', CMP_F));
simd(77, 'v128.not .and .andnot .or .xor .bitselect .any_true');
simd(84, 'v128.load8_lane .load16_lane .load32_lane .load64_lane .store8_lane .store16_lane .store32_lane .store64_lane', 'ml');
simd(92, 'v128.load32_zero .load64_zero', 'm');
simd(
  94,
  `f32x4.demote_f64x2_zero f64x2.promote_low_f32x4 i8x16.abs .neg .popcnt .all_true .bitmask .narrow_i16x8_s .narrow_i16x8_u
   f32x4.ceil .floor .trunc .nearest i8x16.shl .shr_s .shr_u .add .add_sat_s .add_sat_u .sub .sub_sat_s .sub_sat_u f64x2.ceil .floor
   i8x16.min_s .min_u .max_s .max_u f64x2.trunc i8x16.avgr_u i16x8.extadd_pairwise_i8x16_s .extadd_pairwise_i8x16_u
   i32x4.extadd_pairwise_i16x8_s .extadd_pairwise_i16x8_u
   i16x8.abs .neg .q15mulr_sat_s .all_true .bitmask .narrow_i32x4_s .narrow_i32x4_u .extend_low_i8x16_s .extend_high_i8x16_s
   .extend_low_i8x16_u .extend_high_i8x16_u .shl .shr_s .shr_u .add .add_sat_s .add_sat_u .sub .sub_sat_s .sub_sat_u f64x2.nearest
   i16x8.mul .min_s .min_u .max_s .max_u - .avgr_u .extmul_low_i8x16_s .extmul_high_i8x16_s .extmul_low_i8x16_u .extmul_high_i8x16_u
   i32x4.abs .neg - .all_true .bitmask - - .extend_low_i16x8_s .extend_high_i16x8_s .extend_low_i16x8_u .extend_high_i16x8_u
   .shl .shr_s .shr_u .add - - .sub - - - .mul .min_s .min_u .max_s .max_u .dot_i16x8_s - .extmul_low_i16x8_s .extmul_high_i16x8_s
   .extmul_low_i16x8_u .extmul_high_i16x8_u
   i64x2.abs .neg - .all_true .bitmask - - .extend_low_i32x4_s .extend_high_i32x4_s .extend_low_i32x4_u .extend_high_i32x4_u
   .shl .shr_s .shr_u .add - - .sub - - - .mul .eq .ne .lt_s .gt_s .le_s .ge_s .extmul_low_i32x4_s .extmul_high_i32x4_s
   .extmul_low_i32x4_u .extmul_high_i32x4_u
   f32x4.abs .neg - .sqrt .add .sub .mul .div .min .max .pmin .pmax f64x2.abs .neg - .sqrt .add .sub .mul .div .min .max .pmin .pmax
   i32x4.trunc_sat_f32x4_s .trunc_sat_f32x4_u f32x4.convert_i32x4_s .convert_i32x4_u i32x4.trunc_sat_f64x2_s_zero .trunc_sat_f64x2_u_zero
   f64x2.convert_low_i32x4_s .convert_low_i32x4_u
   i8x16.relaxed_swizzle i32x4.relaxed_trunc_f32x4_s .relaxed_trunc_f32x4_u .relaxed_trunc_f64x2_s_zero .relaxed_trunc_f64x2_u_zero
   f32x4.relaxed_madd .relaxed_nmadd f64x2.relaxed_madd .relaxed_nmadd i8x16.relaxed_laneselect i16x8.relaxed_laneselect
   i32x4.relaxed_laneselect i64x2.relaxed_laneselect f32x4.relaxed_min .relaxed_max f64x2.relaxed_min .relaxed_max
   i16x8.relaxed_q15mulr_s .relaxed_dot_i8x16_i7x16_s i32x4.relaxed_dot_i8x16_i7x16_add_s`,
);

/** 0xFB prefix (GC): a number is how many u32 indexes follow; ht / htn a heap type for (ref ht) / (ref null ht);
 *  bc the cast flags, a label and two heap types of br_on_cast. */
type Gc = 0 | 1 | 2 | 'ht' | 'htn' | 'bc';
const gc = (names: string, k: Gc) => expand(names).map((n): [string, Gc] => [n, k]);
export const FB: [string, Gc][] = [
  ...gc('struct.new .new_default', 1),
  ...gc('struct.get .get_s .get_u .set', 2),
  ...gc('array.new .new_default', 1),
  ...gc('array.new_fixed .new_data .new_elem', 2),
  ...gc('array.get .get_s .get_u .set', 1),
  ['array.len', 0],
  ['array.fill', 1],
  ...gc('array.copy .init_data .init_elem', 2),
  ['ref.test', 'ht'],
  ['ref.test', 'htn'],
  ['ref.cast', 'ht'],
  ['ref.cast', 'htn'],
  ['br_on_cast', 'bc'],
  ['br_on_cast_fail', 'bc'],
  ...gc('any.convert_extern extern.convert_any ref.i31 i31.get_s .get_u', 0),
];

/** 0xFE prefix (threads): every operation takes a memarg except atomic.fence, which takes one zero byte. */
export const FE: string[] = [];
expand('memory.atomic.notify .atomic.wait32 .atomic.wait64').forEach((n, i) => (FE[i] = n));
FE[3] = 'atomic.fence';
expand('i32.atomic.load i64.atomic.load i32.atomic.load8_u .atomic.load16_u i64.atomic.load8_u .atomic.load16_u .atomic.load32_u i32.atomic.store i64.atomic.store i32.atomic.store8 .atomic.store16 i64.atomic.store8 .atomic.store16 .atomic.store32').forEach((n, i) => (FE[0x10 + i] = n));
['add', 'sub', 'and', 'or', 'xor', 'xchg', 'cmpxchg'].forEach((op, k) => {
  [`i32.atomic.rmw.${op}`, `i64.atomic.rmw.${op}`, `i32.atomic.rmw8.${op}_u`, `i32.atomic.rmw16.${op}_u`, `i64.atomic.rmw8.${op}_u`, `i64.atomic.rmw16.${op}_u`, `i64.atomic.rmw32.${op}_u`].forEach((n, i) => (FE[0x1e + k * 7 + i] = n));
});

/** Natural alignment in bytes of a memory access, the `align=` value text formats leave out. */
const natural = (mn: string) => {
  const op = mn.slice(mn.indexOf('.') + 1);
  if (/\dx\d/.test(op)) return 8;
  const m = /(?:load|store|rmw|wait)(\d+)/.exec(op);
  if (m) return Number(m[1]) / 8;
  if (op === 'atomic.notify') return 4;
  return mn.startsWith('v128') ? 16 : mn[1] === '3' ? 4 : 8;
};

/** One-line descriptions: exact mnemonics first, then the operation part after the type prefix. */
const exact = (t: T): Record<string, string> => ({
  unreachable: t('Traps at once: execution must never reach this point.', 'Hemen tuzağa düşer (trap): yürütme bu noktaya hiç gelmemeli.'),
  nop: t('Does nothing.', 'Hiçbir şey yapmaz.'),
  block: t('Opens a block; a branch to it jumps forward to its end.', 'Bir blok açar; ona yapılan dallanma bloğun sonuna atlar.'),
  loop: t('Opens a loop; a branch to it jumps back to its start.', 'Bir döngü açar; ona yapılan dallanma başına geri atlar.'),
  if: t('Pops an i32 and runs the then-part when it is not zero, else the else-part.', 'Bir i32 alır; sıfır değilse then kısmını, değilse else kısmını çalıştırır.'),
  else: t('Starts the part of an if that runs when the condition was zero.', 'if’in koşul sıfır olduğunda çalışan kısmını başlatır.'),
  try: t('Opens a try block (legacy exception handling); its catch clauses follow inside it.', 'Bir try bloğu açar (eski exception handling); catch kısımları içinde gelir.'),
  catch: t('Starts the handler for exceptions with the given tag; their values are pushed.', 'Verilen etiketli istisnaların işleyicisini başlatır; değerleri yığına konur.'),
  catch_all: t('Starts the handler for every other exception.', 'Diğer bütün istisnaların işleyicisini başlatır.'),
  throw: t('Throws an exception with the given tag, popping its values.', 'Verilen etiketle, değerlerini yığından alarak bir istisna fırlatır.'),
  rethrow: t('Throws again the exception caught by the enclosing catch at that depth.', 'O derinlikteki catch’in yakaladığı istisnayı yeniden fırlatır.'),
  throw_ref: t('Throws the exception reference (exnref) on the stack.', 'Yığındaki istisna referansını (exnref) fırlatır.'),
  delegate: t('Closes a try block and hands its exceptions to the handler at that depth.', 'Bir try bloğunu kapatır ve istisnalarını o derinlikteki işleyiciye devreder.'),
  try_table: t('Opens a block whose exceptions jump to the labels of its catch clauses.', 'İstisnaları catch kısımlarının etiketlerine atlayan bir blok açar.'),
  end: t('Closes the innermost block, loop or if; the last one ends the function.', 'En içteki block, loop ya da if’i kapatır; sonuncusu fonksiyonu bitirir.'),
  br: t('Jumps to a label: the start of a loop or the end of a block.', 'Bir etikete atlar: bir döngünün başına ya da bir bloğun sonuna.'),
  br_if: t('Pops an i32 and jumps to the label when it is not zero.', 'Bir i32 alır; sıfır değilse etikete atlar.'),
  br_table: t('Pops an index and jumps to the label at that position in the table, or to the default.', 'Bir indeks alır; tablodaki o sıradaki etikete, yoksa varsayılana atlar.'),
  br_on_null: t('Jumps to the label when the reference on the stack is null.', 'Yığındaki referans null ise etikete atlar.'),
  br_on_non_null: t('Jumps to the label when the reference on the stack is not null.', 'Yığındaki referans null değilse etikete atlar.'),
  return: t('Leaves the function with the values on the stack.', 'Yığındaki değerlerle fonksiyondan çıkar.'),
  call: t('Calls a function by its index; imports come first in the index space.', 'Bir fonksiyonu indeksiyle çağırır; indeks uzayında içe aktarımlar önce gelir.'),
  call_indirect: t('Pops a table index and calls the function stored there, checking its signature.', 'Bir tablo indeksi alır, oradaki fonksiyonu imzasını denetleyerek çağırır.'),
  return_call: t('Tail call: calls a function and returns its result, reusing this frame.', 'Kuyruk çağrısı: bir fonksiyonu çağırıp sonucunu döndürür, bu çerçeveyi yeniden kullanır.'),
  return_call_indirect: t('Tail call through a table entry.', 'Tablo kaydı üzerinden kuyruk çağrısı.'),
  call_ref: t('Calls the function reference on the stack.', 'Yığındaki fonksiyon referansını çağırır.'),
  return_call_ref: t('Tail call of the function reference on the stack.', 'Yığındaki fonksiyon referansına kuyruk çağrısı.'),
  drop: t('Pops one value and discards it.', 'Bir değer alır ve atar.'),
  select: t('Pops a condition and two values; keeps the first when the condition is not zero, else the second.', 'Bir koşul ve iki değer alır; koşul sıfır değilse ilkini, değilse ikincisini bırakır.'),
  'local.get': t('Pushes the value of a local variable (parameters come first).', 'Bir yerel değişkenin değerini yığına koyar (önce parametreler gelir).'),
  'local.set': t('Pops a value into a local variable.', 'Bir değeri yerel değişkene yazar.'),
  'local.tee': t('Copies the top value into a local variable and keeps it on the stack.', 'Üstteki değeri yerel değişkene yazar ve yığında bırakır.'),
  'global.get': t('Pushes the value of a global.', 'Bir global’in değerini yığına koyar.'),
  'global.set': t('Pops a value into a mutable global.', 'Bir değeri değiştirilebilir bir global’e yazar.'),
  'table.get': t('Pops an index and pushes the reference stored in the table there.', 'Bir indeks alır ve tablodaki o referansı yığına koyar.'),
  'table.set': t('Pops a reference and an index and stores the reference in the table.', 'Bir referans ve indeks alır, referansı tabloya yazar.'),
  'memory.size': t('Pushes the current size of linear memory in 64 KiB pages.', 'Doğrusal belleğin şu anki boyutunu 64 KiB’lık sayfa cinsinden yığına koyar.'),
  'memory.grow': t('Grows linear memory by the popped number of pages; pushes the old size or −1.', 'Doğrusal belleği alınan sayfa kadar büyütür; eski boyutu ya da −1’i koyar.'),
  'memory.init': t('Copies bytes from a passive data segment into memory.', 'Pasif bir veri segmentinden belleğe byte kopyalar.'),
  'data.drop': t('Frees a passive data segment; later memory.init on it traps.', 'Pasif bir veri segmentini bırakır; sonraki memory.init tuzağa düşer.'),
  'memory.copy': t('Copies a byte range inside memory (ranges may overlap).', 'Bellek içinde bir byte aralığını kopyalar (aralıklar örtüşebilir).'),
  'memory.fill': t('Fills a byte range of memory with one value.', 'Belleğin bir byte aralığını tek bir değerle doldurur.'),
  'table.init': t('Copies references from a passive element segment into a table.', 'Pasif bir öğe segmentinden tabloya referans kopyalar.'),
  'elem.drop': t('Frees a passive element segment.', 'Pasif bir öğe segmentini bırakır.'),
  'table.copy': t('Copies a range of table entries.', 'Bir tablo kaydı aralığını kopyalar.'),
  'table.grow': t('Grows a table; pushes the old size or −1.', 'Bir tabloyu büyütür; eski boyutu ya da −1’i koyar.'),
  'table.size': t('Pushes the number of entries in a table.', 'Bir tablodaki kayıt sayısını yığına koyar.'),
  'table.fill': t('Fills a range of table entries with one reference.', 'Bir tablo kaydı aralığını tek bir referansla doldurur.'),
  'ref.null': t('Pushes a null reference of the given heap type.', 'Verilen yığın (heap) türünde null referans koyar.'),
  'ref.is_null': t('Pops a reference; pushes 1 if it is null, else 0.', 'Bir referans alır; null ise 1, değilse 0 koyar.'),
  'ref.func': t('Pushes a reference to a function.', 'Bir fonksiyona referans koyar.'),
  'ref.eq': t('Compares two references for identity.', 'İki referansın aynı olup olmadığını karşılaştırır.'),
  'ref.as_non_null': t('Traps if the reference is null, else keeps it.', 'Referans null ise tuzağa düşer, değilse bırakır.'),
  'v128.const': t('Pushes a 128-bit vector constant.', '128 bitlik bir vektör sabiti koyar.'),
  'i8x16.shuffle': t('Builds a vector from lanes of two vectors, chosen by 16 lane indexes.', '16 şerit indeksine göre iki vektörün şeritlerinden yeni bir vektör kurar.'),
  'atomic.fence': t('Orders memory accesses across threads.', 'İş parçacıkları arasında bellek erişimlerini sıraya koyar.'),
  'memory.atomic.notify': t('Wakes threads waiting on an address; pushes how many woke.', 'Bir adreste bekleyen iş parçacıklarını uyandırır; kaçının uyandığını koyar.'),
  'struct.new': t('Pops one value per field and pushes a new struct of the given type.', 'Her alan için bir değer alır ve verilen türde yeni bir struct koyar.'),
  'struct.new_default': t('Pushes a new struct of the given type with every field zero or null.', 'Verilen türde, bütün alanları sıfır ya da null olan yeni bir struct koyar.'),
  'struct.get': t('Pops a struct reference and pushes the given field.', 'Bir struct referansı alır ve verilen alanı koyar.'),
  'struct.get_s': t('Reads a packed i8/i16 field of a struct, sign-extended to i32.', 'Bir struct’ın paketli i8/i16 alanını işaretli genişleterek i32 olarak okur.'),
  'struct.get_u': t('Reads a packed i8/i16 field of a struct, zero-extended to i32.', 'Bir struct’ın paketli i8/i16 alanını sıfırla genişleterek i32 olarak okur.'),
  'struct.set': t('Pops a value and a struct reference and writes the given field.', 'Bir değer ve bir struct referansı alır, verilen alana yazar.'),
  'array.new': t('Pops an initial value and a length; pushes a new array.', 'Bir ilk değer ve uzunluk alır; yeni bir dizi koyar.'),
  'array.new_default': t('Pops a length; pushes a new array of zeros or nulls.', 'Bir uzunluk alır; sıfır ya da null dolu yeni bir dizi koyar.'),
  'array.new_fixed': t('Pops the given number of values into a new array.', 'Verilen sayıda değeri alıp yeni bir diziye koyar.'),
  'array.new_data': t('Builds a new array from the bytes of a data segment.', 'Bir veri segmentinin byte’larından yeni bir dizi kurar.'),
  'array.new_elem': t('Builds a new array from the references of an element segment.', 'Bir öğe segmentinin referanslarından yeni bir dizi kurar.'),
  'array.get': t('Pops an index and an array reference; pushes the element.', 'Bir indeks ve dizi referansı alır; öğeyi koyar.'),
  'array.get_s': t('Reads a packed i8/i16 array element, sign-extended to i32.', 'Paketli i8/i16 dizi öğesini işaretli genişleterek i32 olarak okur.'),
  'array.get_u': t('Reads a packed i8/i16 array element, zero-extended to i32.', 'Paketli i8/i16 dizi öğesini sıfırla genişleterek i32 olarak okur.'),
  'array.set': t('Pops a value, an index and an array reference and writes the element.', 'Bir değer, indeks ve dizi referansı alır, öğeye yazar.'),
  'array.len': t('Pops an array reference and pushes its length.', 'Bir dizi referansı alır ve uzunluğunu koyar.'),
  'array.fill': t('Fills a range of an array with one value.', 'Bir dizinin bir aralığını tek bir değerle doldurur.'),
  'array.copy': t('Copies a range of elements from one array to another.', 'Bir diziden diğerine bir öğe aralığı kopyalar.'),
  'array.init_data': t('Copies bytes of a data segment into an array.', 'Bir veri segmentinin byte’larını bir diziye kopyalar.'),
  'array.init_elem': t('Copies references of an element segment into an array.', 'Bir öğe segmentinin referanslarını bir diziye kopyalar.'),
  'ref.test': t('Pushes 1 if the reference has the given type, else 0.', 'Referans verilen türdeyse 1, değilse 0 koyar.'),
  'ref.cast': t('Traps unless the reference has the given type; keeps it with that type.', 'Referans verilen türde değilse tuzağa düşer; o türle bırakır.'),
  br_on_cast: t('Jumps to the label when the reference casts to the second type.', 'Referans ikinci türe dönüşebiliyorsa etikete atlar.'),
  br_on_cast_fail: t('Jumps to the label when the reference does not cast to the second type.', 'Referans ikinci türe dönüşemiyorsa etikete atlar.'),
  'any.convert_extern': t('Turns an external reference into an internal (any) one.', 'Dış bir referansı iç (any) referansa çevirir.'),
  'extern.convert_any': t('Turns an internal reference into an external one.', 'İç bir referansı dış referansa çevirir.'),
  'ref.i31': t('Packs the low 31 bits of an i32 into an unboxed i31 reference.', 'Bir i32’nin alt 31 bitini kutusuz bir i31 referansına paketler.'),
  'i31.get_s': t('Unpacks an i31 reference into an i32, sign-extended.', 'Bir i31 referansını işaretli genişleterek i32’ye açar.'),
  'i31.get_u': t('Unpacks an i31 reference into an i32, zero-extended.', 'Bir i31 referansını sıfırla genişleterek i32’ye açar.'),
});
/** [operation prefix, English, Turkish]; the first matching prefix wins. */
const OPS: [string, string, string][] = [
  ['const', 'Pushes a constant.', 'Bir sabit koyar.'],
  ['load', 'Reads from linear memory at the popped address plus the offset.', 'Doğrusal bellekten, alınan adres artı ofsetten okur.'],
  ['store', 'Writes to linear memory at the popped address plus the offset.', 'Doğrusal belleğe, alınan adres artı ofsete yazar.'],
  ['atomic.load', 'Atomic read from shared memory.', 'Paylaşımlı bellekten atomik okuma.'],
  ['atomic.store', 'Atomic write to shared memory.', 'Paylaşımlı belleğe atomik yazma.'],
  ['atomic.rmw', 'Atomic read-modify-write; pushes the old value.', 'Atomik oku-değiştir-yaz; eski değeri koyar.'],
  ['atomic.wait', 'Sleeps until notified if memory holds the expected value.', 'Bellek beklenen değeri tutuyorsa bildirim gelene kadar uyur.'],
  ['eqz', 'Pushes 1 if the value is zero, else 0.', 'Değer sıfırsa 1, değilse 0 koyar.'],
  ['eq', 'Compares for equality; pushes 1 or 0.', 'Eşitliği karşılaştırır; 1 ya da 0 koyar.'],
  ['ne', 'Compares for inequality; pushes 1 or 0.', 'Eşitsizliği karşılaştırır; 1 ya da 0 koyar.'],
  ['lt', 'Less-than comparison (_s signed, _u unsigned).', 'Küçüktür karşılaştırması (_s işaretli, _u işaretsiz).'],
  ['gt', 'Greater-than comparison (_s signed, _u unsigned).', 'Büyüktür karşılaştırması (_s işaretli, _u işaretsiz).'],
  ['le', 'Less-or-equal comparison (_s signed, _u unsigned).', 'Küçük-eşit karşılaştırması (_s işaretli, _u işaretsiz).'],
  ['ge', 'Greater-or-equal comparison (_s signed, _u unsigned).', 'Büyük-eşit karşılaştırması (_s işaretli, _u işaretsiz).'],
  ['clz', 'Counts leading zero bits.', 'Baştaki sıfır bitleri sayar.'],
  ['ctz', 'Counts trailing zero bits.', 'Sondaki sıfır bitleri sayar.'],
  ['popcnt', 'Counts the bits that are 1.', '1 olan bitleri sayar.'],
  ['add_sat', 'Adds with saturation instead of wrapping.', 'Taşmada sarmak yerine doyurarak toplar.'],
  ['sub_sat', 'Subtracts with saturation instead of wrapping.', 'Taşmada sarmak yerine doyurarak çıkarır.'],
  ['add', 'Adds the top two values.', 'Üstteki iki değeri toplar.'],
  ['sub', 'Subtracts the top value from the one below.', 'Üstteki değeri alttakinden çıkarır.'],
  ['mul', 'Multiplies the top two values.', 'Üstteki iki değeri çarpar.'],
  ['div', 'Divides (_s signed, _u unsigned); integer division by zero traps.', 'Böler (_s işaretli, _u işaretsiz); tamsayıda sıfıra bölme tuzağa düşer.'],
  ['rem', 'Remainder of division (_s signed, _u unsigned).', 'Bölümden kalan (_s işaretli, _u işaretsiz).'],
  ['andnot', 'Bitwise AND with the complement of the second operand.', 'İkinci işlenenin tümleyeniyle bit düzeyinde VE.'],
  ['and', 'Bitwise AND.', 'Bit düzeyinde VE.'],
  ['or', 'Bitwise OR.', 'Bit düzeyinde VEYA.'],
  ['xor', 'Bitwise exclusive OR.', 'Bit düzeyinde ÖZEL VEYA.'],
  ['not', 'Bitwise NOT.', 'Bit düzeyinde DEĞİL.'],
  ['bitselect', 'Takes bits from the first or second vector, as the mask says.', 'Maskeye göre bitleri birinci ya da ikinci vektörden alır.'],
  ['shl', 'Shifts left.', 'Sola kaydırır.'],
  ['shr', 'Shifts right (_s keeps the sign, _u fills with zeros).', 'Sağa kaydırır (_s işareti korur, _u sıfırla doldurur).'],
  ['rotl', 'Rotates the bits left.', 'Bitleri sola döndürür.'],
  ['rotr', 'Rotates the bits right.', 'Bitleri sağa döndürür.'],
  ['abs', 'Absolute value.', 'Mutlak değer.'],
  ['neg', 'Negates the value.', 'Değerin işaretini çevirir.'],
  ['ceil', 'Rounds up.', 'Yukarı yuvarlar.'],
  ['floor', 'Rounds down.', 'Aşağı yuvarlar.'],
  ['trunc_sat', 'Converts a float to an integer, clamping instead of trapping.', 'Kayan noktayı tamsayıya çevirir; tuzağa düşmek yerine sınıra kırpar.'],
  ['trunc', 'Rounds toward zero, or converts a float to an integer (traps when out of range).', 'Sıfıra doğru yuvarlar ya da kayan noktayı tamsayıya çevirir (aralık dışında tuzağa düşer).'],
  ['nearest', 'Rounds to the nearest integer, ties to even.', 'En yakın tamsayıya yuvarlar; eşitlikte çifte.'],
  ['sqrt', 'Square root.', 'Karekök.'],
  ['min', 'Smaller of two values.', 'İki değerin küçüğü.'],
  ['max', 'Larger of two values.', 'İki değerin büyüğü.'],
  ['pmin', 'Pseudo-minimum: b < a ? b : a.', 'Sözde minimum: b < a ? b : a.'],
  ['pmax', 'Pseudo-maximum: a < b ? b : a.', 'Sözde maksimum: a < b ? b : a.'],
  ['copysign', 'Takes the magnitude of the first value and the sign of the second.', 'Birinci değerin büyüklüğünü, ikincinin işaretini alır.'],
  ['wrap', 'Keeps the low 32 bits of an i64.', 'Bir i64’ün alt 32 bitini tutar.'],
  ['extend', 'Widens a value, sign- or zero-extending it.', 'Bir değeri işaretli ya da sıfırla genişletir.'],
  ['convert', 'Converts an integer to a float.', 'Bir tamsayıyı kayan noktaya çevirir.'],
  ['demote', 'Converts f64 to f32.', 'f64’ü f32’ye çevirir.'],
  ['promote', 'Converts f32 to f64.', 'f32’yi f64’e çevirir.'],
  ['reinterpret', 'Reuses the same bits as another type.', 'Aynı bitleri başka bir tür olarak kullanır.'],
  ['splat', 'Copies a scalar into every lane of a vector.', 'Bir skaler değeri vektörün her şeridine kopyalar.'],
  ['extract_lane', 'Reads one lane of a vector.', 'Vektörün bir şeridini okur.'],
  ['replace_lane', 'Replaces one lane of a vector.', 'Vektörün bir şeridini değiştirir.'],
  ['swizzle', 'Picks bytes of a vector by the indexes in another.', 'Bir vektörün byte’larını başka bir vektördeki indekslere göre seçer.'],
  ['any_true', 'Pushes 1 if any bit of the vector is set.', 'Vektörün herhangi bir biti açıksa 1 koyar.'],
  ['all_true', 'Pushes 1 if every lane is non-zero.', 'Her şerit sıfırdan farklıysa 1 koyar.'],
  ['bitmask', 'Gathers the top bit of each lane into an integer.', 'Her şeridin en üst bitini bir tamsayıda toplar.'],
  ['narrow', 'Narrows lanes with saturation.', 'Şeritleri doyurarak daraltır.'],
  ['avgr', 'Rounded average of unsigned lanes.', 'İşaretsiz şeritlerin yuvarlanmış ortalaması.'],
  ['extmul', 'Multiplies half the lanes into wider lanes.', 'Şeritlerin yarısını daha geniş şeritlere çarpar.'],
  ['extadd', 'Adds neighbouring lanes into wider lanes.', 'Komşu şeritleri daha geniş şeritlere toplar.'],
  ['dot', 'Dot product of lane pairs.', 'Şerit çiftlerinin iç çarpımı.'],
  ['q15mulr', 'Q15 fixed-point multiply with rounding.', 'Yuvarlamalı Q15 sabit noktalı çarpma.'],
  ['relaxed', 'Relaxed SIMD: results may differ by platform within the allowed set.', 'Gevşek SIMD: sonuç izin verilen küme içinde platforma göre değişebilir.'],
];
// a prefix matches only up to a non-letter, so "ne" does not catch "neg" or "nearest"
const OPS_RE = OPS.map(([p, en, tr]) => [new RegExp('^' + p.replace('.', '\\.') + '(?![a-z])'), en, tr] as const);

/** Decodes the instructions of one function body in [o, z) into one field each, at most z − o + 1 fields.
 *  `rel` maps file offsets of relocated immediates to their symbol (see wasmRelocs). */
export function wasmCode(b: Uint8Array, o: number, z: number, B: Builder, fname: (i: number) => string | undefined, rel: Map<number, string> = new Map()): void {
  const { t } = B;
  const EX = exact(t);
  const cache = new Map<string, string>();
  const describe = (mn: string) => {
    let d = cache.get(mn);
    if (d !== undefined) return d;
    d = EX[mn];
    if (d === undefined) {
      const dot = mn.indexOf('.');
      const op = mn.slice(dot + 1);
      const ty = mn.slice(0, dot);
      const hit = OPS_RE.find(([re]) => re.test(op));
      d = (ty ? ty + ': ' : '') + (hit ? t(hit[1], hit[2]) : t('WebAssembly instruction.', 'WebAssembly komutu.'));
    }
    cache.set(mn, d);
    return d;
  };

  let q = o;
  const STOP = {};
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
      x += (c & 0x7f) * mul;
      mul *= 128;
      if (!(c & 0x80)) return x;
    }
  };
  const sleb = (max: number) => {
    let x = 0n;
    let sh = 0n;
    for (let i = 0; ; i++) {
      if (q >= z || i >= max) throw STOP;
      const c = b[q++]!;
      x |= BigInt(c & 0x7f) << sh;
      sh += 7n;
      if (!(c & 0x80)) return c & 0x40 ? x - (1n << sh) : x;
    }
  };
  /** Unsigned LEB128 as a bigint: memory64 offsets can pass 2^53. */
  const uleb64 = () => {
    let x = 0n;
    let sh = 0n;
    for (let i = 0; ; i++) {
      if (q >= z || i >= 10) throw STOP;
      const c = b[q++]!;
      x |= BigInt(c & 0x7f) << sh;
      sh += 7n;
      if (!(c & 0x80)) return x;
    }
  };
  const take = (n: number) => {
    if (q + n > z) throw STOP;
    q += n;
    return new DataView(b.buffer, b.byteOffset + q - n, n);
  };
  const heaptype = () => {
    const x = Number(sleb(5));
    return x < 0 ? (HEAP[x + 128] ?? hx(x + 128)) : String(x);
  };
  /** One value type: a single byte, or ref / ref null followed by a heap type. */
  const valtype = (c: number) => (c === 0x63 || c === 0x64 ? `(ref ${c === 0x63 ? 'null ' : ''}${heaptype()})` : (VAL[c] ?? SHORT[c] ?? (HEAP[c] ? HEAP[c] + 'ref' : null)));
  const fn = (i: number) => {
    const n = fname(i);
    // a name section can hold names of any length; every call would repeat it
    return n ? `${i} ($${n.length > 200 ? n.slice(0, 200) + '…' : n})` : String(i);
  };
  const memarg = (mn: string) => {
    let a = leb();
    const parts: string[] = [];
    // bit 6 of the alignment field announces an explicit memory index (multi-memory)
    if (a & 0x40) parts.push(String(leb())), (a -= 0x40);
    const off = uleb64();
    if (off) parts.push('offset=' + off);
    if (2 ** a !== natural(mn)) parts.push('align=' + (a > 31 ? '2^' + a : 2 ** a));
    return parts.join(' ');
  };

  interface Blk {
    o: number;
    loop: boolean;
    end: number;
  }
  interface Ins {
    o: number;
    n: number;
    s: string;
    mn: string;
    lab?: (Blk | null | undefined)[];
  }
  const out: Ins[] = [];
  const stack: Blk[] = [];
  let fnEnd = -1;
  let bad = -1;
  let unknown = -1;
  // thrown for an opcode this decoder does not know: the module may well be valid, so it is not marked bad
  const UNKNOWN = {};
  /** null is the function body's own label; undefined a depth with no enclosing label (invalid module). */
  const label = () => {
    const l = leb();
    return { l, blk: l < stack.length ? stack[stack.length - 1 - l]! : l === stack.length ? null : undefined };
  };
  const blocktype = () => {
    const x = Number(sleb(5));
    if (x >= 0) return `(type ${x})`;
    if (x === -64) return '';
    const v = valtype(x + 128);
    if (v === null) throw STOP;
    return `(result ${v})`;
  };

  while (q < z) {
    const s = q;
    let mn = '';
    try {
      const op = u8();
      let txt = '';
      let lab: (Blk | null | undefined)[] | undefined;
      if (op === 0xfc) {
        const e = FC[leb()];
        if (!e) throw UNKNOWN;
        mn = e[0];
        const xs: number[] = [];
        for (let i = 0; i < e[1]; i++) xs.push(leb());
        txt = xs.join(' ');
      } else if (op === 0xfd) {
        const e = FD[leb()];
        if (!e) throw UNKNOWN;
        mn = e[0];
        const k = e[1];
        if (k === 'm') txt = memarg(mn);
        else if (k === 'ml') {
          const m = memarg(mn);
          txt = (m ? m + ' ' : '') + u8();
        }
        else if (k === 'n') txt = String(u8());
        else if (k === 'v') {
          const v = take(16);
          txt = 'i32x4 ' + [0, 4, 8, 12].map((i) => hx(v.getUint32(i, true))).join(' ');
        } else if (k === 's') {
          take(16);
          txt = Array.from(b.subarray(q - 16, q)).join(' ');
        }
      } else if (op === 0xfb) {
        const e = FB[leb()];
        if (!e) throw UNKNOWN;
        mn = e[0];
        const k = e[1];
        const ref = (nul: boolean) => `(ref ${nul ? 'null ' : ''}${heaptype()})`;
        if (k === 'ht' || k === 'htn') txt = ref(k === 'htn');
        else if (k === 'bc') {
          // bit 0: the source type is nullable, bit 1: the target type is
          const fl = u8();
          if (fl > 3) throw STOP;
          const { l, blk } = label();
          txt = `${l} ${ref(!!(fl & 1))} ${ref(!!(fl & 2))}`;
          lab = [blk];
        } else {
          const xs: number[] = [];
          for (let i = 0; i < k; i++) xs.push(leb());
          txt = xs.join(' ');
        }
      } else if (op === 0xfe) {
        const e = FE[leb()];
        if (!e) throw UNKNOWN;
        mn = e;
        if (e === 'atomic.fence') {
          if (u8() !== 0) throw STOP;
        } else txt = memarg(mn);
      } else {
        const e = ONE[op];
        if (!e) throw UNKNOWN;
        mn = e[0];
        switch (e[1]) {
          case 'bt':
            txt = blocktype();
            stack.push({ o: s, loop: op === 0x03, end: -1 });
            break;
          case 'tt': {
            const parts = [blocktype()];
            const n = leb();
            if (n > z - q) throw STOP;
            lab = [];
            // catch labels are resolved outside the try_table, so before its own label is pushed
            for (let i = 0; i < n; i++) {
              const k = u8();
              if (k > 3) throw STOP;
              const tag = k < 2 ? leb() + ' ' : '';
              const { l, blk } = label();
              if (i < MAX_LIST) (parts.push(`(${['catch', 'catch_ref', 'catch_all', 'catch_all_ref'][k]} ${tag}${l})`), lab.push(blk));
            }
            if (n > MAX_LIST) parts.push(`… +${n - MAX_LIST}`);
            txt = parts.filter(Boolean).join(' ');
            stack.push({ o: s, loop: false, end: -1 });
            break;
          }
          case 'l': {
            const { l, blk } = label();
            txt = String(l);
            lab = [blk];
            break;
          }
          case 'lt': {
            const n = leb();
            if (n > z - q) throw STOP;
            const ls: string[] = [];
            lab = [];
            for (let i = 0; i <= n; i++) {
              const { l, blk } = label();
              if (i < MAX_LIST) (ls.push(String(l)), lab.push(blk));
            }
            txt = list(ls, n + 1);
            break;
          }
          case 'f':
            txt = fn(leb());
            break;
          case 'ci': {
            const ty = leb();
            const tb = leb();
            txt = `(type ${ty})` + (tb ? ` table ${tb}` : '');
            break;
          }
          case 'ty':
            txt = `(type ${leb()})`;
            break;
          case 'sel': {
            const n = leb();
            if (n > z - q) throw STOP;
            const vs: string[] = [];
            for (let i = 0; i < n; i++) {
              const v = valtype(u8());
              if (v === null) throw STOP;
              if (i < MAX_LIST) vs.push(v);
            }
            txt = `(result ${list(vs, n)})`;
            break;
          }
          case 'x':
            txt = String(leb());
            break;
          case 'm':
            txt = memarg(mn);
            break;
          case 'mi': {
            const m = leb();
            txt = m ? String(m) : '';
            break;
          }
          case 'i32':
            txt = String(sleb(5));
            break;
          case 'i64':
            txt = String(sleb(10));
            break;
          case 'f32':
            txt = floatText(take(4), 0, 4, true);
            break;
          case 'f64':
            txt = floatText(take(8), 0, 8, true);
            break;
          case 'ht':
            txt = heaptype();
            break;
        }
        if (op === 0x0b) {
          const blk = stack.pop();
          if (blk) blk.end = s;
          else fnEnd = s;
        } else if (op === 0x18) {
          // delegate closes its try block
          const blk = stack.pop();
          if (!blk) throw STOP;
          blk.end = s;
        }
      }
      if (rel.size) {
        const r: string[] = [];
        for (let k = s + 1; k < q; k++) {
          const x = rel.get(k);
          // a call already names its function when the symbol or the import gave the same name
          if (x !== undefined && !txt.includes(`($${x})`) && !txt.includes(`.${x})`)) r.push(`<${x}>`);
        }
        if (r.length) txt = (txt ? txt + ' ' : '') + r.join(' ');
      }
      out.push({ o: s, n: q - s, s: txt ? mn + ' ' + txt : mn, mn, lab });
    } catch (e) {
      if (e === UNKNOWN) {
        unknown = s;
        break;
      }
      if (e !== STOP) throw e;
      bad = s;
      out.push({ o: s, n: 1, s: (mn || hx(b[s]!)) + t(' · cannot decode', ' · çözülemedi'), mn: '' });
      break;
    }
  }

  const at = (k: Blk | null | undefined) =>
    k === undefined ? t('? (invalid depth)', '? (geçersiz derinlik)') : k === null ? (fnEnd >= 0 ? hx(fnEnd) : t('function end', 'fonksiyon sonu')) : k.loop ? hx(k.o) : k.end >= 0 ? hx(k.end) : '?';
  for (const x of out) {
    const name = x.lab ? `${x.s} → ${x.lab.map(at).join(', ')}` : x.s;
    if (x.mn) B.add(x.o, x.n, 'dat', name, hx(x.o), describe(x.mn));
    else {
      // a value the body cannot hold, not a checksum: 'hdr' makes the diagnosis say so
      B.add(x.o, x.n, 'hdr', name, hx(x.o), t('An immediate that runs past the body or is not valid; decoding of this body stops here.', 'Gövdenin dışına taşan ya da geçersiz bir işlenen; bu gövdenin çözümü burada durur.'));
      B.bad();
    }
  }
  if (bad >= 0 && bad + 1 < z) B.add(bad + 1, z - bad - 1, 'dat', t('Undecoded instructions', 'Çözülmemiş komutlar'), by(z - bad - 1), t('The rest of the body after the instruction that could not be decoded.', 'Çözülemeyen komuttan sonra gövdenin geri kalanı.'));
  if (unknown >= 0)
    B.add(
      unknown,
      z - unknown,
      'dat',
      t('Not decoded from ', 'Çözülmedi, başlangıç ') + hx(b[unknown]!),
      by(z - unknown),
      t(
        'Uses an instruction this decoder does not know (a proposal not yet finished, such as stack switching), so the rest of the body is one field. This is not a fault in the file.',
        'Bu çözücünün bilmediği bir komut kullanıyor (stack switching gibi henüz bitmemiş bir öneri); bu yüzden gövdenin geri kalanı tek alan. Bu, dosyada bir hata değildir.',
      ),
    );
}

/** Function names for display: the name section first, then import module.field, then export names. Never throws. */
export function wasmNames(b: Uint8Array): (i: number) => string | undefined {
  const named = new Map<number, string>();
  const imports = new Map<number, string>();
  const exports = new Map<number, string>();
  const UTF8 = new TextDecoder();
  let q = 8;
  let end = b.length;
  const STOP = {};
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
  const str = () => {
    const n = leb();
    if (q + n > end) throw STOP;
    q += n;
    return UTF8.decode(b.subarray(q - n, q));
  };
  const limits = () => {
    const f = b[q++]!;
    const w = f & 4 ? 10 : 5;
    leb(w);
    if (f & 1) leb(w);
  };
  const vt = () => {
    const c = b[q++]!;
    if (c === 0x63 || c === 0x64) leb();
  };
  let p = 8;
  for (let n = 0; p < b.length && n < 10_000; n++) {
    const id = b[p]!;
    q = p + 1;
    end = b.length;
    let size: number;
    try {
      size = leb();
    } catch {
      break;
    }
    const s = q;
    end = Math.min(s + size, b.length);
    try {
      if (id === 2) {
        let fi = 0;
        for (let i = 0, c = leb(); i < c && q < end; i++) {
          const m = str();
          const f = str();
          const k = b[q++];
          if (k === 0) (leb(), imports.set(fi++, `${m}.${f}`));
          else if (k === 1) (vt(), limits());
          else if (k === 2) limits();
          else if (k === 3) (vt(), q++);
          else if (k === 4) (q++, leb());
          else break;
        }
      } else if (id === 7) {
        for (let i = 0, c = leb(); i < c && q < end; i++) {
          const nm = str();
          const k = b[q++];
          const x = leb();
          if (k === 0 && !exports.has(x)) exports.set(x, nm);
        }
      } else if (id === 0 && str() === 'name') {
        while (q < end) {
          const sub = b[q++]!;
          const len = leb();
          const z = q + len;
          if (sub === 1) {
            const outer = end;
            end = Math.min(z, end);
            for (let i = 0, c = leb(); i < c && q < end; i++) {
              const x = leb();
              named.set(x, str());
            }
            end = outer;
          }
          q = z;
        }
      }
    } catch (e) {
      if (e !== STOP) throw e;
    }
    p = s + size;
  }
  return (i) => named.get(i) ?? imports.get(i) ?? exports.get(i);
}

/** Relocation types of tool-conventions Linking.md, by number, without the R_WASM_ prefix. */
export const RELOC = (
  'FUNCTION_INDEX_LEB TABLE_INDEX_SLEB TABLE_INDEX_I32 MEMORY_ADDR_LEB MEMORY_ADDR_SLEB MEMORY_ADDR_I32 TYPE_INDEX_LEB GLOBAL_INDEX_LEB ' +
  'FUNCTION_OFFSET_I32 SECTION_OFFSET_I32 TAG_INDEX_LEB MEMORY_ADDR_REL_SLEB TABLE_INDEX_REL_SLEB GLOBAL_INDEX_I32 MEMORY_ADDR_LEB64 ' +
  'MEMORY_ADDR_SLEB64 MEMORY_ADDR_I64 MEMORY_ADDR_REL_SLEB64 TABLE_INDEX_SLEB64 TABLE_INDEX_I64 TABLE_NUMBER_LEB MEMORY_ADDR_TLS_SLEB ' +
  'FUNCTION_OFFSET_I64 MEMORY_ADDR_LOCREL_I32 TABLE_INDEX_REL_SLEB64 MEMORY_ADDR_TLS_SLEB64 FUNCTION_INDEX_I32'
).split(' ');
/** Relocation types followed by a signed addend. */
export const RELOC_ADDEND = new Set([3, 4, 5, 8, 9, 11, 14, 15, 16, 17, 21, 22, 23, 25]);
const SECTION = ['', 'type', 'import', 'function', 'table', 'memory', 'global', 'export', 'start', 'element', 'code', 'data', 'datacount', 'tag'];
const SYM_UNDEFINED = 0x10;
const SYM_EXPLICIT_NAME = 0x40;

export interface WasmRelocs {
  /** File offset of each relocated value → symbol name (with +addend); type index relocations are left out. */
  at: Map<number, string>;
  /** Names of the symbol table, by symbol index. */
  syms: string[];
  /** Function index → name, from the function symbols of the linking section. */
  funcs: Map<number, string>;
}

/** Symbols and relocations of a relocatable object ("linking" and "reloc.*" custom sections). Never throws. */
export function wasmRelocs(b: Uint8Array): WasmRelocs {
  const out: WasmRelocs = { at: new Map(), syms: [], funcs: new Map() };
  const UTF8 = new TextDecoder();
  const STOP = {};
  let q = 8;
  let end = b.length;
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
  const sleb = () => {
    let x = 0;
    let mul = 1;
    for (let i = 0; ; i++) {
      if (q >= end || i >= 5) throw STOP;
      const c = b[q++]!;
      x += (c & 0x7f) * mul;
      mul *= 128;
      if (!(c & 0x80)) return c & 0x40 ? x - mul : x;
    }
  };
  const u8 = () => {
    if (q >= end) throw STOP;
    return b[q++]!;
  };
  const str = () => {
    const n = leb();
    if (q + n > end) throw STOP;
    q += n;
    return UTF8.decode(b.subarray(q - Math.min(n, 200), q));
  };
  const limits = () => {
    const f = u8();
    const w = f & 4 ? 10 : 5;
    leb(w);
    if (f & 1) leb(w);
  };
  const vt = () => {
    const c = u8();
    if (c === 0x63 || c === 0x64) leb();
  };
  /** Payload start of each section, by section index; custom section names by index. */
  const starts: number[] = [];
  const names: string[] = [];
  /** Import field names per import kind (0 func, 1 table, 2 memory, 3 global, 4 tag). */
  const imports: string[][] = [[], [], [], [], []];
  /** [target section, offset, type, symbol or type index, addend] */
  const relocs: [number, number, number, number, number][] = [];
  let p = 8;
  for (let n = 0; p < b.length && n < 10_000; n++) {
    const id = b[p]!;
    q = p + 1;
    end = b.length;
    let size: number;
    try {
      size = leb();
    } catch {
      break;
    }
    const s = q;
    end = Math.min(s + size, b.length);
    starts.push(s);
    names[n] = SECTION[id] ?? '';
    try {
      if (id === 2) {
        for (let i = 0, c = leb(); i < c && q < end; i++) {
          str();
          const f = str();
          const k = u8();
          if (k > 4) break;
          imports[k]!.push(f);
          if (k === 0) leb();
          else if (k === 1) (vt(), limits());
          else if (k === 2) limits();
          else if (k === 3) (vt(), u8());
          else (u8(), leb());
        }
      } else if (id === 0) {
        const nm = str();
        names[n] = nm;
        if (nm === 'linking' && leb() === 2) {
          while (q < end) {
            const sub = u8();
            const len = leb();
            const z = Math.min(q + len, end);
            if (sub === 8) {
              const outer = end;
              end = z;
              for (let i = 0, c = leb(); i < c && q < end; i++) {
                const kind = u8();
                const flags = leb();
                let name = '';
                if (kind === 1) {
                  name = str();
                  if (!(flags & SYM_UNDEFINED)) (leb(10), leb(10), leb(10));
                } else if (kind === 3) name = names[leb()] ?? 'section';
                else if (kind <= 5) {
                  const idx = leb();
                  const imp = imports[[0, 0, 3, 0, 4, 1][kind]!]!;
                  name = !(flags & SYM_UNDEFINED) || flags & SYM_EXPLICIT_NAME ? str() : (imp[idx] ?? '');
                  if (kind === 0 && name) out.funcs.set(idx, name);
                } else break;
                out.syms.push(name);
              }
              end = outer;
            }
            q = z;
          }
        } else if (nm.startsWith('reloc.')) {
          const target = leb();
          for (let i = 0, c = leb(); i < c && q < end; i++) {
            const ty = u8();
            const off = leb();
            const idx = leb();
            const add = RELOC_ADDEND.has(ty) ? sleb() : 0;
            relocs.push([target, off, ty, idx, add]);
          }
        }
      }
    } catch (e) {
      if (e !== STOP) throw e;
    }
    p = s + size;
  }
  // reloc sections come after the linking section, but resolve them only once every symbol is known
  for (const [target, off, ty, idx, add] of relocs) {
    const base = starts[target];
    if (base === undefined) continue;
    // a type index relocation names no symbol; the instruction already shows the type index
    const name = ty === 6 ? '' : out.syms[idx];
    if (name) out.at.set(base + off, name + (add > 0 ? '+' + add : add < 0 ? String(add) : ''));
  }
  return out;
}
