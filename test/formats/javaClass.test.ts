import { describe, expect, test } from 'bun:test';
import { javaClass } from '../../src/formats/javaClass';
import { expectCoverage, field, load, mutations, run } from '../helpers';

describe('javaClass', () => {
  test('header, constant pool, members and attributes', async () => {
    const b = await load('Anatomy.class');
    const m = run(javaClass, b);
    expectCoverage(m, b.length);
    expect(m.groups.map((g) => g.name)).toEqual([
      'Class file header',
      'Constant pool',
      'Class',
      'Fields',
      'Field · BIG J',
      'Field · RATIO D',
      'Field · count I',
      'Methods',
      'Method · <init> ()V',
      'Method · run ()V',
      'Method · main ([Ljava/lang/String;)V',
      'Class attributes',
    ]);
    expect(field(m, 'major_version')?.val).toBe('61 · Java 17');
    expect(field(m, 'constant_pool_count')?.val).toStartWith('66');
    expect(field(m, 'access_flags')?.val).toBe('0x21 · public super');
    expect(field(m, 'this_class')?.val).toBe('#8 → Anatomy');
    expect(field(m, 'Interface #0')?.val).toBe('#33 → java/lang/Runnable');
    expect(field(m, 'low_bytes')?.val).toBe('0x71FB04CB → 1234567890123L');
    expect(field(m, 'reference_kind')?.val).toBe('6 · invokeStatic');
    expect(field(m, 'bootstrap_method_attr_index')?.val).toBe('0');
    expect(m.fields.filter((f) => f.name === 'constantvalue_index').map((f) => f.val)).toEqual(['#38 → 1234567890123L', '#42 → 0.75']);
    // the three Code attributes (5, 39 and 11 bytes) are disassembled, one field per instruction
    expect(m.fields.filter((f) => f.val.startsWith('pc ')).reduce((n, f) => n + f.n, 0)).toBe(5 + 39 + 11);
    expect(m.fields.filter((f) => f.val.startsWith('pc ')).slice(0, 3).map((f) => f.name)).toEqual(['aload_0', 'invokespecial #1 java/lang/Object.<init>:()V', 'return']);
    expect(field(m, 'sourcefile_index')?.val).toBe('#50 → Anatomy.java');
    // Long and Double take two slots, so 65 slots hold 63 entries
    expect(m.fields.filter((f) => f.name.endsWith(' tag'))).toHaveLength(63);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
  });

  test('Turkish keeps offsets and translates names', async () => {
    const b = await load('Anatomy.class');
    const en = run(javaClass, b);
    const tr = run(javaClass, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups.map((g) => g.name).slice(0, 4)).toEqual(['Sınıf dosyası başlığı', 'Sabit havuzu', 'Sınıf', 'Alanlar']);
    expect(field(tr, '#1 etiketi')?.val).toBe('10 · CONSTANT_Methodref');
  });

  test('every truncation and 300 mutations parse without throwing', async () => {
    const b = await load('Anatomy.class');
    for (let n = 0; n <= b.length; n++) expectCoverage(run(javaClass, b.subarray(0, n)), n);
    for (const c of mutations(b, 300)) expectCoverage(run(javaClass, c), c.length);
  });

  test('regression: attributes past the listing limit stay one field and later tables still line up', () => {
    // pool: #1 Utf8 "X", #2 Utf8 "SourceFile", #3 Utf8 "A.java"; one method with 60 000 empty attributes
    const n = 60_000;
    const utf = (s: string) => [1, 0, s.length, ...[...s].map((c) => c.charCodeAt(0))];
    const head = [0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 61, 0, 4, ...utf('X'), ...utf('SourceFile'), ...utf('A.java'), 0, 0x21, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 1, 0, 1, n >> 8, n & 255];
    const tail = [0, 1, 0, 2, 0, 0, 0, 2, 0, 3];
    const b = new Uint8Array(head.length + n * 6 + tail.length);
    b.set(head);
    for (let i = 0; i < n; i++) b[head.length + i * 6 + 1] = 1;
    b.set(tail, head.length + n * 6);
    const m = run(javaClass, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    const more = m.fields.filter((f) => f.name === 'More attributes (not listed)');
    expect(more.map((f) => [f.val, f.n])).toEqual([['10000 attributes', 60_000], ['1 attributes', 8]]);
    // the budget is spent, but the class attribute table after the method is still found
    expect(m.groups[more[1]!.gi]!.name).toBe('Class attributes');
    expect(field(m, 'super_class')?.val).toBe('0 · none (only java.lang.Object and module-info have none)');
  });

  test('a 20 MB class with a full constant pool and a huge Code attribute stays fast', () => {
    const rows = 300;
    const L = 0xffff;
    const code = 4 * 1024 * 1024;
    const size = 10 + rows * (3 + L) + 3 + 4 + 8 + 2 + 2 + 8 + 6 + 8 + code + 4 + 2;
    const b = new Uint8Array(size);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0xcafebabe);
    v.setUint16(6, 61);
    v.setUint16(8, rows + 2);
    let p = 10;
    for (let i = 0; i < rows; i++, p += 3 + L) (b[p] = 1), v.setUint16(p + 1, L);
    b.set([1, 0, 4, ...'Code'.split('').map((c) => c.charCodeAt(0))], p);
    p += 7;
    p += 8; // access_flags, this_class, super_class, interfaces_count all zero
    v.setUint16(p, 0); // fields_count
    v.setUint16(p + 2, 1); // methods_count
    p += 4;
    v.setUint16(p + 6, 1); // one attribute
    p += 8;
    v.setUint16(p, rows + 1); // Code
    v.setUint32(p + 2, 8 + code + 4);
    v.setUint32(p + 10, code);
    const t0 = performance.now();
    const m = run(javaClass, b);
    expect(performance.now() - t0).toBeLessThan(2000);
    expectCoverage(m, b.length);
    expect(field(m, 'code')?.n).toBe(code);
    expect(b.length).toBeGreaterThan(20_000_000);
  });
});
