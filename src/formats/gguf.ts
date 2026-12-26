import { at, by, hx, reader, typed } from '../core/bytes';
import type { Reader } from '../core/bytes';
import type { T } from '../core/i18n';
import { size } from '../core/model';
import type { Builder } from '../core/model';

/** Metadata pairs, array strings and tensors that get fields of their own; the rest of a list is one field. */
const MAX_KV = 4000;
const MAX_STRINGS = 40;
const MAX_INFOS = 2000;
const MAX_ROWS = 5000;
/** Tensor records read to check offsets and sizes. */
const READ_TENSORS = 200_000;
/** Readers know 4 dimensions; a record that claims more than this many cannot be stepped over with any trust. */
const MAX_DIMS = 8;

/** ggml types by number: name, weights per block, bytes per block (ggml.c, ggml-common.h). */
const TYPES: Record<number, [string, number, number]> = {
  0: ['F32', 1, 4], 1: ['F16', 1, 2], 2: ['Q4_0', 32, 18], 3: ['Q4_1', 32, 20], 6: ['Q5_0', 32, 22], 7: ['Q5_1', 32, 24], 8: ['Q8_0', 32, 34], 9: ['Q8_1', 32, 36],
  10: ['Q2_K', 256, 84], 11: ['Q3_K', 256, 110], 12: ['Q4_K', 256, 144], 13: ['Q5_K', 256, 176], 14: ['Q6_K', 256, 210], 15: ['Q8_K', 256, 292],
  16: ['IQ2_XXS', 256, 66], 17: ['IQ2_XS', 256, 74], 18: ['IQ3_XXS', 256, 98], 19: ['IQ1_S', 256, 50], 20: ['IQ4_NL', 32, 18], 21: ['IQ3_S', 256, 110], 22: ['IQ2_S', 256, 82], 23: ['IQ4_XS', 256, 136],
  24: ['I8', 1, 1], 25: ['I16', 1, 2], 26: ['I32', 1, 4], 27: ['I64', 1, 8], 28: ['F64', 1, 8], 29: ['IQ1_M', 256, 56], 30: ['BF16', 1, 2], 34: ['TQ1_0', 256, 54], 35: ['TQ2_0', 256, 66],
  39: ['MXFP4', 32, 17], 40: ['NVFP4', 64, 36], 41: ['Q1_0', 128, 18], 42: ['Q2_0', 64, 18], 43: ['F8_E4M3', 1, 1], 143: ['PTQ1_0', 128, 28],
};
/** Numbers whose support was taken out of ggml; files with them are refused. */
const REMOVED: Record<number, string> = { 4: 'Q4_2', 5: 'Q4_3', 31: 'Q4_0_4_4', 32: 'Q4_0_4_8', 33: 'Q4_0_8_8', 36: 'IQ4_NL_4_4', 37: 'IQ4_NL_4_8', 38: 'IQ4_NL_8_8' };

/** general.file_type: what most tensors of the file were stored as (llama.h, llama_ftype). */
const FILE_TYPE: Record<number, string> = {
  0: 'F32', 1: 'F16', 2: 'Q4_0', 3: 'Q4_1', 7: 'Q8_0', 8: 'Q5_0', 9: 'Q5_1', 10: 'Q2_K', 11: 'Q3_K_S', 12: 'Q3_K_M', 13: 'Q3_K_L', 14: 'Q4_K_S', 15: 'Q4_K_M', 16: 'Q5_K_S', 17: 'Q5_K_M', 18: 'Q6_K',
  19: 'IQ2_XXS', 20: 'IQ2_XS', 21: 'Q2_K_S', 22: 'IQ3_XS', 23: 'IQ3_XXS', 24: 'IQ1_S', 25: 'IQ4_NL', 26: 'IQ3_S', 27: 'IQ3_M', 28: 'IQ2_S', 29: 'IQ2_M', 30: 'IQ4_XS', 31: 'IQ1_M', 32: 'BF16', 36: 'TQ1_0', 37: 'TQ2_0',
  38: 'MXFP4_MOE', 39: 'NVFP4', 40: 'Q1_0', 41: 'Q2_0', 42: 'F8_E4M3', 143: 'PTQ1_0',
};

/** Value types by number: name and size in bytes, 0 when it varies. */
const VALUE: [string, number][] = [['UINT8', 1], ['INT8', 1], ['UINT16', 2], ['INT16', 2], ['UINT32', 4], ['INT32', 4], ['FLOAT32', 4], ['BOOL', 1], ['STRING', 0], ['ARRAY', 0], ['UINT64', 8], ['INT64', 8], ['FLOAT64', 8]];
const [UINT32, BOOL, STRING, ARRAY] = [4, 7, 8, 9];

