import { describe, expect, test } from 'bun:test';
import { dicom, dicomMatch } from '../../src/formats/dicom';
import { FORMATS } from '../../src/formats';
import { diagnose } from '../../src/core/diagnose';
import { translator } from '../../src/core/i18n';
import { expectCoverage, field, load, mutations, run } from '../helpers';

const group = (m: ReturnType<typeof run>, name: string) => m.groups.find((g) => g.name === name);
const value = (m: ReturnType<typeof run>, name: string) => {
  const g = group(m, name);
  return g ? m.fields[g.fs[g.fs.length - 1]!]!.val : undefined;
};

describe('dicom', () => {
  test('sample: preamble, DICM, file meta group, data set and pixel data', async () => {
    const b = await load('dicom/sample.dcm');
    expect(dicomMatch(b)).toBe(true);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(field(m, 'Preamble')?.n).toBe(128);
    expect(field(m, 'DICOM prefix')?.val).toBe('DICM');
    expect(value(m, '(0002,0000) File Meta Information Group Length')).toBe('196 byte');
    expect(value(m, '(0002,0001) File Meta Information Version')).toBe('00 01');
    expect(value(m, '(0002,0010) Transfer Syntax UID')).toBe('1.2.840.10008.1.2.1 (Explicit VR Little Endian)');
    expect(value(m, '(0002,0002) Media Storage SOP Class UID')).toBe('1.2.840.10008.5.1.4.1.1.7 (Secondary Capture Image Storage)');
    expect(value(m, '(0010,0010) Patient’s Name')).toBe('ANONYMOUS');
    expect(value(m, '(0008,0060) Modality')).toBe('OT');
    expect(value(m, '(0028,0004) Photometric Interpretation')).toBe('MONOCHROME2');
    expect(value(m, '(0028,0010) Rows')).toBe('8 px');
    expect(value(m, '(0028,0100) Bits Allocated')).toBe('8 bit');
    expect(value(m, '(7FE0,0010) Pixel Data')).toBe('8 × 8 px × 8 bit · 64 byte');
    const vr = group(m, '(0002,0010) Transfer Syntax UID')!;
    expect(vr.fs.map((i) => m.fields[i]!.name)).toEqual(['Tag', 'VR', 'Length', 'Value']);
    expect(m.fields[vr.fs[1]!]!.val).toBe('UI · unique identifier');
    expect(m.groups.map((g) => g.name).slice(0, 3)).toEqual(['Preamble', '(0002,0000) File Meta Information Group Length', '(0002,0001) File Meta Information Version']);
    expect(m.groups.at(-1)!.name).toBe('(7FE0,0010) Pixel Data');
    expect(m.short).toBeUndefined();
  });

  test('presets: implicit VR, undefined-length sequence, 16-bit pixels', async () => {
    const im = await load('dicom/presets/implicit.dcm');
    const mi = run(dicom, im);
    expectCoverage(mi, im.length);
    expect(mi.fields.some((f) => f.k === 'gap')).toBe(false);
    expect(value(mi, '(0002,0010) Transfer Syntax UID')).toBe('1.2.840.10008.1.2 (Implicit VR Little Endian)');
    const rows = group(mi, '(0028,0010) Rows')!;
    expect(rows.fs.map((i) => mi.fields[i]!.name)).toEqual(['Tag', 'Length', 'Value']);
    expect(value(mi, '(7FE0,0010) Pixel Data')).toBe('8 × 8 px × 8 bit · 64 byte');

    const sq = await load('dicom/presets/sequence.dcm');
    const ms = run(dicom, sq);
    expectCoverage(ms, sq.length);
    expect(ms.fields.some((f) => f.k === 'gap')).toBe(false);
    const names = ms.groups.map((g) => g.name);
    expect(names).toContain('(0008,1140) Referenced Image Sequence');
    expect(names).toContain('> Item 1');
    expect(names).toContain('> Item 2');
    expect(names).toContain('> (0008,1155) Referenced SOP Instance UID');
    expect(names).toContain('> Item delimiter');
    expect(names).toContain('Sequence delimiter');
    expect(field(ms, 'Item length')?.val).toBe('undefined (until an item delimiter)');
    expect(names.at(-1)).toBe('(7FE0,0010) Pixel Data');

    const w = await load('dicom/presets/16bit.dcm');
    const mw = run(dicom, w);
    expectCoverage(mw, w.length);
    expect(value(mw, '(7FE0,0010) Pixel Data')).toBe('4 × 4 px × 16 bit · 32 byte');
  });

  test('Turkish names keep the same offsets', async () => {
    const b = await load('dicom/sample.dcm');
    const en = run(dicom, b);
    const tr = run(dicom, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k])).toEqual(en.fields.map((f) => [f.o, f.n, f.k]));
    expect(tr.groups.map((g) => g.name)).toContain('(0010,0010) Hasta adı');
    expect(tr.fields.find((f) => f.o === 0)?.name).toBe('Önsöz (preamble)');
  });

  test('matcher rejects look-alikes and every other sample', async () => {
    const b = await load('dicom/sample.dcm');
    expect(dicomMatch(b.subarray(0, 131))).toBe(false);
    const noMeta = b.slice();
    noMeta[132] = 8; // first element is not in group 0002
    expect(dicomMatch(noMeta)).toBe(false);
    const noMagic = b.slice();
    noMagic[128] = 0x58;
    expect(dicomMatch(noMagic)).toBe(false);
    for (const f of FORMATS) if (f.key !== 'dicom') expect(dicomMatch(await load(f.sample))).toBe(false);
  });

  test('a huge declared length is clamped and the file is marked short', async () => {
    const b = (await load('dicom/sample.dcm')).slice();
    const pix = b.length - 64 - 4; // 32-bit length of the pixel data
    new DataView(b.buffer).setUint32(pix, 0x7ffffff0, true);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.short).toBe(b.length);
  });

  test('encapsulated pixel data: offset table and fragments', async () => {
    const s = await load('dicom/sample.dcm');
    const head = s.subarray(0, s.length - 64 - 12);
    const tail = new Uint8Array([
      0xe0, 0x7f, 0x10, 0x00, 0x4f, 0x42, 0, 0, 0xff, 0xff, 0xff, 0xff, // (7FE0,0010) OB, undefined length
      0xfe, 0xff, 0x00, 0xe0, 0, 0, 0, 0, // empty Basic Offset Table
      0xfe, 0xff, 0x00, 0xe0, 4, 0, 0, 0, 0xff, 0xd8, 0xff, 0xd9, // one 4-byte fragment
      0xfe, 0xff, 0xdd, 0xe0, 0, 0, 0, 0, // sequence delimiter
    ]);
    const b = new Uint8Array(head.length + tail.length);
    b.set(head);
    b.set(tail, head.length);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.groups.slice(-4).map((g) => g.name)).toEqual(['(7FE0,0010) Pixel Data', '> Basic Offset Table', '> Fragment 1', 'Sequence delimiter']);
    expect(field(m, 'Compressed frame data')?.n).toBe(4);
    expect(m.short).toBeUndefined();
  });

  test('truncation at every length and mutations keep coverage', async () => {
    for (const name of ['dicom/sample.dcm', 'dicom/presets/sequence.dcm', 'dicom/presets/implicit.dcm']) {
      const b = await load(name);
      for (let n = 0; n <= b.length; n++) expectCoverage(run(dicom, b.subarray(0, n)), n);
      for (const c of mutations(b, 300)) expectCoverage(run(dicom, c), c.length);
    }
  });
});

