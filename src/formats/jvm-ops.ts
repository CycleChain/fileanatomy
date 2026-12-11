// JVM bytecode decoder, written from the Java Virtual Machine Specification, chapter 6 (instruction set)
// and §4.10.1 (tableswitch and lookupswitch alignment).
import { by, hx } from '../core/bytes';
import type { T } from '../core/i18n';
import type { Builder } from '../core/model';

/** Operand layouts: b s1, s s2, l local u1, c pool u1, C pool u2, i iinc, j branch s2, J branch s4,
 *  T tableswitch, L lookupswitch, I invokeinterface, D invokedynamic, n newarray, M multianewarray, w wide. */
type Imm = '' | 'b' | 's' | 'l' | 'c' | 'C' | 'i' | 'j' | 'J' | 'T' | 'L' | 'I' | 'D' | 'n' | 'M' | 'w';

export const JVM: [string, Imm][] = [];
const set = (at: number, names: string, imm: Imm = '') => names.trim().split(/\s+/).forEach((n, i) => (JVM[at + i] = [n, imm]));
const n4 = (p: string) => [0, 1, 2, 3].map((i) => `${p}_${i}`).join(' ');
set(0, 'nop aconst_null iconst_m1 iconst_0 iconst_1 iconst_2 iconst_3 iconst_4 iconst_5 lconst_0 lconst_1 fconst_0 fconst_1 fconst_2 dconst_0 dconst_1');
set(16, 'bipush', 'b');
set(17, 'sipush', 's');
set(18, 'ldc', 'c');
set(19, 'ldc_w ldc2_w', 'C');
set(21, 'iload lload fload dload aload', 'l');
set(26, ['iload', 'lload', 'fload', 'dload', 'aload'].map(n4).join(' '));
set(46, 'iaload laload faload daload aaload baload caload saload');
set(54, 'istore lstore fstore dstore astore', 'l');
set(59, ['istore', 'lstore', 'fstore', 'dstore', 'astore'].map(n4).join(' '));
set(79, 'iastore lastore fastore dastore aastore bastore castore sastore pop pop2 dup dup_x1 dup_x2 dup2 dup2_x1 dup2_x2 swap');
set(96, ['add', 'sub', 'mul', 'div', 'rem', 'neg'].flatMap((o) => ['i', 'l', 'f', 'd'].map((p) => p + o)).join(' '));
set(120, 'ishl lshl ishr lshr iushr lushr iand land ior lor ixor lxor');
set(132, 'iinc', 'i');
set(133, 'i2l i2f i2d l2i l2f l2d f2i f2l f2d d2i d2l d2f i2b i2c i2s lcmp fcmpl fcmpg dcmpl dcmpg');
set(153, 'ifeq ifne iflt ifge ifgt ifle if_icmpeq if_icmpne if_icmplt if_icmpge if_icmpgt if_icmple if_acmpeq if_acmpne goto jsr', 'j');
set(169, 'ret', 'l');
set(170, 'tableswitch', 'T');
set(171, 'lookupswitch', 'L');
set(172, 'ireturn lreturn freturn dreturn areturn return');
set(178, 'getstatic putstatic getfield putfield invokevirtual invokespecial invokestatic', 'C');
set(185, 'invokeinterface', 'I');
set(186, 'invokedynamic', 'D');
set(187, 'new', 'C');
set(188, 'newarray', 'n');
set(189, 'anewarray', 'C');
set(190, 'arraylength athrow');
set(192, 'checkcast instanceof', 'C');
set(194, 'monitorenter monitorexit');
set(196, 'wide', 'w');
set(197, 'multianewarray', 'M');
set(198, 'ifnull ifnonnull', 'j');
set(200, 'goto_w jsr_w', 'J');

const ATYPE: Record<number, string> = { 4: 'boolean', 5: 'char', 6: 'float', 7: 'double', 8: 'byte', 9: 'short', 10: 'int', 11: 'long' };