/** What a type name says about how the weights are packed. */
function about(t: T, type: number) {
  const [name, per, n] = TYPES[type]!;
  if (per === 1) return name === 'BF16'
    ? t('16-bit float with the range of F32 and fewer digits: the upper half of an F32.', 'F32’nin aralığına sahip, basamağı daha az 16 bitlik kayan nokta: bir F32’nin üst yarısı.')
    : t(`Not quantised: each weight takes ${n * 8} bits.`, `Kuantize edilmemiş: her ağırlık ${n * 8} bit tutar.`);
  const pack = t(`${per} weights share a block of ${n} bytes, ${n * 8 / per} bits per weight. `, `${per} ağırlık ${n} byte’lık bir bloğu paylaşır; ağırlık başına ${n * 8 / per} bit. `);
  return pack + (name === 'Q8_K' ? t('One 32-bit scale, 256 small integers and their sums. ggml uses it only while it computes.', '32 bitlik bir ölçek, 256 küçük tam sayı ve bunların toplamları. ggml bunu yalnızca hesap yaparken kullanır.')
    : /^Q\d_K$/.test(name) ? t('K-quant: a super-block of 256 weights holds smaller blocks, and their scales are quantised too.', 'K-quant: 256 ağırlıklık üst blok daha küçük bloklar içerir; onların ölçekleri de kuantize edilmiştir.')
    : name.startsWith('IQ4') ? t('The 4-bit numbers stand for unevenly spaced values out of a table.', '4 bitlik sayılar, bir tablodaki eşit aralıklı olmayan değerleri gösterir.')
    : name.startsWith('IQ') ? t('The block holds indexes into a fixed table of value groups, plus scales.', 'Blok, sabit bir değer grupları tablosuna dizinler ve ölçekler tutar.')
    : /TQ/.test(name) ? t('Ternary: each weight is -1, 0 or 1, times the scale of the block.', 'Üçlü: her ağırlık -1, 0 ya da 1’dir ve bloğun ölçeğiyle çarpılır.')
    : name.endsWith('_1') ? t('The block starts with a scale and a second number, the smallest value (in Q8_1 a sum).', 'Blok bir ölçek ve ikinci bir sayıyla başlar: en küçük değer (Q8_1’de bir toplam).')
    : /FP4$/.test(name) ? t('4-bit floats that share 8-bit scales.', '8 bitlik ölçekleri paylaşan 4 bitlik kayan noktalar.')
    : t('Each block starts with one 16-bit scale; a weight is the scale times a small integer.', 'Her blok 16 bitlik bir ölçekle başlar; ağırlık, ölçek ile küçük bir tam sayının çarpımıdır.'));
}

/** Meanings of standard keys, by the end of the key: most start with the name of the architecture. */
const KEYS = (t: T): [string, string][] => [
  ['general.architecture', t('Which kind of model this is. It is also the first part of the keys for this kind.', 'Bunun ne tür bir model olduğu. Bu türe ait anahtarların ilk parçası da budur.')],
  ['general.file_type', t('How most tensors of the file are stored. S, M and L in a name such as Q4_K_M say how many tensors get a better type.', 'Dosyadaki tensörlerin çoğunun nasıl saklandığı. Q4_K_M gibi adlardaki S, M ve L, kaç tensörün daha iyi bir türle saklandığını anlatır.')],
  ['general.alignment', t('The start of the tensor data and of each tensor is a multiple of this. 32 when the key is missing.', 'Tensör verisinin ve her tensörün başlangıcı bunun katıdır. Anahtar yoksa 32’dir.')],
  ['general.quantization_version', t('Version of the block layouts, not of the model.', 'Modelin değil, blok düzenlerinin sürümü.')],
  ['general.name', t('Name of the model, for people.', 'Modelin insanlar için adı.')],
  ['general.license', t('Licence of the model, as an SPDX expression.', 'Modelin lisansı; bir SPDX ifadesi.')],
  ['.context_length', t('Tokens the model was trained to look at together.', 'Modelin birlikte bakmak üzere eğitildiği token sayısı.')],
  ['.embedding_length', t('Numbers that stand for one token inside the model.', 'Modelin içinde bir token’ı temsil eden sayıların adedi.')],
  ['.block_count', t('Number of layers.', 'Katman sayısı.')],
  ['.feed_forward_length', t('Width of the feed-forward part of a layer.', 'Katmanın ileri besleme bölümünün genişliği.')],
  ['.attention.head_count', t('Number of attention heads.', 'Dikkat başlığı sayısı.')],
  ['.attention.head_count_kv', t('Heads for keys and values. When fewer than the attention heads, several heads share them.', 'Anahtar ve değer başlıklarının sayısı. Dikkat başlıklarından azsa birkaç başlık bunları paylaşır.')],
  ['.rope.freq_base', t('Base of the rotation that tells the model where a token stands.', 'Token’ın yerini modele bildiren döndürmenin tabanı.')],
  ['tokenizer.ggml.model', t('Kind of tokenizer that cuts text into tokens.', 'Metni token’lara bölen çözümleyicinin türü.')],
  ['tokenizer.ggml.tokens', t('The vocabulary. The place in this list is the token number.', 'Sözcük dağarcığı. Bu listedeki sıra, token numarasıdır.')],
  ['tokenizer.ggml.scores', t('One score per token, used when pieces are joined.', 'Her token için bir puan; parçalar birleştirilirken kullanılır.')],
  ['tokenizer.ggml.token_type', t('One number per token: 1 normal, 2 unknown, 3 control, 4 user defined, 5 unused, 6 byte.', 'Her token için bir sayı: 1 normal, 2 bilinmeyen, 3 denetim, 4 kullanıcı tanımlı, 5 kullanılmıyor, 6 byte.')],
  ['tokenizer.ggml.merges', t('Pairs of pieces the tokenizer joins, best first.', 'Çözümleyicinin birleştirdiği parça çiftleri; önce gelen önceliklidir.')],
  ['tokenizer.chat_template', t('Text that builds a prompt from a chat, in the template language Jinja. A program that uses it runs its loops and conditions, so it is the one part of the file that acts like code.', 'Sohbetten istem oluşturan, Jinja şablon dilinde yazılmış metin. Onu kullanan program içindeki döngü ve koşulları çalıştırır; dosyanın koda benzeyen tek parçası budur.')],
  ['split.count', t('Number of files the model is split into.', 'Modelin bölündüğü dosya sayısı.')],
  ['split.no', t('Number of this file, counted from 0.', 'Bu dosyanın sırası; saymaya 0’dan başlanır.')],
  ['split.tensors.count', t('Tensors in all files together.', 'Bütün dosyalardaki tensörlerin toplamı.')],
];