describe('dicom hostile nesting', () => {
  const s = load('dicom/sample.dcm');
  const withTail = async (tail: number[]) => {
    const b0 = await s;
    const ms = 144 + new DataView(b0.buffer, b0.byteOffset).getUint32(140, true);
    const b = new Uint8Array(ms + tail.length);
    b.set(b0.subarray(0, ms));
    b.set(tail, ms);
    return b;
  };

  test('200 nested undefined-length sequences keep coverage without a stack overflow', async () => {
    const tail: number[] = [];
    for (let i = 0; i < 200; i++) tail.push(0x08, 0x00, 0x40, 0x11, 0x53, 0x51, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xfe, 0xff, 0x00, 0xe0, 0xff, 0xff, 0xff, 0xff);
    const b = await withTail(tail);
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    expect(m.groups.some((g) => g.name.startsWith('> '.repeat(20)))).toBe(true);
    expect(field(m, 'Nested sequence')).toBeDefined();
  });
});

describe('dicom: cut files, implicit data under an explicit UID, icons and character sets', () => {
  const U = 0xffffffff;
  const u16 = (x: number) => [x & 255, x >> 8];
  const u32 = (x: number) => [x & 255, (x >>> 8) & 255, (x >>> 16) & 255, x >>> 24];
  const str = (s: string) => Array.from(s.length & 1 ? s + ' ' : s, (c) => c.charCodeAt(0));
  const LONG = ['OB', 'OW', 'SQ', 'UN'];
  /** One explicit VR little-endian element. */
  const el = (g: number, e: number, vr: string, v: number[], len = v.length) => [...u16(g), ...u16(e), ...str(vr), ...(LONG.includes(vr) ? [0, 0, ...u32(len)] : u16(len)), ...v];
  const imp = (g: number, e: number, v: number[], len = v.length) => [...u16(g), ...u16(e), ...u32(len), ...v];
  const mark = (e: number, v: number[] = [], len = v.length) => [0xfe, 0xff, ...u16(e), ...u32(len), ...v];
  const [ITEM, ITEM_END, SEQ_END] = [0xe000, 0xe00d, 0xe0dd];
  const uid = (s: string) => Array.from(s.length & 1 ? s + '\0' : s, (c) => c.charCodeAt(0));
  const file = (ts: string | null, body: number[]) => {
    const rest = ts === null ? el(2, 0x13, 'SH', str('AB')) : el(2, 0x10, 'UI', uid(ts));
    return new Uint8Array([...new Array(128).fill(0), ...str('DICM'), ...el(2, 0, 'UL', u32(rest.length)), ...rest, ...body]);
  };
  const EXP = '1.2.840.10008.1.2.1';
  const check = (b: Uint8Array) => {
    const m = run(dicom, b);
    expectCoverage(m, b.length);
    const tr = run(dicom, b, 'tr');
    expect(tr.fields.map((f) => [f.o, f.n, f.k, f.bad])).toEqual(m.fields.map((f) => [f.o, f.n, f.k, f.bad]));
    return { m, d: diagnose(m, b, translator('en')) };
  };
  const ref = el(8, 0x1150, 'UI', uid('1.2'));

  test('a file that ends before a sequence or item delimiter is cut, at every depth', () => {
    const icon = el(0x10, 0x10, 'PN', str('ANON'));
    const deep = (n: number): number[] => (n ? el(8, 0x1140, 'SQ', [...mark(ITEM, [...ref, ...deep(n - 1), ...ref], U), ...mark(ITEM_END), ...mark(ITEM, ref), ...mark(SEQ_END)], U) : []);
    for (const n of [1, 2, 3]) {
      const head = file(EXP, []).length;
      const seq = deep(n);
      const b = file(EXP, [...seq, ...icon]);
      expect([n, check(b).d.status, check(b).d.findings]).toEqual([n, 'healthy', []]);
      for (let z = head + 1; z < head + seq.length; z++) {
        const { d } = check(b.slice(0, z));
        expect([n, z, d.status, d.findings.some((x) => x.why === 'cut')]).toEqual([n, z, 'broken', true]);
      }
      // the cut is right after the whole sequence: nothing shows it
      expect(check(b.slice(0, head + seq.length)).d.status).toBe('healthy');
    }
  });

  test('encapsulated pixel data that ends before its delimiter is cut', () => {
    const px = el(0x7fe0, 0x10, 'OB', [...mark(ITEM), ...mark(ITEM, [1, 2, 3, 4]), ...mark(SEQ_END)], U);
    const b = file('1.2.840.10008.1.2.5', px);
    expect(check(b).d.status).toBe('healthy');
    for (let z = b.length - px.length + 1; z < b.length; z++) expect([z, check(b.slice(0, z)).d.status]).toEqual([z, 'broken']);
  });

  test('a cut below the depth limit or past the element cap is reported; a complete file is not', () => {
    const nest = (n: number, inner: number[]) => {
      let v = inner;
      for (let i = 0; i < n; i++) v = el(8, 0x1140, 'SQ', [...mark(ITEM, v, U), ...mark(ITEM_END), ...mark(SEQ_END)], U);
      return v;
    };
    const many = Array.from({ length: 5100 }, () => mark(ITEM, ref)).flat();
    const frames = Array.from({ length: 5100 }, () => mark(ITEM, [1, 2])).flat();
    const tail = el(0x10, 0x10, 'PN', str('ANON'));
    for (const seq of [nest(80, ref), el(8, 0x1140, 'SQ', [...many, ...mark(SEQ_END)], U), nest(3, el(8, 0x1140, 'SQ', [...many, ...mark(SEQ_END)], U)), el(0x7fe0, 0x10, 'OB', [...frames, ...mark(SEQ_END)], U)]) {
      const b = file(EXP, [...seq, ...tail]);
      const { m, d } = check(b);
      expect([d.status, d.findings]).toEqual(['healthy', []]);
      expect(m.fields.some((f) => f.tail)).toBe(false);
      for (const less of [tail.length + 1, tail.length + 8, tail.length + 9, tail.length + 20]) expect([less, check(b.slice(0, b.length - less)).d.status]).toEqual([less, 'broken']);
    }
    expect(check(file(EXP, [...nest(80, ref), ...tail])).m.groups.at(-1)!.name).toBe('(0010,0010) Patient’s Name');
  });

  test('a million unclosed nested sequences are walked in linear time', () => {
    const one = el(8, 0x1140, 'SQ', mark(ITEM, [], U), U);
    const head = file(EXP, []);
    const b = new Uint8Array(head.length + one.length * 1_000_000);
    b.set(head);
    for (let o = head.length; o < b.length; o += one.length) b.set(one, o);
    const t0 = performance.now();
    expect(run(dicom, b).short).toBe(b.length);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  test('a file that ends inside the meta group its group length counts is cut', () => {
    const b = file(EXP, []);
    expect(check(b).d.status).toBe('healthy');
    expect(check(b.slice(0, 144)).d.status).toBe('broken');
  });

  test('an undefined-length item or sequence closed by the wrong tag is a warning, not a cut', () => {
    const noItemEnd = file(EXP, [...el(8, 0x1140, 'SQ', [...mark(ITEM, ref, U), ...mark(SEQ_END)], U), ...el(0x10, 0x10, 'PN', str('ANON'))]);
    const noSeqEnd = file(EXP, [...el(8, 0x1140, 'SQ', mark(ITEM, ref), U), ...el(0x10, 0x10, 'PN', str('ANON'))]);
    for (const [b, want] of [[noItemEnd, 'no item delimiter (FFFE,E00D) before it'], [noSeqEnd, 'no sequence delimiter (FFFE,E0DD) before it']] as const) {
      const { d } = check(b);
      expect([d.status, d.findings.map((f) => f.why)]).toEqual(['suspicious', ['value']]);
      expect(d.findings[0]!.detail).toContain(want);
    }
  });

  test('implicit VR data under an explicit or missing transfer syntax is read as implicit, with a finding on the syntax', () => {
    const body = [...imp(8, 8, str('DERIVED ')), ...imp(8, 0x60, str('OT')), ...imp(0x10, 0x10, str('ANON'))];
    for (const ts of [EXP, '1.2.840.10008.1.2.4.50', '1.2.840.10008.1.2.2', null]) {
      const { m, d } = check(file(ts, body));
      expect(m.groups.slice(-3).map((g) => g.name)).toEqual(['(0008,0008) Image Type', '(0008,0060) Modality', '(0010,0010) Patient’s Name']);
      expect(value(m, '(0010,0010) Patient’s Name')).toBe('ANON');
      expect([ts, d.status, d.findings.length, d.findings[0]!.why]).toEqual([ts, 'suspicious', 1, 'value']);
      expect(d.findings[0]!.detail).toContain('implicit VR');
      expect(d.findings[0]!.title).toContain(ts ? 'Transfer Syntax UID' : 'Image Type');
    }
    expect(check(file('1.2.840.10008.1.2', body)).d.findings).toEqual([]);
    // cut implicit data is still cut
    const cut = file(EXP, body);
    expect(check(cut.slice(0, cut.length - 1)).d.status).toBe('broken');
    // an undefined length right after the first tag
    expect(check(file(null, imp(8, 0x1140, mark(SEQ_END), U))).d.findings.map((f) => f.why)).toEqual(['value']);
  });

  test('pixel data in a nested item takes the size of that item, not of the outer image', () => {
    const us = (e: number, x: number) => el(0x28, e, 'US', u16(x));
    const image = (r: number, c: number, bits: number) => [...us(0x10, r), ...us(0x11, c), ...us(0x100, bits)];
    const icon = (v: number[]) => el(0x88, 0x200, 'SQ', mark(ITEM, [...v, ...el(0x7fe0, 0x10, 'OW', new Array(20).fill(1))]));
    const b = file(EXP, [...image(300, 484, 16), ...icon(image(4, 5, 8)), ...icon([]), ...el(0x7fe0, 0x10, 'OW', new Array(20).fill(0))]);
    expect(check(b).m.fields.filter((f) => f.name === 'Pixel data').map((f) => f.val)).toEqual(['5 × 4 px × 8 bit · 20 byte', '20 byte', '484 × 300 px × 16 bit · 20 byte']);
  });

  test('text follows Specific Character Set (0008,0005); codes keep the default', () => {
    const name = (cs: string | null, v: number[]) => value(check(file(EXP, [...(cs === null ? [] : el(8, 5, 'CS', str(cs))), ...el(0x10, 0x10, 'PN', v)])).m, '(0010,0010) Patient’s Name');
    const utf = [...new TextEncoder().encode('Müller^Jörg')];
    expect(name('ISO_IR 192', [...utf, 0x20])).toBe('Müller^Jörg');
    expect(name('ISO_IR 100', [0x4d, 0xfc])).toBe('Mü');
    expect(name(null, [0x4d, 0xfc])).toBe('Mü');
    expect(name('ISO_IR 144', [0xb8, 0xd2])).toBe('Ив');
    expect(name('__proto__', [0x41, 0x42])).toBe('AB');
    // 201 bytes: the 200-byte excerpt ends inside a character
    expect(name('ISO_IR 192', [0x41, ...new TextEncoder().encode('ü'.repeat(120)), 0x20])).toBe('A' + 'ü'.repeat(99));
    // an item can name its own set, and the outer one holds again after it
    const b = file(EXP, [...el(8, 5, 'CS', str('ISO_IR 192')), ...el(8, 0x1140, 'SQ', mark(ITEM, [...el(8, 5, 'CS', str('ISO_IR 100')), ...el(0x10, 0x10, 'PN', [0xfc, 0x20])])), ...el(0x10, 0x20, 'LO', [0xc3, 0xbc])]);
    expect(value(check(b).m, '> (0010,0010) Patient’s Name')).toBe('ü');
    expect(value(check(b).m, '(0010,0020) Patient ID')).toBe('ü');
  });

  describe('ISO 2022 code extensions (PS3.5 6.1.2.5)', () => {
    const hex = (h: string) => Array.from(h.replace(/\s/g, '').matchAll(/../g), (x) => parseInt(x[0], 16));
    const latin = (s: string) => Array.from(s, (c) => c.charCodeAt(0));
    const read = (cs: string, v: number[], vr = 'PN') => value(check(file(EXP, [...el(8, 5, 'CS', str(cs)), ...el(0x10, 0x10, vr, v)])).m, '(0010,0010) Patient’s Name');

    test('the byte examples of PS3.5 Annexes H, I and K', () => {
      // H.3-1, H.3-2, I.2-1, K.2-1 and K.3-1
      expect(read('\\ISO 2022 IR 87', hex('59616d6164615e5461726f753d 1b2442 3b334544 1b2842 5e 1b2442 42404f3a 1b2842 3d 1b2442 2464245e2440 1b2842 5e 1b2442 243f246d2426 1b2842'))).toBe('Yamada^Tarou=山田^太郎=やまだ^たろう');
      expect(read('ISO 2022 IR 13\\ISO 2022 IR 87', hex('d4cfc0de5ec0dbb33d 1b2442 3b334544 1b284a 5e 1b2442 42404f3a 1b284a 3d 1b2442 2464245e2440 1b284a 5e 1b2442 243f246d2426 1b284a'))).toBe('ﾔﾏﾀﾞ^ﾀﾛｳ=山田^太郎=やまだ^たろう');
      expect(read('\\ISO 2022 IR 149', hex('486f6e675e47696c646f6e673d 1b242943 fbf3 5e 1b242943 d1ced4d7 3d 1b242943 c8ab 5e 1b242943 b1e6b5bf'))).toBe('Hong^Gildong=洪^吉洞=홍^길동');
      expect(read('\\ISO 2022 IR 58', hex('5a68616e675e5869616f446f6e673d 1b242941 d5c5 5e 1b242941 d0a1b6ab 3d20'))).toBe('Zhang^XiaoDong=张^小东=');
      expect(read('\\ISO 2022 IR 58', hex('312e 1b242941 b5dad2bbd0d0cec4d7d6a1a3 0d0a 322e 1b242941 b5dab6fed0d0cec4d7d6a1a3 0d0a'), 'LT')).toBe('1.第一行文字。\r\n2.第二行文字。\r\n');
    });

    test('every escape sequence of PS3.3 tables C.12-3 and C.12-4', () => {
      // characters from Python’s codecs
      for (const [esc, byte, ch] of [
        ['-A', 0xfc, 'ü'], ['-B', 0xa3, 'Ł'], ['-C', 0xa6, 'Ĥ'], ['-D', 0xa2, 'ĸ'], ['-L', 0xb8, 'И'], ['-G', 0xc7, 'ا'], ['-F', 0xc1, 'Α'],
        ['-H', 0xe0, 'א'], ['-M', 0xd0, 'Ğ'], ['-b', 0xa4, '€'], ['-T', 0xa1, 'ก'], [')I', 0xd4, 'ﾔ'],
      ] as const) expect([esc, read('\\ISO 2022 IR 6', [0x41, 0x1b, ...latin(esc), byte])]).toEqual([esc, `A${ch}`]);
      expect(read('\\ISO 2022 IR 159', [0x1b, ...latin('$(D0!'), 0x1b, ...latin('(BA')])).toBe('丂A');
    });

    test('the first value comes back at each delimiter, but not at the same bytes inside a character', () => {
      // 3D 5C, 3D 5E and 5E 3D are characters of JIS X 0208
      const inside = [0x1b, ...latin('$B=\\=^^='), 0x1b, ...latin('(B')];
      expect(read('\\ISO 2022 IR 87', inside)).toBe('旬殉渊');
      const greek = [0xc1, 0x1b, ...latin('-F'), 0xc1];
      const all = (d: number, vr: string) => read('ISO 2022 IR 100\\ISO 2022 IR 126', [...greek, d, 0xc1], vr);
      expect(all(0x5e, 'PN')).toBe('ÁΑ^Á');
      expect(all(0x3d, 'PN')).toBe('ÁΑ=Á');
      expect(all(0x5c, 'LO')).toBe('ÁΑ\\Á');
      expect(all(0x5e, 'LO')).toBe('ÁΑ^Α');
      expect(all(0x5c, 'LT')).toBe('ÁΑ\\Α');
      for (const c of [10, 12, 13]) expect(all(c, 'LT')).toBe(`ÁΑ${String.fromCharCode(c)}Á`);
    });

    test('a single ISO 2022 value, and ISO_IR 13 where 5C is a yen sign', () => {
      expect(read('ISO 2022 IR 100', [0x4d, 0xfc])).toBe('Mü');
      expect(read('ISO 2022 IR 149', hex('c8ab5eb1e6b5bf'))).toBe('홍^길동');
      expect(read('ISO 2022 IR 87', [0x41, 0x1b, ...latin('$B;3'), 0x1b, ...latin('(B')])).toBe('A山');
      for (const cs of ['ISO_IR 13', 'ISO 2022 IR 13']) {
        expect(read(cs, [0xd4, 0x5c, 0x7e, 0x41], 'ST')).toBe('ﾔ¥‾A');
        expect(read(cs, [0xd4, 0x5c, 0x7e, 0x41], 'LO')).toBe('ﾔ\\‾A');
      }
    });

    test('unknown escapes and bytes without a character are written in octal', () => {
      expect(read('\\ISO 2022 IR 87', [0x1b, ...latin('$@;3'), 0xfc])).toBe('\\033$@;3\\374');
      expect(read('\\ISO 2022 IR 87', [0x47, 0xfc, 0x6e, 0x41])).toBe('G\\374nA');
      expect(read('ISO_IR 192\\ISO 2022 IR 87', [0xc3, 0xbc])).toBe('ü');
      // half a character at the end of a value, and one that the 200-byte excerpt cuts
      expect(read('\\ISO 2022 IR 149', [0x1b, ...latin('$)C'), 0xc8, 0xab, 0xb1, 0x20])).toBe('홍\\261');
      expect(read('\\ISO 2022 IR 149', [0x1b, ...latin('$)CA'), ...new Array(120).fill([0xc8, 0xab]).flat(), 0x20])).toBe('A' + '홍'.repeat(97));
      // 4 + 120 + n bytes, then an escape sequence that the excerpt cuts
      for (let n = 73; n < 76; n++) expect(read('\\ISO 2022 IR 149', [0x1b, ...latin('$)C'), ...new Array(60).fill([0xc8, 0xab]).flat(), ...new Array(n).fill(0x41), 0x1b, ...latin('$)C'), 0xc8, 0xab, ...(n % 2 ? [0x20] : [])])).toBe('홍'.repeat(60) + 'A'.repeat(n));
      for (let i = 0; i < 256; i++) for (const j of [0, 0x1b, 0x24, 0x5c, 0xa1, 0xff]) read('ISO 2022 IR 13\\ISO 2022 IR 159', [0x1b, 0x24, i, j, i, 0x1b, j, i]);
    });

    test('items inherit the set or name their own; codes keep the default', () => {
      const kr = hex('1b242943c8ab');
      const b = file(EXP, [...el(8, 5, 'CS', str('\\ISO 2022 IR 149')), ...el(8, 0x1140, 'SQ', [...mark(ITEM, el(0x10, 0x10, 'PN', kr)), ...mark(ITEM, [...el(8, 5, 'CS', str('ISO_IR 192')), ...el(0x10, 0x20, 'LO', [0xc3, 0xbc])])]), ...el(0x10, 0x40, 'CS', kr), ...el(0x10, 0x20, 'LO', kr)]);
      const { m } = check(b);
      expect(value(m, '> (0010,0010) Patient’s Name')).toBe('홍');
      expect(value(m, '> (0010,0020) Patient ID')).toBe('ü');
      expect(value(m, '(0010,0020) Patient ID')).toBe('홍');
      expect(value(m, '(0010,0040) Patient’s Sex')).toBe('\x1b$)CÈ«');
    });
  });

  test('one damaged VR in explicit data does not make the data set implicit', () => {
    const b = file(EXP, [...el(8, 0x60, 'CS', str('OT')), ...el(0x10, 0x10, 'PN', str('A^B ')), ...el(0x10, 0x4000, 'OB', new Array(140_000).fill(0x41))]);
    const o = b.length - 140_012 - 12 - 10;
    expect([b[o], b[o + 2], b[o + 4]]).toEqual([8, 0x60, 0x43]);
    b.set([1, 2], o + 4); // with the 16-bit length after it, a 32-bit length that fits the file
    expect(check(b).m.fields.some((f) => f.val.includes('implicit VR'))).toBe(false);
  });
});