const exact = (t: T): Record<string, string> => ({
  nop: t('Does nothing.', 'Hiçbir şey yapmaz.'),
  aconst_null: t('Pushes null.', 'null koyar.'),
  bipush: t('Pushes a byte, sign-extended to int.', 'Bir byte’ı int’e işaretle genişletip koyar.'),
  sipush: t('Pushes a short, sign-extended to int.', 'Bir short’u int’e işaretle genişletip koyar.'),
  ldc: t('Pushes an int, float, String, Class or other constant from the pool.', 'Havuzdan bir int, float, String, Class ya da başka bir sabit koyar.'),
  ldc_w: t('Like ldc, with a two-byte pool index.', 'ldc gibi; havuz indeksi iki byte.'),
  ldc2_w: t('Pushes a long or double constant from the pool.', 'Havuzdan bir long ya da double sabiti koyar.'),
  pop: t('Discards the top stack word.', 'Yığının üstündeki değeri atar.'),
  pop2: t('Discards the top two words (one long or double).', 'Üstteki iki kelimeyi (bir long ya da double) atar.'),
  dup: t('Duplicates the top value.', 'Üstteki değeri çoğaltır.'),
  dup_x1: t('Duplicates the top value and puts the copy two values down.', 'Üstteki değeri çoğaltıp kopyayı iki değer aşağı koyar.'),
  dup_x2: t('Duplicates the top value and puts the copy three words down.', 'Üstteki değeri çoğaltıp kopyayı üç kelime aşağı koyar.'),
  dup2: t('Duplicates the top two words.', 'Üstteki iki kelimeyi çoğaltır.'),
  dup2_x1: t('Duplicates the top two words and puts them below the third.', 'Üstteki iki kelimeyi çoğaltıp üçüncünün altına koyar.'),
  dup2_x2: t('Duplicates the top two words and puts them below the fourth.', 'Üstteki iki kelimeyi çoğaltıp dördüncünün altına koyar.'),
  swap: t('Swaps the top two values.', 'Üstteki iki değerin yerini değiştirir.'),
  iinc: t('Adds a signed constant to an int local variable in place.', 'Bir int yerel değişkene yerinde işaretli bir sabit ekler.'),
  lcmp: t('Compares two longs; pushes −1, 0 or 1.', 'İki long’u karşılaştırır; −1, 0 ya da 1 koyar.'),
  fcmpl: t('Compares two floats; NaN gives −1.', 'İki float’u karşılaştırır; NaN −1 verir.'),
  fcmpg: t('Compares two floats; NaN gives 1.', 'İki float’u karşılaştırır; NaN 1 verir.'),
  dcmpl: t('Compares two doubles; NaN gives −1.', 'İki double’ı karşılaştırır; NaN −1 verir.'),
  dcmpg: t('Compares two doubles; NaN gives 1.', 'İki double’ı karşılaştırır; NaN 1 verir.'),
  goto: t('Jumps to the target pc.', 'Hedef pc’ye atlar.'),
  goto_w: t('Jumps to the target pc (four-byte offset).', 'Hedef pc’ye atlar (dört byte’lık ofset).'),
  jsr: t('Jumps to a subroutine, pushing the return address (old compilers, before Java 6).', 'Dönüş adresini koyup bir alt yordama atlar (Java 6 öncesi derleyiciler).'),
  jsr_w: t('jsr with a four-byte offset.', 'Dört byte’lık ofsetli jsr.'),
  ret: t('Returns from a jsr subroutine to the address in a local variable.', 'Bir yerel değişkendeki adrese, jsr alt yordamından döner.'),
  tableswitch: t('Pops an int and jumps through a dense table of targets indexed from low to high.', 'Bir int alır; low’dan high’a indekslenen sık bir hedef tablosu üzerinden atlar.'),
  lookupswitch: t('Pops an int and jumps to the target of the matching key, or to the default.', 'Bir int alır; eşleşen anahtarın hedefine, yoksa varsayılana atlar.'),
  return: t('Returns void from the method.', 'Metottan void döner.'),
  getstatic: t('Pushes the value of a static field.', 'Statik bir alanın değerini koyar.'),
  putstatic: t('Pops a value into a static field.', 'Bir değeri statik bir alana yazar.'),
  getfield: t('Pops an object and pushes the value of its field.', 'Bir nesne alır, alanının değerini koyar.'),
  putfield: t('Pops an object and a value and stores the value in its field.', 'Bir nesne ve değer alır, değeri alanına yazar.'),
  invokevirtual: t('Calls an instance method, chosen by the runtime class of the object.', 'Nesnenin çalışma anındaki sınıfına göre seçilen bir örnek metodunu çağırır.'),
  invokespecial: t('Calls a constructor, a private method or a superclass method directly.', 'Bir yapıcıyı, private metodu ya da üst sınıf metodunu doğrudan çağırır.'),
  invokestatic: t('Calls a static method.', 'Statik bir metodu çağırır.'),
  invokeinterface: t('Calls an interface method; the count is the argument size in words, kept for old verifiers.', 'Bir arayüz metodunu çağırır; sayı, eski doğrulayıcılar için kelime cinsinden argüman boyutudur.'),
  invokedynamic: t('Calls through a call site linked once by a bootstrap method (lambdas, string concatenation).', 'Bir bootstrap metodunun bir kez bağladığı çağrı noktası üzerinden çağırır (lambda’lar, string birleştirme).'),
  new: t('Allocates an object of a class; a constructor call follows.', 'Bir sınıftan nesne ayırır; ardından yapıcı çağrısı gelir.'),
  newarray: t('Allocates an array of a primitive type.', 'İlkel türden bir dizi ayırır.'),
  anewarray: t('Allocates an array of references.', 'Referans dizisi ayırır.'),
  multianewarray: t('Allocates a multi-dimensional array; the count says how many dimensions come from the stack.', 'Çok boyutlu dizi ayırır; sayı, kaç boyutun yığından geldiğini söyler.'),
  arraylength: t('Pushes the length of an array.', 'Bir dizinin uzunluğunu koyar.'),
  athrow: t('Throws the exception object on the stack.', 'Yığındaki istisna nesnesini fırlatır.'),
  checkcast: t('Checks that the object is of the type, else throws ClassCastException.', 'Nesnenin o türden olduğunu denetler; değilse ClassCastException fırlatır.'),
  instanceof: t('Pushes 1 if the object is of the type, else 0.', 'Nesne o türdense 1, değilse 0 koyar.'),
  monitorenter: t('Takes the lock of an object (synchronized).', 'Bir nesnenin kilidini alır (synchronized).'),
  monitorexit: t('Releases the lock of an object.', 'Bir nesnenin kilidini bırakır.'),
  ifnull: t('Jumps if the reference is null.', 'Referans null ise atlar.'),
  ifnonnull: t('Jumps if the reference is not null.', 'Referans null değilse atlar.'),
});
const TYPE: Record<string, [string, string]> = { i: ['int', 'int'], l: ['long', 'long'], f: ['float', 'float'], d: ['double', 'double'], a: ['reference', 'referans'], b: ['byte or boolean', 'byte ya da boolean'], c: ['char', 'char'], s: ['short', 'short'] };
const OPW: Record<string, [string, string]> = {
  add: ['Adds the top two values.', 'Üstteki iki değeri toplar.'],
  sub: ['Subtracts the top value from the one below.', 'Üstteki değeri alttakinden çıkarır.'],
  mul: ['Multiplies the top two values.', 'Üstteki iki değeri çarpar.'],
  div: ['Divides; integer division by zero throws ArithmeticException.', 'Böler; tamsayıda sıfıra bölme ArithmeticException fırlatır.'],
  rem: ['Remainder of division.', 'Bölümden kalan.'],
  neg: ['Negates the value.', 'Değerin işaretini çevirir.'],
  shl: ['Shifts left.', 'Sola kaydırır.'],
  shr: ['Shifts right, keeping the sign.', 'İşareti koruyarak sağa kaydırır.'],
  ushr: ['Shifts right, filling with zeros.', 'Sıfırla doldurarak sağa kaydırır.'],
  and: ['Bitwise AND.', 'Bit düzeyinde VE.'],
  or: ['Bitwise OR.', 'Bit düzeyinde VEYA.'],
  xor: ['Bitwise exclusive OR.', 'Bit düzeyinde ÖZEL VEYA.'],
  load: ['Pushes a local variable.', 'Bir yerel değişkeni koyar.'],
  store: ['Pops a value into a local variable.', 'Bir değeri yerel değişkene yazar.'],
  aload: ['Pops an array and an index; pushes the element.', 'Bir dizi ve indeks alır; öğeyi koyar.'],
  astore: ['Pops an array, an index and a value; stores the element.', 'Bir dizi, indeks ve değer alır; öğeyi yazar.'],
  return: ['Returns the top value from the method.', 'Üstteki değeri metottan döndürür.'],
  const: ['Pushes a constant.', 'Bir sabit koyar.'],
};
const COND: Record<string, [string, string]> = { eq: ['equal', 'eşitse'], ne: ['not equal', 'eşit değilse'], lt: ['less', 'küçükse'], ge: ['greater or equal', 'büyük ya da eşitse'], gt: ['greater', 'büyükse'], le: ['less or equal', 'küçük ya da eşitse'] };