/** The magic is plain text, so the version must also look like a small number: one of its bytes is zero in either byte order. */
export const ggufMatch = (b: Uint8Array) => at(b, 0, 'GGUF') && (b.length < 8 || b.subarray(4, 8).includes(0));

// one formatter for each language: toLocaleString makes a new one at every call, which thousands of tensors would feel
const [EN, TR] = [new Intl.NumberFormat('en'), new Intl.NumberFormat('tr')];
/** A long number with separators, in the reader's language; words when it is past what a number can hold exactly (2^53). */
export const count = (t: T, n: number) => (Number.isSafeInteger(n) ? t(EN.format(n), TR.format(n)) : t('over 9 quadrillion', '9 katrilyondan fazla'));

/** The shortest decimal that is still this 32-bit float. */
const f32 = (x: number) => {
  for (const p of [6, 7, 8]) if (Math.fround(+x.toPrecision(p)) === x) return String(+x.toPrecision(p));
  return String(x);
};
const half = (h: number) => {
  const e = (h >> 10) & 31, m = h & 1023;
  return (h & 0x8000 ? -1 : 1) * (e === 31 ? (m ? NaN : Infinity) : e ? 2 ** (e - 25) * (1024 + m) : m * 2 ** -24);
};
const SHOWN: Record<string, [number, (v: DataView, o: number, le: boolean, t: T) => string]> = {
  F64: [8, (v, o, le, t) => typed(t, v.getFloat64(o, le))],
  F32: [4, (v, o, le, t) => typed(t, v.getFloat32(o, le), f32)],
  F16: [2, (v, o, le, t) => typed(t, half(v.getUint16(o, le)), (x) => String(+x.toPrecision(5)))],
  BF16: [2, (v, o, le, t) => { const x = new DataView(new ArrayBuffer(4)); x.setUint32(0, v.getUint16(o, le) * 65536); return typed(t, x.getFloat32(0), (y) => String(+y.toPrecision(4))); }],
  U8: [1, (v, o) => String(v.getUint8(o))], I8: [1, (v, o) => String(v.getInt8(o))],
  U16: [2, (v, o, le) => String(v.getUint16(o, le))], I16: [2, (v, o, le) => String(v.getInt16(o, le))],
  U32: [4, (v, o, le) => String(v.getUint32(o, le))], I32: [4, (v, o, le) => String(v.getInt32(o, le))],
  U64: [8, (v, o, le) => String(v.getBigUint64(o, le))], I64: [8, (v, o, le) => String(v.getBigInt64(o, le))],
  BOOL: [1, (v, o, _, t) => { const x = v.getUint8(o); return x > 1 ? String(x) : x ? t('true', 'doğru') : t('false', 'yanlış'); }],
};
/** The first values of `n` bytes of a plain number type, for a glance; empty for packed types. */
export function peek(t: T, b: Uint8Array, o: number, n: number, type: string, le = true, max = 6) {
  const [each, show] = Object.hasOwn(SHOWN, type) ? SHOWN[type]! : [0, null];
  if (!show) return '';
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: string[] = [];
  let p = o;
  for (; p + each <= Math.min(o + n, b.length) && out.length < max; p += each) out.push(show(v, p, le, t));
  return out.join(', ') + (p < o + n && out.length ? ', …' : '');
}
/** Value type names to the short names peek() knows. */
const short = (type: number) => VALUE[type]![0].replace('UINT', 'U').replace('INT', 'I').replace('FLOAT', 'F');

interface Tensor { name: string; dims: number[]; type: number; o: number; n: number; info: number }

