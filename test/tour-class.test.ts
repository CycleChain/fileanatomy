import { describe, expect, test } from 'bun:test';
import { translator } from '../src/core/i18n';
import { MAX_STEPS, builder } from '../src/core/model';
import { parse } from '../src/formats';
import { javaClass } from '../src/formats/javaClass';
import { readFileSync } from 'node:fs';

const load = (path: string) => new Uint8Array(readFileSync('samples/class/' + path));
/** Runs the parser directly: a class cut before its version no longer matches, but its tour must still hold. */
const tour = (b: Uint8Array, lang: 'en' | 'tr' = 'en') => {
  const B = builder(translator(lang));
  javaClass(b, B);
  return B.done(b).tour ?? [];
};
const at = (b: Uint8Array) => tour(b).map((s) => [s.o, s.n]);
const say = (b: Uint8Array) => tour(b).map((s) => s.say);
const last = (b: Uint8Array) => tour(b).at(-1)!.say;
const A = load('Anatomy.class');
const edit = (f: (c: Uint8Array) => void) => {
  const c = A.slice();
  f(c);
  return c;
};
const HEAD = [[0, 4], [4, 4], [8, 2]];
/** Anatomy up to the fields: the pool walk, the Long, access_flags, the this_class chase, super_class, interfaces. */
const CLASS = [...HEAD, [0xa, 823], [0x162, 9], [0x341, 2], [0x343, 2], [0x3e, 3], [0x46, 10], [0x345, 2], [0x347, 4]];
const METHOD0 = [[0x377, 8], [0x37f, 6], [0x385, 8], [0x38d, 5]];