function describe(mn: string, t: T, EX: Record<string, string>): string {
  if (EX[mn]) return EX[mn]!;
  let m = /^if_([ia])cmp(\w\w)$/.exec(mn);
  if (m) return t(`Pops two ${m[1] === 'i' ? 'ints' : 'references'}; jumps if the first is ${COND[m[2]!]![0]} to the second.`, `İki ${m[1] === 'i' ? 'int' : 'referans'} alır; ilki ikinciye ${COND[m[2]!]![1]} atlar.`);
  if ((m = /^if(\w\w)$/.exec(mn))) return t(`Pops an int; jumps if it is ${COND[m[1]!]![0]} to zero.`, `Bir int alır; sıfıra ${COND[m[1]!]![1]} atlar.`);
  if ((m = /^([ilfd])2([ilfdbcs])$/.exec(mn))) return t(`Converts ${TYPE[m[1]!]![0]} to ${TYPE[m[2]!]![0]}.`, `${TYPE[m[1]!]![1]} değerini ${TYPE[m[2]!]![1]} türüne çevirir.`);
  if ((m = /^([ilfdabcs])(aload|astore|const|load|store|return|add|sub|mul|div|rem|neg|shl|shr|ushr|and|or|xor)(?:_(m1|\d))?$/.exec(mn))) {
    const w = OPW[m[2]!]!;
    const ty = TYPE[m[1]!]!;
    const k = m[3] === undefined ? '' : m[2] === 'const' ? ' ' + (m[3] === 'm1' ? '−1' : m[3]) : ' ' + t(`(slot ${m[3]})`, `(yuva ${m[3]})`);
    return `${t(ty[0], ty[1])}: ${t(w[0], w[1])}${k}`;
  }
  return t('JVM instruction.', 'JVM komutu.');
}