/** Reads GGUF numbers: counts and lengths take 8 bytes, 4 in version 1. */
class File {
  r: Reader;
  L: number;
  constructor(public b: Uint8Array, public B: Builder, public le: boolean, public W: 4 | 8) {
    this.r = reader(b, le);
    this.L = b.length;
  }
  has(o: number, n: number) { return o + n <= this.L; }
  num(o: number) { return this.W === 4 ? this.r.u32(o) : Number(this.r.big(o)); }
  exact(o: number) { return String(this.W === 4 ? this.r.u32(o) : this.r.big(o)); }
  /** Text for showing; a field shows 160 characters, so no more than that is decoded. */
  text(o: number, n: number) { return this.r.utf(o, Math.min(n, 800)); }
  /** The file ends in a field that begins at p. */
  cut(p: number): -1 {
    if (p < this.L) this.B.add(p, this.L - p, 'dat', this.B.t('Cut field', 'Yarım kalmış alan'), by(this.L - p));
    this.B.short(this.L);
    return -1;
  }
  /** What follows cannot be found: the size of the value before it is unknown. */
  lost(p: number): -1 {
    if (p < this.L) this.B.add(p, this.L - p, 'dat', this.B.t('Not readable from here', 'Buradan sonrası okunamıyor'), by(this.L - p), this.B.t('The place of what follows depends on the value before it, and that value is not valid.', 'Sonrasının yeri önceki değere bağlıdır; o değer ise geçerli değil.'));
    return -1;
  }
  /** Length and text of a string; returns the offset after it, or -1. */
  string(p: number, len: string, name: string, desc = '') {
    const { B, W } = this;
    if (!this.has(p, W)) return this.cut(p);
    const n = this.num(p);
    B.add(p, W, 'len', len, this.exact(p) + ' byte');
    p += W;
    if (!this.has(p, n)) {
      B.bad(true);
      if (p < this.L) B.add(p, this.L - p, 'str', name, this.text(p, this.L - p), desc);
      B.short(this.L);
      return -1;
    }
    if (n) B.add(p, n, 'str', name, this.text(p, n), desc);
    return p + n;
  }
  /** Offset after a value that gets no field, or -1 when it does not end in the file. */
  skip(type: number, p: number, depth = 0): number {
    const s = VALUE[type]?.[1];
    if (s === undefined || depth > 8) return -1;
    if (s) return this.has(p, s) ? p + s : -1;
    if (type === STRING) {
      if (!this.has(p, this.W)) return -1;
      const z = p + this.W + this.num(p);
      return z <= this.L ? z : -1;
    }
    if (!this.has(p, 4 + this.W)) return -1;
    const [el, n] = [this.r.u32(p), this.num(p + 4)];
    p += 4 + this.W;
    const each = VALUE[el]?.[1];
    if (each) return this.has(p, n * each) ? p + n * each : -1;
    for (let i = 0; i < n && p >= 0; i++) p = this.skip(el, p, depth + 1);
    return p;
  }
}

/** Fields of one value; returns the offset after it, or -1 when reading cannot go on. */
function value(f: File, type: number, p: number, key: string, desc: string): number {
  const { b, B, r } = f;
  const { t } = B;
  const name = t('Value', 'Değer');
  const s = VALUE[type]![1];
  if (s) {
    if (!f.has(p, s)) return f.cut(p);
    const v = peek(t, b, p, s, short(type), f.le);
    const file = key === 'general.file_type' && type === UINT32 ? FILE_TYPE[r.u32(p)] : undefined;
    B.add(p, s, 'hdr', name, v + (file ? ` · ${t('mostly', 'çoğunlukla')} ${file}` : ''), desc);
    if (type === BOOL && b[p]! > 1) B.bad('warn');
    return p + s;
  }
  if (type === STRING) return f.string(p, t('Length', 'Uzunluk'), name, desc);
  // array: element type, number of elements, elements
  if (!f.has(p, 4 + f.W)) return f.cut(p);
  const el = r.u32(p);
  const n = f.num(p + 4);
  B.add(p, 4, 'hdr', t('Element type', 'Öğe türü'), `${el} · ${VALUE[el]?.[0] ?? '?'}`, t('Type of every element; the numbers are those of the value types.', 'Bütün öğelerin türü; sayılar değer türlerininkilerdir.'));
  if (!VALUE[el]) B.bad('error');
  B.add(p + 4, f.W, 'len', t('Number of elements', 'Öğe sayısı'), f.exact(p + 4), t('Elements, not bytes.', 'Öğe sayısı; byte değil.'));
  p += 4 + f.W;
  if (!VALUE[el]) return f.lost(p);
  const each = VALUE[el]![1];
  if (each) {
    if (!f.has(p, n * each)) B.bad(true);
    if (n && p < f.L) B.add(p, Math.min(n * each, f.L - p), 'dat', t('Values', 'Değerler'), peek(t, b, p, n * each, short(el), f.le, 12), desc);
    if (f.has(p, n * each)) return p + n * each;
    B.short(f.L);
    return -1;
  }
  if (el === ARRAY) {
    B.bad('warn');
    const from = p;
    for (let i = 0; i < n && p >= 0; i++) p = f.skip(ARRAY, p);
    B.add(from, (p < 0 ? f.L : p) - from, 'dat', t('Nested arrays', 'İç içe diziler'), String(count(t, n)), t('Arrays in an array. The specification allows them; the reader of llama.cpp does not.', 'Dizi içinde diziler. Belirtim buna izin verir, llama.cpp’nin okuyucusu vermez.'));
    if (p < 0) B.bad(true), B.short(f.L);
    return p;
  }
  let i = 0;
  for (; i < n && i < MAX_STRINGS; i++) if ((p = f.string(p, t(`Length of [${i}]`, `[${i}] uzunluğu`), `[${i}]`, i ? '' : desc)) < 0) return -1;
  if (i < n) {
    const from = p;
    for (; i < n && p >= 0; i++) p = f.skip(STRING, p);
    const z = p < 0 ? f.L : p;
    if (z > from) B.add(from, z - from, 'str', t('More strings', 'Diğer string’ler'), p < 0 ? by(z - from) : `${by(z - from)} · ` + t(`${count(t, n - MAX_STRINGS)} strings, [${MAX_STRINGS}] to [${n - 1}]`, `${count(t, n - MAX_STRINGS)} string, [${MAX_STRINGS}] ile [${n - 1}] arası`), t('Each one is a length and its text, as above.', 'Her biri yukarıdakiler gibi bir uzunluk ve metindir.'));
    if (p < 0) B.short(f.L);
  }
  return p;
}