/** Both languages name the same bytes, inside the file, and the sentences differ and hold no broken value. */
function same(b: Uint8Array) {
  const en = tour(b);
  const tr = tour(b, 'tr');
  expect(en.length).toBeGreaterThan(0);
  expect(en.length).toBeLessThan(MAX_STEPS);
  expect(tr.map((s) => [s.o, s.n])).toEqual(en.map((s) => [s.o, s.n]));
  for (const [i, s] of en.entries()) {
    expect(s.o >= 0 && s.n > 0 && s.o + s.n <= b.length).toBe(true);
    expect(tr[i]!.say).not.toBe(s.say);
    expect(s.say + tr[i]!.say).not.toMatch(/undefined|NaN|\[object|Infinity/);
  }
}

describe('Java class read-order tour', () => {
  test('sample: header, pool walk, the this_class chase, members, the first bytecode, SourceFile, the end', () => {
    expect(parse(A, 'en').tour).toEqual(tour(A));
    expect(at(A)).toEqual([...CLASS, [0x34b, 2], [0x34d, 40], [0x375, 2], ...METHOD0, [0x3a2, 153], [0x43b, 2], [0x43d, 8], [0x453, 16]]);
    const s = say(A);
    expect(s[1]).toContain('major_version 61: version 61.0, the class file version of Java 17');
    expect(s[2]).toContain('66, so the pool holds entries #1 to #65');
    expect(s[3]).toContain('from 0xA to 0x341');
    expect(s[3]).toContain('63 entries fill 65 slots: 36 Utf8, 8 Class');
    expect(s[4]).toContain('Entry #38 at 0x162 is a Long (tag 5), 1234567890123L');
    expect(s[4]).toContain('two slots, #38 and #39, so the next entry is #40');
    expect(s[5]).toContain('0x21 (public super)');
    expect(s[6]).toContain('this_class: #8');
    expect(s[7]).toBe('Entry #8 at 0x3E: tag 7, Class, with name_index #10.');
    expect(s[8]).toContain('Entry #10 at 0x46: tag 1, Utf8, 7 bytes: “Anatomy”');
    expect(s[9]).toContain('#2 → java/lang/Object');
    expect(s[10]).toContain('#33 → java/lang/Runnable');
    expect(s[12]).toContain('3 fields (BIG J, RATIO D, count I)');
    expect(s[14]).toContain('name_index #5 → “<init>”, descriptor_index #6 → “()V”');
    expect(s[15]).toContain('Code (name_index #44), 29 bytes long');
    expect(s[16]).toContain('max_stack 1, max_locals 1 and code_length 5');
    expect(s[17]).toContain('2A aload_0, B7 00 01 invokespecial #1 → java/lang/Object.<init>:()V, B1 return.');
    expect(s[18]).toContain('remaining 2 methods the same way: run ()V, main ([Ljava/lang/String;)V');
    expect(s[19]).toContain('3 (SourceFile, BootstrapMethods, InnerClasses)');
    expect(s[20]).toContain('#50 → “Anatomy.java”');
    expect(s[21]).toContain('ends at 0x463, the end of the file');
    expect(tour(A, 'tr')[8]!.say).toContain('0x46 konumundaki #10 kaydı: etiket 1, Utf8, 7 byte: “Anatomy”');
    same(A);
  });

  test('presets: an enum with three instructions and more, an abstract class with no attributes, a record, an interface', () => {
    const color = load('presets/Color.class');
    expect(at(color)).toEqual([...HEAD, [10, 456], [466, 2], [468, 2], [10, 3], [13, 8], [470, 2], [472, 2], [474, 2], [476, 32], [508, 2], [510, 8], [518, 6], [524, 8], [532, 9], [546, 224], [770, 2], [772, 8]]);
    expect(say(color)[3]).toContain('There is no Long or Double');
    expect(say(color)[16]).toContain('C0 00 12 checkcast #18 → [LColor;, …');
    expect(last(color)).toContain('Signature, and its 2 bytes of data');

    const counter = load('presets/Counter.class');
    expect(at(counter)).toEqual([...HEAD, [10, 136], [146, 2], [148, 2], [62, 3], [70, 10], [150, 2], [152, 2], [154, 2], [156, 16], [172, 2], [174, 8], [182, 6], [188, 8], [196, 5], [205, 51], [256, 2]]);
    expect(last(counter)).toBe('Read attributes_count at 0x100: 0. The class ends at 0x102, the end of the file.');

    const point = load('presets/Point.class');
    expect(at(point)).toEqual([...HEAD, [10, 703], [713, 2], [715, 2], [62, 3], [70, 8], [717, 2], [719, 2], [721, 2], [723, 16], [739, 2], [741, 8], [749, 6], [755, 8], [763, 5], [797, 162], [959, 2], [1001, 16]]);
    expect(say(point)[8]).toContain('#2 → java/lang/Record');

    // the first method is abstract: the tour moves on to the first method that has code
    const shape = load('presets/Shape.class');
    expect(at(shape)).toEqual([...HEAD, [10, 95], [105, 2], [107, 2], [21, 3], [24, 8], [109, 2], [111, 2], [113, 2], [115, 2], [117, 8], [125, 8], [133, 6], [139, 8], [147, 3], [154, 2]]);
    const s = say(shape);
    expect(s[4]).toContain('This is an interface.');
    expect(s[10]).toContain('0. The class declares no fields.');
    expect(s[12]).toContain('It has no Code attribute: it is abstract or native');
    expect(s[13]).toContain('Method #1 at 0x7D, label ()Ljava/lang/String;, is the first with a Code attribute');
    expect(s[16]).toContain('12 01 ldc #1 → shape, B0 areturn.');
    for (const b of [color, counter, point, shape]) same(b);
  });

  test('truncated: in the header, in the pool, in this_class, in a field, in a method, in the last attribute', () => {
    const cut = (n: number) => A.slice(0, n);
    expect(at(cut(3))).toEqual([[0, 3]]);
    expect(at(cut(6))).toEqual([[0, 4], [4, 2]]);
    expect(last(cut(6))).toContain('The file ends at 0x6 inside the version fields');
    expect(at(cut(9))).toEqual([[0, 4], [4, 4], [8, 1]]);
    expect(at(cut(0x100))).toEqual([...HEAD, [10, 239], [249, 7]]);
    expect(last(cut(0x100))).toContain('ends at 0x100 inside pool entry #27');
    expect(at(cut(0x343))).toEqual([...HEAD, [10, 823], [354, 9], [833, 2], [834, 1]]);
    // a file that ends where a structure starts ends before it, not inside it
    expect(last(cut(0x343))).toContain('ends at 0x343 before this_class');
    expect(tour(cut(0x343), 'tr').at(-1)!.say).toContain('this_class alanından önce bitiyor');
    expect(last(cut(0x344))).toContain('ends at 0x344 inside this_class');
    expect(last(cut(0x377))).toContain('ends at 0x377 before method #0');
    expect(last(cut(0x43d))).toContain('ends at 0x43D before class attribute #0');
    // the first attribute header is cut, so no name is listed
    expect(say(cut(0x440)).at(-2)).toBe('Read attributes_count at 0x43B: 3.');
    expect(at(cut(0x360)).at(-1)).toEqual([861, 3]);
    expect(last(cut(0x360))).toContain('inside field #1');
    expect(at(cut(0x3a0))).toEqual([...CLASS, [0x34b, 2], [0x34d, 40], [0x375, 2], [0x377, 41]]);
    expect(last(cut(0x3a0))).toContain('inside method #0');
    expect(at(cut(0x3c0))).toEqual([...CLASS, [0x34b, 2], [0x34d, 40], [0x375, 2], ...METHOD0, [0x3a2, 30]]);
    expect(last(cut(0x3c0))).toContain('inside method #1');
    expect(at(cut(0x460)).slice(-3)).toEqual([[0x43b, 2], [0x43d, 8], [0x453, 13]]);
    expect(last(cut(0x460))).toContain('inside class attribute #2');
    for (let n = 1; n <= A.length; n++) same(cut(n));
  });

  test('damaged: extra bytes, an undefined pool tag, this_class not a Class, no superclass, preview minor version', () => {
    const tail = new Uint8Array([...A, 1, 2, 3]);
    expect(last(tail)).toContain('ends at 0x463, but 3 bytes follow; the format allows no extra bytes');
    // entry #5 starts at 0x2A; tag 2 is not defined, so its size and everything after it are unknown
    const tag = edit((c) => (c[0x2a] = 2));
    expect(at(tag)).toEqual([...HEAD, [10, 32], [42, 1]]);
    expect(last(tag)).toContain('Entry #5 at 0x2A has tag 2');
    const self = edit((c) => (c[0x344] = 1));
    expect(say(self)[6]).toContain('this_class: #1. It does not point at a Class entry');
    expect(at(self)[7]).toEqual([0x345, 2]);
    expect(say(edit((c) => (c[0x346] = 0)))[9]).toContain('super_class: 0, no superclass');
    expect(say(edit((c) => (c[4] = c[5] = 0xff)))[1]).toContain('minor_version 65535 marks a class that uses preview features');
    for (const b of [tail, tag, self]) same(b);
  });

  test('SourceFile as the last attribute is read, not skipped, and ends the class', () => {
    const src = A.slice(0, 0x445);
    src[0x43c] = 1;
    expect(at(src).slice(-2)).toEqual([[0x43b, 2], [0x43d, 8]]);
    expect(last(src)).toBe('Read SourceFile at 0x43D: sourcefile_index #50 → “Anatomy.java”, the name of the source file the class was compiled from. The class ends at 0x445, the end of the file.');
    expect(tour(src, 'tr').at(-1)!.say).toContain('kaynak dosyanın adı. Sınıf 0x445 konumunda, dosyanın sonunda biter.');
    // sourcefile_index and the last attribute's name pointing at a Class entry
    const odd = edit((c) => (c[0x444] = c[0x454] = 8));
    expect(say(odd).at(-2)).toContain('sourcefile_index #8 is not a Utf8 entry');
    expect(last(odd)).toContain('Skip the last attribute, #8, and its 10 bytes');
    for (const b of [src, odd]) same(b);
  });

  test('Code first found past method #1: the walk names the methods by index', () => {
    // the Code attributes of <init> and run renamed to #50, a Utf8 that is not Code
    const k2 = edit((c) => (c[0x380] = c[0x3ab] = 50));
    const s = say(k2);
    expect(s).toContain('Method #2 at 0x406, main ([Ljava/lang/String;)V, is the first with a Code attribute.');
    expect(last(k2.slice(0, 0x43b))).toContain('before attributes_count');
    expect(s.find((x) => x.startsWith('Walk methods'))).toBe('Walk methods #1 to #2 the same way: run ()V, main ([Ljava/lang/String;)V.');
    expect(tour(k2, 'tr').map((x) => x.say)).toContain('#1 ile #2 arasındaki metotları aynı şekilde gez: run ()V, main ([Ljava/lang/String;)V.');
    same(k2);
  });

  test('a list cut short ends in one ellipsis; Turkish walks with gez', () => {
    // pool: #1 Utf8 "A", #2 Class #1; this_class #2, super_class 0, five interfaces #2, no fields, methods or attributes
    const b = new Uint8Array([0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61, 0, 3, 1, 0, 1, 0x41, 7, 0, 1, 0, 0x21, 0, 2, 0, 0, 0, 5, ...Array(5).fill([0, 2]).flat(), 0, 0, 0, 0, 0, 0]);
    expect(say(b).find((x) => x.startsWith('Read interfaces_count'))).toBe('Read interfaces_count: 5, then 5 pool indexes of 2 bytes: #2 → A, #2 → A, #2 → A, #2 → A, …');
    expect(say(edit((c) => (c[4] = c[5] = 0xff)))[1]).toContain('loads only on exactly this release, with preview features enabled.');
    const tr = tour(A, 'tr').map((x) => x.say);
    expect(tr[3]).toContain('etiket etiket gez:');
    expect(tr[18]).toBe('Kalan 2 metodu aynı şekilde gez: run ()V, main ([Ljava/lang/String;)V.');
    same(b);
  });
});