/** Decodes `len` bytes of a Code attribute at `o` into one field per instruction (switch tables get one per entry);
 *  `cp` shows a constant-pool entry. Returns how many fields it added. */
export function jvmCode(b: Uint8Array, o: number, len: number, B: Builder, cp: (i: number) => string): number {
  const { t } = B;
  const EX = exact(t);
  const cache = new Map<string, string>();
  const desc = (mn: string) => {
    let d = cache.get(mn);
    if (d === undefined) cache.set(mn, (d = describe(mn, t, EX)));
    return d;
  };
  const z = o + len;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let fields = 0;
  const add = (p: number, n: number, name: string, val: string, d: string, k: 'dat' | 'hdr' = 'dat') => (fields++, B.add(p, n, k, name, val, d));
  const ref = (i: number) => `#${i} ${cp(i)}`;
  let p = o;
  while (p < z) {
    const pc = p - o;
    const op = b[p]!;
    const e = JVM[op];
    // the operand bytes this instruction needs, after the opcode
    const need = (n: number) => p + 1 + n <= z;
    let n = 1;
    let name = '';
    if (e) {
      const [mn, imm] = e;
      name = mn;
      if (imm === 'b' && need(1)) (name += ' ' + dv.getInt8(p + 1)), (n = 2);
      else if (imm === 's' && need(2)) (name += ' ' + dv.getInt16(p + 1)), (n = 3);
      else if ((imm === 'l' || imm === 'n') && need(1)) (name += ' ' + (imm === 'n' ? (ATYPE[b[p + 1]!] ?? '?' + b[p + 1]) : b[p + 1])), (n = 2);
      else if (imm === 'c' && need(1)) (name += ' ' + ref(b[p + 1]!)), (n = 2);
      else if (imm === 'C' && need(2)) (name += ' ' + ref(dv.getUint16(p + 1))), (n = 3);
      else if (imm === 'i' && need(2)) (name += ` ${b[p + 1]}, ${dv.getInt8(p + 2)}`), (n = 3);
      else if (imm === 'j' && need(2)) (name += ' ' + (pc + dv.getInt16(p + 1))), (n = 3);
      else if (imm === 'J' && need(4)) (name += ' ' + (pc + dv.getInt32(p + 1))), (n = 5);
      else if (imm === 'I' && need(4)) (name = `${mn} #${dv.getUint16(p + 1)}, ${b[p + 3]} ${cp(dv.getUint16(p + 1))}`), (n = 5);
      else if (imm === 'D' && need(4)) (name += ' ' + ref(dv.getUint16(p + 1))), (n = 5);
      else if (imm === 'M' && need(3)) (name = `${mn} #${dv.getUint16(p + 1)}, ${b[p + 3]} ${cp(dv.getUint16(p + 1))}`), (n = 4);
      else if (imm === 'w' && need(3)) {
        const w = JVM[b[p + 1]!];
        // wide modifies only local-variable loads, stores, ret (layout l) and iinc (layout i)
        const ok = w && (w[1] === 'l' || w[1] === 'i');
        if (ok && w[1] === 'i' && need(5)) (name = `iinc_w ${dv.getUint16(p + 2)}, ${dv.getInt16(p + 4)}`), (n = 6);
        else if (ok && w[1] === 'l') (name = `${w[0]}_w ${dv.getUint16(p + 2)}`), (n = 4);
        else name = '';
      } else if ((imm === 'T' || imm === 'L') && need(3)) {
        // operands start at the next multiple of four, counted from the start of the code
        const pad = (4 - ((pc + 1) % 4)) % 4;
        let q = p + 1 + pad;
        const T = imm === 'T';
        if (q + (T ? 12 : 8) <= z) {
          const lo = dv.getInt32(q + 4);
          const count = T ? dv.getInt32(q + 8) - lo + 1 : dv.getInt32(q + 4);
          const head = q + (T ? 12 : 8);
          if (count >= 0 && head + count * (T ? 4 : 8) <= z) {
            add(p, 1, mn, 'pc ' + pc, desc(mn));
            if (pad) add(p + 1, pad, t('padding', 'dolgu'), by(pad), t('Zero bytes that align the operands to a multiple of four from the start of the code.', 'İşlenenleri kodun başından itibaren dördün katına hizalayan sıfır byte’lar.'));
            add(q, 4, 'default: ' + (pc + dv.getInt32(q)), '', t('Target pc when no case matches.', 'Hiçbir durum eşleşmezse hedef pc.'));
            if (T) {
              add(q + 4, 4, 'low ' + lo, '', t('Smallest key of the table.', 'Tablonun en küçük anahtarı.'));
              add(q + 8, 4, 'high ' + dv.getInt32(q + 8), '', t('Largest key of the table.', 'Tablonun en büyük anahtarı.'));
            } else add(q + 4, 4, 'npairs ' + count, '', t('Number of key and target pairs, sorted by key.', 'Anahtara göre sıralı anahtar-hedef çifti sayısı.'));
            q = head;
            for (let k = 0; k < count; k++, q += T ? 4 : 8) {
              const key = T ? lo + k : dv.getInt32(q);
              const off = dv.getInt32(T ? q : q + 4);
              add(q, T ? 4 : 8, `case ${key}: ${pc + off}`, '', t('Key and its target pc.', 'Anahtar ve hedef pc’si.'));
            }
            p = q;
            continue;
          }
        }
        name = '';
      } else if (imm) name = '';
    }
    if (!e) {
      // an opcode this decoder does not know is not proof of a broken file, so it is not marked bad
      add(p, z - p, t('Not decoded from ', 'Çözülmedi, başlangıç ') + hx(op), by(z - p), t('Uses an instruction this decoder does not know (a reserved opcode such as breakpoint or impdep, or a newer addition), so the rest of the code is one field. This is not a fault in the file.', 'Bu çözücünün bilmediği bir komut kullanıyor (breakpoint ya da impdep gibi ayrılmış bir işlem kodu ya da daha yeni bir ekleme); bu yüzden kodun geri kalanı tek alan. Bu, dosyada bir hata değildir.'));
      break;
    }
    if (!name) {
      // 'hdr': operands that do not fit are a bad value, not a checksum
      add(p, 1, e[0] + t(' · cannot decode', ' · çözülemedi'), 'pc ' + pc, t('Operands that run past the code or are not valid; decoding of this method stops here.', 'Kodun dışına taşan ya da geçersiz işlenenler; bu metodun çözümü burada durur.'), 'hdr');
      B.bad();
      if (p + 1 < z) add(p + 1, z - p - 1, t('Undecoded bytecode', 'Çözülmemiş bayt kodu'), by(z - p - 1), t('The rest of the code after the instruction that could not be decoded.', 'Çözülemeyen komuttan sonra kodun geri kalanı.'));
      break;
    }
    const mn = name.split(' ')[0]!;
    add(p, n, name, 'pc ' + pc, mn.endsWith('_w') && b[p] === 196 ? t('wide: ', 'wide: ') + desc(mn.slice(0, -2)) + t(' Two-byte local index.', ' İki byte’lık yerel indeks.') : desc(mn));
    p += n;
  }
  return fields;
}