const label = (s: string) => (s.length > 80 ? s.slice(0, 80) + '…' : s);

export function gguf(b: Uint8Array, B: Builder) {
  const { t } = B;
  const L = b.length;
  B.group(t('GGUF header', 'GGUF başlığı'));
  B.add(0, 4, 'sig', t('Magic', 'Sihirli değer'), 'GGUF', t('The same four letters in both byte orders.', 'İki byte sıralamasında da aynı dört harf.'));
  if (L < 8) {
    new File(b, B, true, 8).cut(4);
    return;
  }
  const first = reader(b, true).u32(4);
  // the version is small, so only a big-endian file has zeros in its first two bytes (gguf.cpp makes the same test)
  const le = !first || (first & 0xffff) !== 0;
  const ver = reader(b, le).u32(4);
  const f = new File(b, B, le, ver === 1 ? 4 : 8);
  const { r, W } = f;
  B.add(4, 4, 'hdr', t('Version', 'Sürüm'), `${ver} · ${le ? 'little-endian' : 'big-endian'}` + (ver === 1 ? t(' · no longer read by llama.cpp', ' · llama.cpp artık okumuyor') : ver < 1 || ver > 3 ? t(' · unknown version', ' · bilinmeyen sürüm') : ''),
    t('1: counts and lengths take 32 bits. 2: they take 64 bits. 3: the file may be big-endian. Nothing says which byte order is used; it shows in this number.', '1: sayılar ve uzunluklar 32 bit. 2: 64 bit. 3: dosya big-endian olabilir. Byte sırasını söyleyen bir alan yoktur; bu sayıdan anlaşılır.'));
  if (ver < 1 || ver > 3) B.bad('error');
  else if (ver === 1) B.bad('warn');
  if (!f.has(8, 2 * W)) return void f.cut(8);
  const [nt, nk] = [f.num(8), f.num(8 + W)];
  B.add(8, W, 'len', t('Number of tensors', 'Tensör sayısı'), f.exact(8), t('Arrays of numbers stored in the file: the weights of the model.', 'Dosyada saklanan sayı dizileri: modelin ağırlıkları.'));
  if (nt * (W * 2 + 16) > L) B.bad(true);
  B.add(8 + W, W, 'len', t('Number of metadata pairs', 'Meta veri çifti sayısı'), f.exact(8 + W), t('Key and value pairs that follow at once.', 'Hemen ardından gelen anahtar ve değer çiftleri.'));
  if (nk * (W + 5) > L) B.bad(true);

  // metadata
  const D = KEYS(t);
  const facts: Record<string, string> = {};
  const seen = new Set<string>();
  let align = 32;
  let p = 8 + 2 * W;
  let vocab: { o: number; n: number; end: number } | null = null;
  const kv0 = p;
  for (let i = 0; i < nk; i++) {
    if (i >= MAX_KV) {
      B.partial(t(`Only the first ${MAX_KV.toLocaleString('en')} metadata pairs are mapped.`, `Yalnızca ilk ${MAX_KV.toLocaleString('tr')} meta veri çifti eşlendi.`));
      return;
    }
    const n = f.has(p, W) ? f.num(p) : 0;
    const whole = f.has(p, W + n);
    const key = whole ? f.text(p + W, n) : '';
    B.group(label(key) || t(`Metadata pair ${i + 1}`, `${i + 1}. meta veri çifti`));
    const pair = p;
    const q = f.string(p, t('Key length', 'Anahtar uzunluğu'), t('Key', 'Anahtar'));
    if (q < 0) return;
    // llama.cpp refuses a key with a zero byte in it
    if (!n || seen.has(key) || b.subarray(p + W, q).includes(0)) B.bad('error');
    seen.add(key);
    if (!f.has(q, 4)) return void f.cut(q);
    const type = r.u32(q);
    B.add(q, 4, 'hdr', t('Value type', 'Değer türü'), `${type} · ${VALUE[type]?.[0] ?? '?'}`, t('0-5 and 10-11 integers, 6 and 12 floats, 7 BOOL, 8 STRING, 9 ARRAY.', '0-5 ile 10-11 tam sayı, 6 ile 12 kayan nokta, 7 BOOL, 8 STRING, 9 ARRAY.'));
    if (!VALUE[type]) {
      B.bad('error');
      return void f.lost(q + 4);
    }
    p = value(f, type, q + 4, key, D.find(([k]) => key.endsWith(k))?.[1] ?? '');
    if (p < 0) return;
    if (key === 'general.alignment') {
      const x = type === UINT32 ? r.u32(q + 4) : 0;
      if (!x || x & (x - 1)) B.bad('error');
      else align = x;
    } else if (key === 'general.architecture' && type === STRING) facts.arch = f.text(q + 4 + W, Math.min(60, f.num(q + 4)));
    else if (key === 'general.file_type' && type === UINT32) facts.type = FILE_TYPE[r.u32(q + 4)] ?? '';
    else if (key === 'tokenizer.ggml.tokens' && type === ARRAY) vocab = { o: pair, n: f.num(q + 8), end: p };
  }
  const kvEnd = p;

  // tensor records
  const list: Tensor[] = [];
  const names = new Set<string>();
  let expect = 0;
  let from = 0;
  /** Records without fields of their own that have something wrong. */
  let faulty = 0;
  for (let i = 0; i < nt; i++) {
    if (i >= READ_TENSORS) {
      B.add(from, p - from, 'dat', t('More tensor records', 'Diğer tensör kayıtları'), by(p - from));
      B.partial(t(`Only the first ${READ_TENSORS.toLocaleString('en')} tensors are read.`, `Yalnızca ilk ${READ_TENSORS.toLocaleString('tr')} tensör okundu.`));
      return;
    }
    const show = i < MAX_INFOS;
    if (i === MAX_INFOS) from = p;
    // records past the shown ones are walked without fields; one that does not fit is shown after all, to say why
    const n = f.has(p, W) ? f.num(p) : 0;
    const nd = f.has(p, W + n + 4) ? r.u32(p + W + n) : 0;
    const fits = f.has(p, W + n + 4) && nd <= MAX_DIMS && f.has(p, W + n + 4 + nd * W + 12);
    const name = f.has(p, W + n) ? f.text(p + W, n) : '';
    const info = p;
    const twice = names.has(name);
    const nul = f.has(p, W + n) && b.subarray(p + W, p + W + n).includes(0);
    if (!show && !fits && from < p) B.add(from, p - from, 'dat', t('More tensor records', 'Diğer tensör kayıtları'), by(p - from));
    if (show || !fits) {
      B.group(name ? t(`Tensor: ${label(name)}`, `Tensör: ${label(name)}`) : t(`Tensor ${i + 1}`, `${i + 1}. tensör`));
      if (f.string(p, t('Name length', 'Ad uzunluğu'), t('Name', 'Ad'), name.startsWith('blk.') ? t('The number after blk. is the layer.', 'blk. ifadesinden sonraki sayı katmandır.') : '') < 0) return;
      if (n >= 64 || twice || nul) B.bad(n > 64 || twice || nul ? 'error' : 'warn');
    }
    names.add(name);
    p += W + n;
    if (!f.has(p, 4)) return void f.cut(p);
    if (show || !fits) {
      B.add(p, 4, 'len', t('Number of dimensions', 'Boyut sayısı'), nd, t('At most 4.', 'En çok 4.'));
      if (nd > 4) B.bad('error');
    }
    if (nd > MAX_DIMS) return void f.lost(p + 4);
    p += 4;
    if (!f.has(p, nd * W)) return void f.cut(p);
    const dims = Array.from({ length: nd }, (_, k) => f.num(p + k * W));
    const items = dims.reduce((a, x) => a * x, 1);
    if (show && nd) B.add(p, nd * W, 'len', t('Dimensions', 'Boyutlar'), dims.map((_, k) => f.exact(p + k * W)).join(' × '), t('The first number is the length of a row, whose weights lie side by side. PyTorch writes the same shape the other way round.', 'İlk sayı, ağırlıkları yan yana duran bir satırın uzunluğudur. PyTorch aynı şekli ters sırayla yazar.'));
    p += nd * W;
    if (!f.has(p, 12)) return void f.cut(p);
    const type = r.u32(p);
    const known = TYPES[type];
    const row = dims[0] ?? 1;
    const bad = !known || row % known[1] !== 0 || !Number.isSafeInteger(items);
    const stored = known && !bad ? (items / known[1]) * known[2] : -1;
    if (show) {
      B.add(p, 4, 'hdr', t('Type', 'Tür'), `${type} · ` + (known ? known[0] + (row % known[1] ? t(` · a row of ${count(t, row)} does not fill blocks of ${known[1]}`, ` · ${count(t, row)} ağırlıklık satır, ${known[1]} ağırlıklık blokları doldurmuyor`) : '') : (REMOVED[type] ? REMOVED[type] + t(' · removed from ggml', ' · ggml’den çıkarıldı') : t('unknown type', 'bilinmeyen tür'))), known ? about(t, type) : '');
      if (bad) B.bad('error');
    }
    p += 4;
    const off = Number(r.big(p));
    const wrong = off % align !== 0 || (expect >= 0 && off !== expect);
    if (show) {
      const why = off % align ? t(` · not a multiple of ${align}`, ` · ${align} sayısının katı değil`) : wrong ? t(` · ${count(t, expect)} expected`, ` · ${count(t, expect)} bekleniyordu`) : '';
      B.add(p, 8, 'len', t('Offset', 'Ofset'), r.big(p) + why, t(`From the start of the tensor data, a multiple of the alignment (${align}). Tensors follow each other in the order of this list.`, `Tensör verisinin başından itibaren; hizalamanın (${align}) katıdır. Tensörler bu listedeki sırayla art arda gelir.`));
      if (wrong) B.bad('error');
    } else if (bad || wrong || twice || nul || n > 64 || nd > 4) faulty++;
    p += 8;
    list.push({ name, dims, type, o: off, n: stored, info });
    // go on from the stated place, so that one wrong offset is reported once
    expect = stored < 0 ? -1 : off + Math.ceil(stored / align) * align;
  }
  if (nt > MAX_INFOS) {
    B.group(t('More tensors', 'Diğer tensörler'));
    B.add(from, p - from, 'dat', t('More tensor records', 'Diğer tensör kayıtları'), `${by(p - from)} · ` + t(`${count(t, nt - MAX_INFOS)} tensors`, `${count(t, nt - MAX_INFOS)} tensör`) + (faulty ? t(` · ${count(t, faulty)} not valid`, ` · ${count(t, faulty)} geçersiz`) : ''), t('Each one is a record as above; their offsets and sizes are used below.', 'Her biri yukarıdakiler gibi bir kayıttır; ofset ve boyutları aşağıda kullanılır.'));
    if (faulty) B.bad('error');
  }

  // padding and data
  const start = Math.ceil(p / align) * align;
  if (start > p && p < L) {
    B.group(t('Alignment', 'Hizalama'));
    padding(f, p, start, align);
  }
  if (list.length && start > L) B.short(L, false);
  const total = list.reduce((a, x) => a + x.dims.reduce((c, d) => c * d, 1), 0);
  data(f, list, start, align);
  tour(f, { nt, nk, kv0, kvEnd, p, start, align, list, vocab, facts, total, ver });
}

function padding(f: File, p: number, z: number, align: number) {
  const { b, B } = f;
  const { t } = B;
  const e = Math.min(z, f.L);
  let i = p;
  while (i < e && !b[i]) i++;
  B.add(p, z - p, 'dat', t('Padding', 'Dolgu'), by(z - p) + (i < e ? t(' · not zero', ' · sıfır değil') : ''), t(`Zeros up to the next multiple of ${align}.`, `${align} sayısının sonraki katına kadar sıfırlar.`));
  if (i < e) B.bad('warn');
}

/** The weights, one field per tensor in file order, with the padding between them. */
function data(f: File, list: Tensor[], start: number, align: number) {
  const { b, B, L } = f;
  const { t } = B;
  let end = start;
  const sorted = list.filter((x) => x.n).sort((x, y) => x.o - y.o);
  if (sorted.length || start < L) B.group(t('Tensor data', 'Tensör verisi'));
  let rows = 0;
  let from = -1;
  for (let i = 0; i < sorted.length; i++) {
    const x = sorted[i]!;
    const o = start + x.o;
    if (o >= L) {
      B.short(L);
      break;
    }
    // a tensor of unknown size reaches the next one
    const n = x.n > 0 ? x.n : start + (sorted[i + 1]?.o ?? L - start) - o;
    if (o < end || n <= 0) continue; // over an earlier tensor: its record says so
    if (rows < MAX_ROWS) {
      if (o > end && o - end < align) padding(f, end, o, align);
      else if (o > end) B.add(end, o - end, 'dat', t('Hole', 'Delik'), by(o - end), t('No tensor uses these bytes.', 'Bu byte’ları hiçbir tensör kullanmıyor.'));
      const type = TYPES[x.type]?.[0] ?? '?';
      const some = peek(t, b, o, n, type, f.le);
      B.add(o, n, 'dat', label(x.name) || t('Tensor', 'Tensör'), `${by(n)} · ${type} ${x.dims.join('×') || t('scalar', 'skaler')}${some ? ' · ' + some : ''}`, x.n > 0 ? sum(t, x) : t('The type is not valid, so the size is not known.', 'Tür geçerli olmadığından boyut bilinmiyor.'));
      rows++;
    } else if (from < 0) from = end;
    end = o + n;
  }
  if (from >= 0) B.add(from, Math.min(end, L) - from, 'dat', t('More tensors', 'Diğer tensörler'), `${by(Math.min(end, L) - from)} · ` + t(`${count(t, sorted.length - rows)} tensors`, `${count(t, sorted.length - rows)} tensör`));
  if (end > L) return void B.short(L);
  if (!list.length && start >= L) return;
  const z = Math.ceil((end - start) / align) * align + start;
  if (z > end && list.length) {
    if (end < L) padding(f, end, Math.min(z, L), align);
    // the last tensor is whole; only the zeros after it are missing
    if (z > L) B.short(L, true);
  }
  if (z < L) {
    B.group(t('Trailing data', 'Sondaki veri'));
    B.add(z, L - z, 'dat', t('Trailing data', 'Sondaki veri'), by(L - z), t('No tensor points here.', 'Hiçbir tensör burayı göstermiyor.'));
    B.trailing();
  }
}

/** The size of a tensor worked out in words. */
function sum(t: T, x: Tensor) {
  const [, per, n] = TYPES[x.type]!;
  const items = x.dims.reduce((a, d) => a * d, 1);
  return per === 1
    ? t(`${count(t, items)} weights × ${n} bytes = ${size(t, x.n)}.`, `${count(t, items)} ağırlık × ${n} byte = ${size(t, x.n)}.`)
    : t(`${count(t, items)} weights ÷ ${per} = ${count(t, items / per)} blocks; × ${n} bytes = ${size(t, x.n)}.`, `${count(t, items)} ağırlık ÷ ${per} = ${count(t, items / per)} blok; × ${n} byte = ${size(t, x.n)}.`);
}

interface Found { nt: number; nk: number; kv0: number; kvEnd: number; p: number; start: number; align: number; list: Tensor[]; vocab: { o: number; n: number; end: number } | null; facts: Record<string, string>; total: number; ver: number }

function tour(f: File, x: Found) {
  const { B, L, W } = f;
  const { t } = B;
  B.step(0, 8, t(`Check the four letters GGUF and read version ${x.ver}. The number makes sense when read ${f.le ? 'little-endian' : 'big-endian'}, so the whole file is read that way.`, `GGUF harflerini denetle ve sürümü oku: ${x.ver}. Sayı ${f.le ? 'little-endian' : 'big-endian'} okununca anlamlı; bütün dosya böyle okunur.`));
  B.step(8, 2 * W, t(`Read two counts: ${count(t, x.nt)} tensors and ${count(t, x.nk)} metadata pairs.`, `İki sayıyı oku: ${count(t, x.nt)} tensör ve ${count(t, x.nk)} meta veri çifti.`));
  if (x.nk) B.step(x.kv0, x.kvEnd - x.kv0, t(`Read the pairs one after another: key, type, value. There is no table of their places, so each must be read to find the next.${x.facts.arch ? ` The architecture is “${x.facts.arch}”.` : ''}${x.facts.type ? ` The file type is ${x.facts.type}.` : ''}`, `Çiftleri art arda oku: anahtar, tür, değer. Yerlerini gösteren bir tablo yoktur; sonrakini bulmak için her birini okumak gerekir.${x.facts.arch ? ` Mimari: “${x.facts.arch}”.` : ''}${x.facts.type ? ` Dosya türü: ${x.facts.type}.` : ''}`));
  if (x.vocab) B.step(x.vocab.o, x.vocab.end - x.vocab.o, t(`One of the pairs is the vocabulary: ${count(t, x.vocab.n)} tokens, each a length and its text.`, `Çiftlerden biri sözcük dağarcığı: ${count(t, x.vocab.n)} token; her biri bir uzunluk ve metin.`));
  const a = x.list[0];
  if (!a) return;
  B.step(a.info, (x.list[1]?.info ?? x.p) - a.info, t(`Read the tensor records. The first is “${label(a.name)}”: ${a.dims.map((d) => count(t, d)).join(' × ')}, type ${TYPES[a.type]?.[0] ?? '?'}, at offset ${count(t, a.o)} of the data.`, `Tensör kayıtlarını oku. İlki “${label(a.name)}”: ${a.dims.map((d) => count(t, d)).join(' × ')}, türü ${TYPES[a.type]?.[0] ?? '?'}, verinin ${count(t, a.o)} ofsetinde.`));
  if (x.start <= L) B.step(x.p < x.start ? x.p : x.start, Math.max(1, x.start - x.p), t(`The records end at ${hx(x.p)}. Round up to a multiple of ${x.align}: the data starts at ${hx(x.start)}. Up to here a program knows everything about the model and has not touched a weight.`, `Kayıtlar ${hx(x.p)} konumunda biter. ${x.align} sayısının katına yuvarla: veri ${hx(x.start)} konumunda başlar. Buraya kadar program model hakkında her şeyi öğrendi ve tek bir ağırlığa dokunmadı.`));
  if (a.n > 0 && x.start + a.o < L) B.step(x.start + a.o, a.n, t(`Take the first tensor: ${sum(t, a)}`, `İlk tensörü al: ${sum(t, a)}`));
  const all = x.list.reduce((n, y) => n + Math.max(0, y.n), 0);
  if (x.total > 0 && Number.isSafeInteger(x.total) && Number.isSafeInteger(all) && x.start < L) {
    const bits = ((all * 8) / x.total).toFixed(2);
    B.step(x.start, L - x.start, t(`All tensors together hold ${count(t, x.total)} weights in ${size(t, all)}: ${bits} bits per weight.`, `Bütün tensörler birlikte ${size(t, all)} içinde ${count(t, x.total)} ağırlık tutar: ağırlık başına ${bits.replace('.', ',')} bit.`));
  }
}
